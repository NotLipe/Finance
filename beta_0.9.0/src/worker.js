// Worker do Finance: serve a API em /api/*. O site (public/) é servido direto pela Cloudflare.
//
// Rotas:
//   GET  /api/me                  → quem está logado
//   GET  /api/sync?since=<rev>    → o que mudou desde a revisão <rev> (estado + transações)
//   POST /api/sync                → grava mudanças do app: { state?, upserts?: [transação], deletes?: [id] }
//   /api/bank/...                 → integração com bancos (ver src/bank.js)
//   POST /api/bank/webhook        → avisos da Pluggy (fora do login; protegido por assinatura)
//
// Além das requisições, o Worker roda uma rotina agendada (cron em wrangler.jsonc) que busca
// transações novas nos bancos conectados.

import { authenticate } from './auth.js';
import { handleBank, handleWebhook, scheduledImport } from './bank.js';

const MAX_BODY = 1_500_000; // bytes por requisição (o D1 aceita valores de até ~2 MB)
const MAX_TX_BYTES = 4_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const error = (status, message) => json({ error: message }, status);

/* ---------- Validação (o app também valida, mas o servidor não confia no cliente) ---------- */

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function cleanTransaction(t) {
  if (!t || typeof t !== 'object') return null;
  if (typeof t.id !== 'string' || !t.id || t.id.length > 64) return null;
  if (t.type !== 'income' && t.type !== 'expense') return null;
  if (!Number.isInteger(t.amount) || t.amount <= 0 || t.amount > 1e13) return null;
  if (typeof t.date !== 'string' || !ISO.test(t.date)) return null;
  const s = JSON.stringify(t);
  if (s.length > MAX_TX_BYTES) return null;
  return t;
}

function cleanState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const { transactions, ...rest } = state; // transações nunca vão no estado
  return rest;
}

/* ---------- Banco ---------- */

async function ensureUser(env, email) {
  await env.DB.prepare('INSERT OR IGNORE INTO users (id, email, rev, created_at) VALUES (?1, ?1, 0, ?2)')
    .bind(email, Date.now()).run();
}

async function getSync(env, user, since) {
  const { rev } = await env.DB.prepare('SELECT rev FROM users WHERE id = ?1').bind(user).first();
  if (since >= rev) return { rev, state: null, transactions: [] };

  const [stateRow, txRows] = await env.DB.batch([
    env.DB.prepare('SELECT data, rev FROM user_state WHERE user_id = ?1 AND rev > ?2').bind(user, since),
    env.DB.prepare('SELECT id, data, deleted FROM transactions WHERE user_id = ?1 AND rev > ?2 ORDER BY rev').bind(user, since),
  ]);
  const st = stateRow.results[0];
  return {
    rev,
    state: st ? JSON.parse(st.data) : null,
    transactions: txRows.results.map((r) => (r.deleted ? { id: r.id, deleted: true } : JSON.parse(r.data))),
  };
}

async function postSync(env, user, body) {
  const state = body.state === undefined ? undefined : cleanState(body.state);
  if (body.state !== undefined && !state) return error(400, 'Estado inválido');
  const upserts = Array.isArray(body.upserts) ? body.upserts : [];
  const deletes = Array.isArray(body.deletes) ? body.deletes.filter((id) => typeof id === 'string' && id.length <= 64) : [];
  const clean = upserts.map(cleanTransaction);
  const bad = clean.findIndex((t) => !t);
  if (bad >= 0) return error(400, `Transação inválida na posição ${bad}`);
  if (state === undefined && !clean.length && !deletes.length) {
    const { rev } = await env.DB.prepare('SELECT rev FROM users WHERE id = ?1').bind(user).first();
    return json({ rev });
  }

  // Nova revisão do usuário; todas as linhas alteradas nesta gravação recebem esse número.
  const { rev } = await env.DB.prepare('UPDATE users SET rev = rev + 1 WHERE id = ?1 RETURNING rev').bind(user).first();
  const now = Date.now();
  const stmts = [];
  if (state !== undefined) {
    stmts.push(env.DB.prepare(
      `INSERT INTO user_state (user_id, data, rev, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, rev = excluded.rev, updated_at = excluded.updated_at`,
    ).bind(user, JSON.stringify(state), rev, now));
  }
  if (clean.length) {
    // Uma única instrução para todas as transações (json_each percorre a lista).
    stmts.push(env.DB.prepare(
      `INSERT INTO transactions (user_id, id, data, date, source, deleted, rev, updated_at)
       SELECT ?1, json_extract(value, '$.id'), value, json_extract(value, '$.date'), 'app', 0, ?2, ?3 FROM json_each(?4) WHERE true
       ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data, date = excluded.date, deleted = 0,
         rev = excluded.rev, updated_at = excluded.updated_at`,
    ).bind(user, rev, now, JSON.stringify(clean)));
  }
  if (deletes.length) {
    stmts.push(env.DB.prepare(
      `UPDATE transactions SET deleted = 1, rev = ?2, updated_at = ?3
       WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?4))`,
    ).bind(user, rev, now, JSON.stringify(deletes)));
  }
  await env.DB.batch(stmts);
  return json({ rev });
}

/* ---------- Roteamento ---------- */

async function handleApi(request, env, url, ctx) {
  // O webhook vem da Pluggy, não de uma pessoa logada: tem a própria verificação.
  if (url.pathname === '/api/bank/webhook') return handleWebhook(request, env, url, ctx);

  const email = await authenticate(request, env);
  if (!email) return error(401, 'Não autenticado');
  await ensureUser(env, email);

  if (url.pathname === '/api/me' && request.method === 'GET') {
    return json({ email });
  }

  if (url.pathname === '/api/sync' && request.method === 'GET') {
    const since = Math.max(0, Number.parseInt(url.searchParams.get('since') ?? '0', 10) || 0);
    return json(await getSync(env, email, since));
  }

  if (url.pathname === '/api/sync' && request.method === 'POST') {
    const text = await request.text();
    if (text.length > MAX_BODY) return error(413, 'Requisição grande demais');
    let body;
    try { body = JSON.parse(text); } catch { return error(400, 'JSON inválido'); }
    return postSync(env, email, body ?? {});
  }

  const bank = await handleBank(request, env, url, email);
  if (bank) return bank;

  return error(404, 'Rota não encontrada');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (err) {
        console.error(err);
        return error(500, 'Erro interno');
      }
    }
    // Qualquer outro caminho que não seja um arquivo do site.
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(scheduledImport(env));
  },
};
