// Integração com bancos via Pluggy (Open Finance).
//
// Como funciona:
//   1. No app, "Conectar banco" abre o widget da Pluggy. Você escolhe o banco (ou o Meu Pluggy) e autoriza.
//      A Pluggy cria um "item" (a conexão) e o app avisa o servidor (POST /api/bank/items).
//   2. O servidor busca as contas e as transações desse item na Pluggy e grava cada transação nova
//      na tabela `transactions` (source = 'bank', id "pg_<id da Pluggy>"), marcada como "a revisar".
//   3. Daí em diante, transações novas chegam de três jeitos: webhook da Pluggy (quase na hora),
//      rotina agendada a cada poucas horas (cron) e o botão "Atualizar" no app.
//   4. O app recebe tudo pela sincronização normal (/api/sync), porque cada gravação aumenta a revisão.
//
// O servidor nunca sobrescreve uma transação que já existe: se você editou a categoria ou apagou
// uma transação do banco, ela continua do seu jeito.

import { pluggy, pluggyConfigured, isPluggyId, PluggyError, verifyWebhookSignature, safeEqual } from './pluggy.js';
import { RULES } from '../public/js/rules.js';
import { SERVICES } from '../public/js/services.js';
import { normalize } from '../public/js/utils.js';

const TZ = 'America/Sao_Paulo';
const OVERLAP_DAYS = 15;     // a cada importação, olha de novo os últimos dias (lançamentos atrasados)
const MAX_HISTORY_DAYS = 365; // o Open Finance costuma liberar até 12 meses
const CHUNK = 250;            // transações por instrução SQL
const CRON_ITEMS = 6;         // itens por execução agendada (limite de subrequisições do plano grátis)
const CRON_MIN_AGE_MS = 3 * 3600 * 1000;

// Tipo das categorias padrão, para quando o usuário ainda não tem estado salvo no servidor.
const DEFAULT_TYPES = {
  'cat-mercado': 'expense', 'cat-moradia': 'expense', 'cat-restaurantes': 'expense', 'cat-transporte': 'expense',
  'cat-educacao': 'expense', 'cat-saude': 'expense', 'cat-lazer': 'expense', 'cat-assinaturas': 'expense',
  'cat-compras': 'expense', 'cat-cartao': 'expense', 'cat-investimentos-despesa': 'expense', 'cat-parcelas': 'expense',
  'cat-outros': 'expense', 'cat-salario': 'income', 'cat-freelance': 'income', 'cat-investimentos': 'income',
  'cat-outras-receitas': 'income',
};
const FALLBACK = { expense: 'cat-outros', income: 'cat-outras-receitas' };

// Categorias da própria Pluggy (em inglês) → categorias do Finance. Usado quando a descrição não diz nada.
const PLUGGY_CATEGORIES = {
  expense: [
    [/groceries|supermarket/, 'cat-mercado'],
    [/eating out|restaurant|food delivery|bars?\b|food and drink/, 'cat-restaurantes'],
    [/streaming|digital service|subscription/, 'cat-assinaturas'],
    [/transport|taxi|ride|gas station|fuel|parking|toll|vehicle|automotive|mobility/, 'cat-transporte'],
    [/rent|housing|utilit|electricity|water|internet|telecom|condominium|home|mortgage/, 'cat-moradia'],
    [/health|pharmac|hospital|clinic|dentist|wellness|gym|fitness|insurance - health/, 'cat-saude'],
    [/education|school|universit|course|book/, 'cat-educacao'],
    [/leisure|entertainment|gaming|ticket|travel|airline|airport|accommodation|lodging|tourism|culture|sport/, 'cat-lazer'],
    [/shopping|clothing|electronic|department|pet|gift/, 'cat-compras'],
    [/investment|fixed income|savings|pension|variable income/, 'cat-investimentos-despesa'],
    [/credit card/, 'cat-cartao'],
  ],
  income: [
    [/salary|payroll|wage|retirement/, 'cat-salario'],
    [/investment|interest|dividend|yield|fixed income|proceeds/, 'cat-investimentos'],
    [/freelanc|self.employ/, 'cat-freelance'],
  ],
};

const BILL_PAYMENT = /pagamento (de |da )?fatura|pgto\.? fatura|pag fatura|fatura (do )?cartao|pagamento recebido|pagto fatura/;
const OWN_TRANSFER = /same person|mesma titularidade/;

/* ---------- Datas ---------- */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Data da Pluggy (ISO com horário em UTC) → "YYYY-MM-DD" no horário de Brasília. */
export function localDate(value) {
  if (typeof value === 'string' && ISO_DAY.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : dayFmt.format(d);
}

const today = () => dayFmt.format(new Date());
function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------- Conversão Pluggy → transação do Finance ---------- */

const KEEP_UPPER = new Set(['PIX', 'TED', 'DOC', 'IOF', 'CDB', 'LCI', 'LCA', 'FII', 'BB', 'C6', 'XP', 'BTG', 'TIM', 'IPVA', 'IPTU', 'INSS', 'FGTS', 'IR', 'PF', 'PJ', 'SA', 'S/A', 'LTDA', 'ME']);

/** "UBER *TRIP  SAO PAULO" → "Uber *Trip Sao Paulo" (só mexe em textos todos em maiúsculas). */
export function tidyDescription(s) {
  const text = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text.split(' ').map((w) => (KEEP_UPPER.has(w) ? w : w.toLowerCase().replace(/\p{L}/u, (c) => c.toUpperCase()))).join(' ');
}

function accountLabel(acc) {
  const name = acc.marketingName || acc.name || (acc.type === 'CREDIT' ? 'Cartão' : 'Conta');
  const last4 = String(acc.number ?? '').replace(/\D/g, '').slice(-4);
  return last4 ? `${name} •${last4}` : name;
}

function firstValid(ids, type, cats) {
  for (const id of ids) if (id && cats.get(id) === type) return id;
  return null;
}

function pickCategory({ type, desc, raw, ptx, learned, cats }) {
  const text = normalize(`${desc} ${ptx.merchant?.name ?? ''} ${ptx.merchant?.businessName ?? ''}`);
  const fromLearned = learned.get(normalize(raw));
  const candidates = [];
  if (fromLearned?.type === type) candidates.push(fromLearned.categoryId);
  if (type === 'expense' && SERVICES.some((s) => s.match.test(text))) candidates.push('cat-assinaturas');
  for (const [re, id] of RULES) if (re.test(text)) candidates.push(id);
  if (type === 'expense' && (ptx.creditCardMetadata?.totalInstallments ?? 0) > 1) candidates.push('cat-parcelas');
  const pc = normalize(ptx.category);
  if (pc) for (const [re, id] of PLUGGY_CATEGORIES[type]) if (re.test(pc)) candidates.push(id);
  candidates.push(FALLBACK[type]);
  return firstValid(candidates, type, cats) ?? FALLBACK[type];
}

/**
 * Converte uma transação da Pluggy. Devolve `{ tx }` ou `{ skip: motivo }`.
 * `ctx`: { itemId, cats, learned, hasCard, importFrom, now }
 */
export function convertTransaction(ptx, account, ctx) {
  if (!ptx || typeof ptx.id !== 'string' || !ptx.id || ptx.id.length > 60) return { skip: 'invalid' };
  if (ptx.status === 'PENDING') return { skip: 'pending' };
  const date = localDate(ptx.date);
  if (!date) return { skip: 'invalid' };
  if (date < ctx.importFrom) return { skip: 'beforeStart' };

  const value = Number(ptx.currencyCode && ptx.currencyCode !== 'BRL' && ptx.amountInAccountCurrency != null
    ? ptx.amountInAccountCurrency : ptx.amount);
  const amount = Math.round(Math.abs(value) * 100);
  if (!Number.isFinite(amount) || amount <= 0) return { skip: 'invalid' };

  const type = ptx.type === 'CREDIT' ? 'income' : ptx.type === 'DEBIT' ? 'expense' : value < 0 ? 'expense' : 'income';
  const raw = String(ptx.description ?? ptx.descriptionRaw ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Sem descrição';
  const isCard = account.type === 'CREDIT';
  const textForRules = normalize(`${raw} ${ptx.category ?? ''}`);

  // Pagamento de fatura: as compras do cartão já entram uma a uma, então o pagamento não conta de novo.
  const billPayment = BILL_PAYMENT.test(textForRules) || /credit card payment/.test(normalize(ptx.category));
  if (billPayment && isCard && type === 'income') return { skip: 'cardPayment' };
  if (billPayment && !isCard && type === 'expense' && ctx.hasCard) return { skip: 'cardPayment' };
  // Transferência entre contas suas (a Pluggy reconhece pelo CPF): não é gasto nem receita.
  if (OWN_TRANSFER.test(normalize(ptx.category))) return { skip: 'ownTransfer' };

  let description = tidyDescription(raw);
  const n = ptx.creditCardMetadata?.installmentNumber;
  const total = ptx.creditCardMetadata?.totalInstallments;
  if (Number.isInteger(n) && Number.isInteger(total) && total > 1 && !description.includes(`${n}/${total}`)) {
    description = `${description} ${n}/${total}`;
  }

  const categoryId = billPayment && !isCard && type === 'expense' && ctx.cats.get('cat-cartao') === 'expense'
    ? 'cat-cartao'
    : pickCategory({ type, desc: raw, raw, ptx, learned: ctx.learned, cats: ctx.cats });

  return {
    tx: {
      id: `pg_${ptx.id}`,
      type,
      amount,
      description: description.slice(0, 120),
      categoryId,
      date,
      notes: '',
      goalId: null,
      billId: null,
      installment: null,
      createdAt: ctx.now,
      source: 'bank',
      review: true,
      bank: { item: ctx.itemId, account: accountLabel(account).slice(0, 60), kind: isCard ? 'card' : 'account', raw },
      dup: null,
    },
  };
}

/**
 * Marca como "possível repetida" a transação do banco que bate com uma lançada à mão
 * (mesmo tipo e valor, até 2 dias de diferença). Cada lançamento manual casa com no máximo uma.
 */
export function markDuplicates(newTxs, manual) {
  const claimed = new Set();
  const dayNum = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
  for (const t of newTxs) {
    const match = manual.find((m) => !claimed.has(m.id) && m.type === t.type && m.amount === t.amount
      && Math.abs(dayNum(m.date) - dayNum(t.date)) <= 2);
    if (match) { claimed.add(match.id); t.dup = match.id; }
  }
}

/* ---------- Banco de dados ---------- */

async function userCategories(env, user) {
  const row = await env.DB.prepare('SELECT data FROM user_state WHERE user_id = ?1').bind(user).first();
  const cats = new Map();
  try {
    for (const c of JSON.parse(row?.data ?? '{}').categories ?? []) {
      if (c && typeof c.id === 'string' && (c.type === 'income' || c.type === 'expense')) cats.set(c.id, c.type);
    }
  } catch { /* estado ilegível: usa as padrão */ }
  if (!cats.size) for (const [id, type] of Object.entries(DEFAULT_TYPES)) cats.set(id, type);
  for (const [type, id] of Object.entries(FALLBACK)) if (!cats.has(id)) cats.set(id, type);
  return cats;
}

/** Categoria que você confirmou para cada descrição do banco (a mais recente vale). */
async function learnedCategories(env, user) {
  const { results } = await env.DB.prepare(
    `SELECT json_extract(data, '$.bank.raw') AS raw, json_extract(data, '$.categoryId') AS cat, json_extract(data, '$.type') AS type
     FROM transactions WHERE user_id = ?1 AND source = 'bank' AND deleted = 0 AND json_extract(data, '$.review') = 0
     ORDER BY updated_at`,
  ).bind(user).all();
  const map = new Map();
  for (const r of results) if (r.raw && r.cat) map.set(normalize(r.raw), { categoryId: r.cat, type: r.type });
  return map;
}

const parseJSON = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

export function publicItem(row) {
  return {
    id: row.item_id,
    connector: row.connector,
    imageUrl: /^https:\/\//.test(row.image_url) ? row.image_url : '',
    status: row.status,
    error: row.error,
    accounts: parseJSON(row.accounts, []),
    importFrom: row.import_from,
    lastImport: row.last_import,
    lastResult: parseJSON(row.last_result, {}),
    consentExpiresAt: row.consent_expires_at,
  };
}

function itemInfo(item) {
  return {
    connector: String(item?.connector?.name ?? '').slice(0, 80),
    image: String(item?.connector?.imageUrl ?? '').slice(0, 300),
    status: String(item?.status ?? '').slice(0, 40),
    error: String(item?.error?.message ?? '').slice(0, 300),
    updatedAt: String(item?.lastUpdatedAt ?? item?.updatedAt ?? '').slice(0, 40),
    consent: String(item?.consentExpiresAt ?? '').slice(0, 40),
  };
}

/** Grava transações novas (as que já existem, mesmo apagadas ou editadas, não são tocadas). */
async function insertNew(env, user, txs) {
  if (!txs.length) return 0;
  const ids = txs.map((t) => t.id);
  const existing = new Set();
  for (let i = 0; i < ids.length; i += 500) {
    const { results } = await env.DB.prepare(
      'SELECT id FROM transactions WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?2))',
    ).bind(user, JSON.stringify(ids.slice(i, i + 500))).all();
    for (const r of results) existing.add(r.id);
  }
  const fresh = txs.filter((t) => !existing.has(t.id));
  if (!fresh.length) return 0;

  const { results: manual } = await env.DB.prepare(
    `SELECT id, data FROM transactions WHERE user_id = ?1 AND source = 'app' AND deleted = 0 AND date >= ?2`,
  ).bind(user, addDays(fresh.reduce((a, t) => (t.date < a ? t.date : a), fresh[0].date), -3)).all();
  markDuplicates(fresh, manual.map((r) => parseJSON(r.data, null)).filter(Boolean));

  const { rev } = await env.DB.prepare('UPDATE users SET rev = rev + 1 WHERE id = ?1 RETURNING rev').bind(user).first();
  const now = Date.now();
  const stmts = [];
  for (let i = 0; i < fresh.length; i += CHUNK) {
    stmts.push(env.DB.prepare(
      `INSERT INTO transactions (user_id, id, data, date, source, deleted, rev, updated_at)
       SELECT ?1, json_extract(value, '$.id'), value, json_extract(value, '$.date'), 'bank', 0, ?2, ?3 FROM json_each(?4) WHERE true
       ON CONFLICT (user_id, id) DO NOTHING`,
    ).bind(user, rev, now, JSON.stringify(fresh.slice(i, i + CHUNK))));
  }
  await env.DB.batch(stmts);
  return fresh.length;
}

/**
 * Busca na Pluggy o item, as contas e as transações desde a última importação e grava as novas.
 * Erros da Pluggy ficam registrados no item (e são relançados só se `throwOnError`).
 */
export async function importItem(env, row, { throwOnError = false } = {}) {
  const user = row.user_id;
  const itemId = row.item_id;
  const now = Date.now();
  const skipped = {};
  try {
    const item = await pluggy.getItem(env, itemId);
    const info = itemInfo(item);
    const accounts = await pluggy.accounts(env, itemId);
    const accSummary = accounts.map((a) => ({
      id: String(a.id), name: accountLabel(a).slice(0, 60), type: a.type === 'CREDIT' ? 'card' : 'account',
    }));

    // Tem algum cartão conectado (neste item ou em outro)? Então pagamento de fatura não conta como gasto.
    const { results: others } = await env.DB.prepare('SELECT accounts FROM bank_items WHERE user_id = ?1 AND item_id != ?2')
      .bind(user, itemId).all();
    const hasCard = accSummary.some((a) => a.type === 'card')
      || others.some((r) => parseJSON(r.accounts, []).some((a) => a.type === 'card'));

    const lastDay = row.last_import ? dayFmt.format(new Date(row.last_import)) : null;
    const from = lastDay ? [row.import_from, addDays(lastDay, -OVERLAP_DAYS)].sort().pop() : row.import_from;
    const ctx = {
      itemId, now, hasCard, importFrom: row.import_from,
      cats: await userCategories(env, user),
      learned: await learnedCategories(env, user),
    };

    const txs = [];
    for (const acc of accounts) {
      if (!isPluggyId(String(acc.id))) continue;
      for (const ptx of await pluggy.transactions(env, String(acc.id), from)) {
        const r = convertTransaction(ptx, acc, ctx);
        if (r.tx) txs.push(r.tx);
        else skipped[r.skip] = (skipped[r.skip] ?? 0) + 1;
      }
    }
    const imported = await insertNew(env, user, txs);
    const result = { imported, seen: txs.length, skipped, at: now };
    await env.DB.prepare(
      `UPDATE bank_items SET connector = ?2, image_url = ?3, status = ?4, error = ?5, accounts = ?6, last_import = ?7,
         last_result = ?8, pluggy_updated_at = ?9, consent_expires_at = ?10 WHERE item_id = ?1`,
    ).bind(itemId, info.connector, info.image, info.status, info.error, JSON.stringify(accSummary), now,
      JSON.stringify(result), info.updatedAt, info.consent).run();
    return result;
  } catch (err) {
    const message = err instanceof PluggyError
      ? `Pluggy: ${err.status === 404 ? 'conexão não encontrada (foi removida na Pluggy?)' : err.message}`
      : 'Erro ao importar';
    console.error('importItem', itemId, err);
    await env.DB.prepare('UPDATE bank_items SET last_result = ?2 WHERE item_id = ?1')
      .bind(itemId, JSON.stringify({ imported: 0, skipped, error: message.slice(0, 200), at: now })).run();
    if (throwOnError) throw Object.assign(new Error(message), { status: err instanceof PluggyError ? err.status : 500 });
    return { imported: 0, error: message };
  }
}

/** A Pluggy avisou que transações sumiram do banco: remove as que você ainda não revisou. */
async function removeTransactions(env, user, ids) {
  const pg = ids.filter((id) => isPluggyId(id)).map((id) => `pg_${id}`);
  if (!pg.length) return;
  const { results } = await env.DB.prepare(
    `SELECT id FROM transactions WHERE user_id = ?1 AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))
     AND json_extract(data, '$.review') = 1`,
  ).bind(user, JSON.stringify(pg)).all();
  if (!results.length) return;
  const { rev } = await env.DB.prepare('UPDATE users SET rev = rev + 1 WHERE id = ?1 RETURNING rev').bind(user).first();
  await env.DB.prepare(
    `UPDATE transactions SET deleted = 1, rev = ?2, updated_at = ?3 WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?4))`,
  ).bind(user, rev, Date.now(), JSON.stringify(results.map((r) => r.id))).run();
}

/* ---------- Rotas ---------- */

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
const fail = (status, message) => json({ error: message }, status);

async function readBody(request, max = 20_000) {
  const text = await request.text();
  if (text.length > max) return null;
  try { return JSON.parse(text || '{}') ?? {}; } catch { return null; }
}

async function ownedItem(env, user, itemId) {
  if (!isPluggyId(itemId)) return null;
  return env.DB.prepare('SELECT * FROM bank_items WHERE item_id = ?1 AND user_id = ?2').bind(itemId, user).first();
}

function webhookUrl(env, url) {
  // A Pluggy só chama endereços https públicos (no `wrangler dev` local não há webhook).
  if (url.protocol !== 'https:') return undefined;
  const hook = new URL('/api/bank/webhook', url.origin);
  if (env.PLUGGY_WEBHOOK_TOKEN) hook.searchParams.set('key', env.PLUGGY_WEBHOOK_TOKEN);
  return hook.toString();
}

function defaultImportFrom() {
  return `${today().slice(0, 7)}-01`; // começo do mês atual
}

async function linkItem(env, user, body) {
  const itemId = String(body.itemId ?? '').trim();
  if (!isPluggyId(itemId)) return fail(400, 'ID de conexão inválido');
  let importFrom = typeof body.importFrom === 'string' && ISO_DAY.test(body.importFrom) ? body.importFrom : defaultImportFrom();
  const oldest = addDays(today(), -MAX_HISTORY_DAYS);
  if (importFrom < oldest) importFrom = oldest;
  if (importFrom > today()) importFrom = today();

  const taken = await env.DB.prepare('SELECT user_id FROM bank_items WHERE item_id = ?1').bind(itemId).first();
  if (taken && taken.user_id !== user) return fail(409, 'Essa conexão já está ligada a outra conta do Finance');

  let item;
  try {
    item = await pluggy.getItem(env, itemId);
  } catch (err) {
    if (err instanceof PluggyError && (err.status === 404 || err.status === 400)) return fail(404, 'A Pluggy não encontrou essa conexão');
    throw err;
  }
  // Conexões criadas pelo app levam o seu e-mail; uma conexão de outra pessoa não pode ser ligada aqui.
  if (item.clientUserId && String(item.clientUserId).toLowerCase() !== user) {
    return fail(403, 'Essa conexão foi criada por outra pessoa');
  }
  const info = itemInfo(item);
  await env.DB.prepare(
    `INSERT INTO bank_items (item_id, user_id, connector, image_url, status, error, import_from, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT (item_id) DO UPDATE SET connector = excluded.connector, image_url = excluded.image_url,
       status = excluded.status, error = excluded.error`,
  ).bind(itemId, user, info.connector, info.image, info.status, info.error, importFrom, Date.now()).run();
  const row = await ownedItem(env, user, itemId);
  const result = await importItem(env, row);
  return json({ item: publicItem(await ownedItem(env, user, itemId)), result });
}

/** Rotas autenticadas de /api/bank. Devolve null se não for uma delas. */
export async function handleBank(request, env, url, user) {
  const path = url.pathname;
  const method = request.method;
  if (!path.startsWith('/api/bank')) return null;

  if (path === '/api/bank' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM bank_items WHERE user_id = ?1 ORDER BY created_at').bind(user).all();
    return json({ configured: pluggyConfigured(env), items: results.map(publicItem) });
  }

  if (!pluggyConfigured(env)) return fail(503, 'Integração com bancos não configurada no servidor');

  if (path === '/api/bank/connect-token' && method === 'POST') {
    const body = await readBody(request);
    if (!body) return fail(400, 'JSON inválido');
    let itemId;
    if (body.itemId) {
      if (!(await ownedItem(env, user, body.itemId))) return fail(404, 'Conexão não encontrada');
      itemId = body.itemId;
    }
    const data = await pluggy.connectToken(env, { itemId, clientUserId: user, webhookUrl: webhookUrl(env, url) });
    return json({ accessToken: data.accessToken });
  }

  if (path === '/api/bank/items' && method === 'POST') {
    const body = await readBody(request);
    if (!body) return fail(400, 'JSON inválido');
    return linkItem(env, user, body);
  }

  if (path === '/api/bank/sync' && method === 'POST') {
    const { results } = await env.DB.prepare('SELECT * FROM bank_items WHERE user_id = ?1').bind(user).all();
    let imported = 0;
    for (const row of results) imported += (await importItem(env, row)).imported ?? 0;
    return json({ imported });
  }

  const m = path.match(/^\/api\/bank\/items\/([^/]+)(\/refresh)?$/);
  if (m) {
    const row = await ownedItem(env, user, decodeURIComponent(m[1]));
    if (!row) return fail(404, 'Conexão não encontrada');
    if (m[2] && method === 'POST') {
      // Pede dados novos ao banco (pode demorar; o resto chega pelo webhook) e importa o que já existe.
      let refreshed = true;
      try { await pluggy.refreshItem(env, row.item_id); } catch (err) { refreshed = false; console.warn('refresh', err?.status); }
      const result = await importItem(env, row, { throwOnError: true }).catch((err) => ({ error: err.message }));
      if (result.error) return fail(502, result.error);
      return json({ item: publicItem(await ownedItem(env, user, row.item_id)), result, refreshed });
    }
    if (!m[2] && method === 'DELETE') {
      // Só desliga do Finance: as transações já importadas continuam. O consentimento se revoga no banco/Meu Pluggy.
      await env.DB.prepare('DELETE FROM bank_items WHERE item_id = ?1 AND user_id = ?2').bind(row.item_id, user).run();
      return json({ ok: true });
    }
  }

  return fail(404, 'Rota não encontrada');
}

/**
 * Webhook da Pluggy (fora do login do Access). Aceita se a assinatura bater com PLUGGY_WEBHOOK_SECRET
 * ou se a chave da URL bater com PLUGGY_WEBHOOK_TOKEN. O corpo só diz "o item X mudou": o servidor
 * sempre busca os dados de novo na Pluggy com as próprias credenciais, nunca confia no conteúdo.
 */
export async function handleWebhook(request, env, url, ctx) {
  if (request.method !== 'POST') return fail(405, 'Use POST');
  if (!env.PLUGGY_WEBHOOK_SECRET && !env.PLUGGY_WEBHOOK_TOKEN) return fail(503, 'Webhook não configurado');
  const raw = await request.text();
  if (raw.length > 64_000) return fail(413, 'Grande demais');
  const bySignature = await verifyWebhookSignature(env.PLUGGY_WEBHOOK_SECRET, request.headers.get('x-pluggy-signature'), raw);
  const byToken = Boolean(env.PLUGGY_WEBHOOK_TOKEN) && safeEqual(url.searchParams.get('key') ?? '', env.PLUGGY_WEBHOOK_TOKEN);
  if (!bySignature && !byToken) return fail(401, 'Assinatura inválida');

  const event = parseJSON(raw, null);
  const itemId = event?.itemId;
  if (!event || !isPluggyId(itemId)) return json({ ok: true });
  const row = await env.DB.prepare('SELECT * FROM bank_items WHERE item_id = ?1').bind(itemId).first();
  if (!row) return json({ ok: true }); // conexão que não é do Finance (ou já desligada)

  switch (event.event) {
    case 'item/created':
    case 'item/updated':
    case 'item/login_succeeded':
    case 'transactions/created':
      ctx.waitUntil(importItem(env, row));
      break;
    case 'transactions/deleted':
      if (Array.isArray(event.transactionIds)) ctx.waitUntil(removeTransactions(env, row.user_id, event.transactionIds.slice(0, 500)));
      break;
    case 'item/error':
    case 'item/waiting_user_action':
    case 'item/waiting_user_input':
    case 'item/deleted': {
      const status = { 'item/error': 'LOGIN_ERROR', 'item/deleted': 'DELETED' }[event.event] ?? 'WAITING_USER_ACTION';
      await env.DB.prepare('UPDATE bank_items SET status = ?2, error = ?3 WHERE item_id = ?1')
        .bind(itemId, status, String(event.error?.message ?? '').slice(0, 300)).run();
      break;
    }
    default:
      break;
  }
  return json({ ok: true });
}

/** Rotina agendada: importa os itens mais antigos (rede de segurança caso algum webhook se perca). */
export async function scheduledImport(env) {
  if (!pluggyConfigured(env)) return;
  const { results } = await env.DB.prepare(
    `SELECT * FROM bank_items WHERE status != 'DELETED' AND last_import < ?1 ORDER BY last_import LIMIT ?2`,
  ).bind(Date.now() - CRON_MIN_AGE_MS, CRON_ITEMS).all();
  for (const row of results) await importItem(env, row);
}
