// Tela "Bancos": conexões com os bancos (Pluggy / Open Finance) e transações que chegaram e
// ainda precisam de uma olhada ("a revisar").

import { icon } from '../icons.js';
import { store, getCategory, categoriesOf, txInMonth } from '../store.js';
import { sync } from '../sync.js';
import { bank, loadBank, linkItem, refreshItem, unlinkItem, openPluggyConnect, reviewList, notifyBank } from '../bank.js';
import { pageHeader, categoryIcon, emptyMini, toast } from '../components/ui.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { escapeHtml, money, signedMoney, formatDateBR, dayLabel, monthName, todayISO } from '../utils.js';

const REVIEW_PAGE = 25;
let reviewShown = REVIEW_PAGE;

const STATUS = {
  UPDATED: ['ok', 'Atualizado'],
  UPDATING: ['progress', 'Atualizando…'],
  MERGING: ['progress', 'Atualizando…'],
  LOGIN_ERROR: ['over', 'Precisa reconectar'],
  OUTDATED: ['warn', 'Desatualizado'],
  WAITING_USER_INPUT: ['warn', 'Precisa reconectar'],
  WAITING_USER_ACTION: ['warn', 'Precisa reconectar'],
  DELETED: ['over', 'Removida na Pluggy'],
};
const needsReconnect = (s) => ['LOGIN_ERROR', 'OUTDATED', 'WAITING_USER_INPUT', 'WAITING_USER_ACTION'].includes(s);

function ago(ms) {
  if (!ms) return 'nunca';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

function bankLogo(item, size = 44) {
  if (item.imageUrl) {
    // Se o logo não carregar, sobra o ícone que fica por baixo da imagem.
    return `<span class="bank-logo" style="width:${size}px;height:${size}px">${icon('database', 20)}<img src="${escapeHtml(item.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;
  }
  return `<span class="tx-icon" style="--c:var(--primary);width:${size}px;height:${size}px">${icon('database', 20)}</span>`;
}

function resultLine(r) {
  if (!r || !r.at) return 'Ainda não importou nada.';
  if (r.error) return `<span class="neg">${escapeHtml(r.error)}</span>`;
  const sk = r.skipped ?? {};
  const ignored = (sk.cardPayment ?? 0) + (sk.ownTransfer ?? 0);
  return `${r.imported ? `<strong>${r.imported} nova${r.imported === 1 ? '' : 's'}</strong>` : 'Nada novo'} na última busca`
    + (ignored ? ` · ${ignored} ignorada${ignored === 1 ? '' : 's'} (fatura/transferência entre suas contas)` : '')
    + (sk.pending ? ` · ${sk.pending} pendente${sk.pending === 1 ? '' : 's'}` : '');
}

function itemCard(item) {
  const [cls, label] = STATUS[item.status] ?? ['warn', item.status || 'Sem status'];
  const busy = bank.busy.has(item.id);
  return `<li class="bank-item" data-item="${escapeHtml(item.id)}">
    <div class="bank-item-top">
      ${bankLogo(item)}
      <span class="row-main">
        <strong>${escapeHtml(item.connector || 'Conexão')}</strong>
        <small>Desde ${formatDateBR(item.importFrom)} · buscou ${ago(item.lastImport)}</small>
      </span>
      <span class="status-pill ${cls}">${label}</span>
    </div>
    ${item.accounts.length ? `<div class="bank-accounts">${item.accounts.map((a) => `<span class="chip">${icon(a.type === 'card' ? 'card' : 'database', 14)} ${escapeHtml(a.name)}</span>`).join('')}</div>` : ''}
    <p class="bank-result">${resultLine(item.lastResult)}</p>
    ${item.error ? `<p class="bank-result neg">${escapeHtml(item.error)}</p>` : ''}
    <div class="bank-actions">
      <button type="button" class="btn btn-ghost" data-refresh="${escapeHtml(item.id)}" ${busy ? 'disabled' : ''}>${icon('repeat', 16)} ${busy ? 'Buscando…' : 'Atualizar'}</button>
      ${needsReconnect(item.status) ? `<button type="button" class="btn btn-primary" data-reconnect="${escapeHtml(item.id)}">${icon('alert', 16)} Reconectar</button>` : ''}
      <button type="button" class="linkish" data-unlink="${escapeHtml(item.id)}">Desconectar</button>
    </div>
  </li>`;
}

function categoryOptions(t) {
  return categoriesOf(t.type).map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === t.categoryId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
}

function reviewRow(t) {
  const c = getCategory(t.categoryId, t.type);
  const dup = t.dup ? store.state.transactions.find((x) => x.id === t.dup) : null;
  return `<li class="review-row${dup ? ' has-dup' : ''}" data-review="${escapeHtml(t.id)}">
    <div class="review-main">
      ${categoryIcon(c)}
      <span class="row-main">
        <strong>${escapeHtml(t.description)}</strong>
        <small>${dayLabel(t.date)} · ${escapeHtml(t.bank.account)}</small>
      </span>
      <span class="tx-amount ${t.type}">${signedMoney(t.amount, t.type)}</span>
    </div>
    <div class="review-actions">
      <select class="select input" data-review-cat aria-label="Categoria de ${escapeHtml(t.description)}">${categoryOptions(t)}</select>
      <button type="button" class="btn btn-primary" data-confirm="${escapeHtml(t.id)}">${icon('check', 16)} OK</button>
      <button type="button" class="icon-btn" data-edit-tx="${escapeHtml(t.id)}" aria-label="Editar" title="Editar">${icon('pencil', 18)}</button>
    </div>
    ${dup ? `<div class="dup-box">
      ${icon('alert', 16)}
      <span>Parece a mesma de <strong>“${escapeHtml(dup.description)}”</strong> (${formatDateBR(dup.date)}) que você lançou à mão.</span>
      <span class="dup-buttons">
        <button type="button" class="chip-btn" data-keep-bank="${escapeHtml(t.id)}">Ficar com a do banco</button>
        <button type="button" class="chip-btn" data-keep-mine="${escapeHtml(t.id)}">Ficar com a minha</button>
        <button type="button" class="chip-btn" data-not-dup="${escapeHtml(t.id)}">São diferentes</button>
      </span>
    </div>` : ''}
  </li>`;
}

function setupCard() {
  return `<section class="card bank-setup">
    <div class="card-head"><div><h2>Falta configurar a Pluggy no servidor</h2>
      <p class="card-sub">É uma vez só. O passo a passo completo está no README da beta 0.9.0.</p></div></div>
    <ol class="steps">
      <li>Crie a conta gratuita em <strong>dashboard.pluggy.ai</strong> e uma aplicação.</li>
      <li>No PowerShell, na pasta do projeto: <code>npx wrangler secret put PLUGGY_CLIENT_ID</code> e <code>npx wrangler secret put PLUGGY_CLIENT_SECRET</code>.</li>
      <li>Para receber avisos na hora: <code>npx wrangler secret put PLUGGY_WEBHOOK_TOKEN</code> e libere <code>/api/bank/webhook</code> no Access.</li>
      <li>Rode <code>npm run db:migrate</code> e <code>npm run deploy</code>, e recarregue esta página.</li>
    </ol>
  </section>`;
}

function introCard() {
  return `<section class="card bank-intro">
    <div class="card-head"><div><h2>Conecte seu banco</h2>
      <p class="card-sub">As transações chegam sozinhas, já com categoria. Você só confere.</p></div></div>
    <ul class="feature-list">
      ${[['database', 'Open Finance oficial', 'Você autoriza no app do banco. O Finance nunca vê sua senha e só consegue ler.'],
        ['sparkles', 'Categoria automática', 'Pelas regras do app e pelo que você já confirmou antes.'],
        ['alert', 'Sem contar duas vezes', 'Pagamento de fatura e transferência entre suas contas ficam de fora; lançamentos repetidos são avisados.']]
        .map(([ic, t, d]) => `<li class="row"><span class="tx-icon" style="--c:var(--primary)">${icon(ic)}</span>
          <span class="row-main"><strong>${t}</strong><small>${d}</small></span></li>`).join('')}
    </ul>
    <button type="button" class="btn btn-primary" data-connect>${icon('plus', 18)} Conectar banco</button>
  </section>`;
}

export function render(root, ctx) {
  loadBank();
  const header = pageHeader({
    title: 'Bancos',
    subtitle: 'Transações que chegam sozinhas das suas contas (Open Finance via Pluggy)',
    actions: bank.configured ? `<button type="button" class="btn btn-primary" data-connect>${icon('plus', 18)} Conectar banco</button>` : '',
  });

  if (sync.status === 'local' && bank.available === false) {
    root.innerHTML = `${header}<section class="card">${emptyMini('A integração com bancos funciona na versão publicada na Cloudflare (com login). Aqui os dados ficam só neste navegador.', 'database')}</section>`;
    return;
  }
  if (!bank.loaded || (bank.loading && !bank.items.length)) {
    root.innerHTML = `${header}<section class="card">${emptyMini('Carregando suas conexões…', 'repeat')}</section>`;
    return;
  }
  if (bank.error && !bank.items.length) {
    root.innerHTML = `${header}<section class="card">${emptyMini(escapeHtml(bank.error), 'alert')}
      <p class="center"><button type="button" class="btn btn-ghost" data-retry>Tentar de novo</button></p></section>`;
    bind(root, ctx);
    return;
  }
  if (!bank.configured) {
    root.innerHTML = `${header}${setupCard()}`;
    return;
  }

  const review = reviewList();
  const fromBank = txInMonth(ctx.month).filter((t) => t.source === 'bank');
  const spent = fromBank.filter((t) => t.type === 'expense').reduce((a, t) => a + t.amount, 0);
  const last = Math.max(0, ...bank.items.map((i) => i.lastImport || 0));
  const dups = review.filter((t) => t.dup).length;

  const kpis = `
    <section class="card sub-kpis">
      <div class="sub-kpi main bank">
        <small>A revisar</small>
        <strong>${review.length}</strong>
        <span>${review.length ? `${dups ? `${dups} possível${dups === 1 ? '' : 'eis'} repetida${dups === 1 ? '' : 's'} · ` : ''}confira a categoria e dê OK` : 'tudo conferido'}</span>
      </div>
      <div class="sub-kpi">
        <small>Do banco em ${monthName(ctx.month)}</small>
        <strong>${fromBank.length}</strong>
        <span>transações · ${money(spent)} em gastos</span>
      </div>
      <div class="sub-kpi">
        <small>Conexões</small>
        <strong>${bank.items.length}</strong>
        <span>${bank.items.reduce((a, i) => a + i.accounts.length, 0)} contas e cartões</span>
      </div>
      <div class="sub-kpi">
        <small>Última busca</small>
        <strong class="small-strong">${last ? ago(last) : '—'}</strong>
        <span>e a cada 4 h automaticamente</span>
      </div>
    </section>`;

  const shown = review.slice(0, reviewShown);
  const reviewCard = `
    <section class="card">
      <div class="card-head"><div><h2>A revisar</h2>
        <p class="card-sub">Confira a categoria e dê OK. Da próxima vez, a mesma descrição já vem com a categoria que você escolheu.</p></div>
        ${review.length > 1 ? `<button type="button" class="btn btn-ghost" data-confirm-all>${icon('check', 16)} Confirmar todas (${review.length})</button>` : ''}
      </div>
      ${review.length ? `<ul class="review-list">${shown.map(reviewRow).join('')}</ul>
        ${review.length > shown.length ? `<p class="center"><button type="button" class="btn btn-ghost" data-more>Mostrar mais (${review.length - shown.length})</button></p>` : ''}`
        : emptyMini(bank.items.length ? 'Nada para revisar. Quando chegarem transações novas, elas aparecem aqui.' : 'Conecte um banco para as transações começarem a chegar.', 'check')}
    </section>`;

  const itemsCard = bank.items.length ? `
    <section class="card">
      <div class="card-head"><div><h2>Conexões</h2><p class="card-sub">O consentimento pode ser revogado a qualquer momento no app do banco ou no Meu Pluggy.</p></div></div>
      <ul class="bank-items">${bank.items.map(itemCard).join('')}</ul>
    </section>` : introCard();

  root.innerHTML = `${header}${bank.items.length ? kpis : ''}
    ${bank.error ? `<div class="notice warn">${icon('alert', 18)}<span>${escapeHtml(bank.error)}</span></div>` : ''}
    <div class="sub-layout">${reviewCard}<div class="stack">${itemsCard}</div></div>`;
  bind(root, ctx);
}

/* ---------- Ações ---------- */

function openConnectModal() {
  const first = `${todayISO().slice(0, 7)}-01`;
  const min = new Date(Date.now() - 364 * 86400000).toISOString().slice(0, 10);
  openModal({
    title: 'Conectar banco',
    size: 'sm',
    content: `
      <form class="form" novalidate>
        <div class="field">
          <label for="bank-from">Importar transações a partir de</label>
          <input class="input" type="date" id="bank-from" name="from" value="${first}" min="${min}" max="${todayISO()}">
          <small class="hint">Se você já lançou à mão algo desse período, o app avisa quando achar uma transação parecida.</small>
        </div>
        <p class="hint">Vai abrir a janela da <strong>Pluggy</strong>. Escolha seu banco (ou o <strong>Meu Pluggy</strong>, se já conectou suas contas lá) e autorize.</p>
        <details class="manual-item">
          <summary>Já tenho o ID da conexão</summary>
          <div class="field">
            <label for="bank-item">ID da conexão (item) na Pluggy</label>
            <input class="input" id="bank-item" name="item" placeholder="ex.: 6f1b0c2e-…" autocomplete="off" maxlength="64">
          </div>
        </details>
        <p class="form-error" data-error hidden></p>
        <div class="modal-actions">
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary">${icon('database', 18)} Continuar</button>
        </div>
      </form>`,
    onMount(el, close) {
      const form = el.querySelector('form');
      const error = el.querySelector('[data-error]');
      const submit = form.querySelector('[type=submit]');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const from = form.from.value;
        const manual = form.item.value.trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) { error.textContent = 'Escolha uma data.'; error.hidden = false; return; }
        submit.disabled = true;
        error.hidden = true;
        let itemId;
        try {
          itemId = manual || await openPluggyConnect();
        } catch (err) {
          error.textContent = err.message;
          error.hidden = false;
          submit.disabled = false;
          return;
        }
        if (!itemId) { submit.disabled = false; return; } // fechou o widget sem conectar
        close();
        toast('Importando transações…');
        await handle(async () => {
          const r = await linkItem(itemId, from);
          toast(r?.error ? r.error : `${r?.imported ?? 0} transações importadas`, r?.error ? 'error' : 'success');
        });
      });
    },
  });
}

async function handle(fn) {
  try { await fn(); } catch (err) { toast(err.message, 'error'); }
}

function bind(root) {
  root.querySelectorAll('[data-connect]').forEach((b) => b.addEventListener('click', openConnectModal));
  root.querySelector('[data-retry]')?.addEventListener('click', () => loadBank(true));
  root.querySelector('[data-more]')?.addEventListener('click', () => { reviewShown += REVIEW_PAGE; notifyBank(); });

  root.querySelectorAll('[data-refresh]').forEach((b) => b.addEventListener('click', () => handle(async () => {
    const r = await refreshItem(b.dataset.refresh);
    toast(r?.imported ? `${r.imported} transações novas` : 'Nada novo por enquanto. Se o banco ainda estiver atualizando, chega em alguns minutos.');
  })));
  root.querySelectorAll('[data-reconnect]').forEach((b) => b.addEventListener('click', () => handle(async () => {
    const id = await openPluggyConnect({ itemId: b.dataset.reconnect });
    if (id) { await refreshItem(id); toast('Conexão renovada'); }
  })));
  root.querySelectorAll('[data-unlink]').forEach((b) => b.addEventListener('click', () => handle(async () => {
    const item = bank.items.find((i) => i.id === b.dataset.unlink);
    const ok = await confirmDialog({
      title: 'Desconectar banco?',
      message: `O Finance para de buscar transações de <strong>${escapeHtml(item?.connector || 'esta conexão')}</strong>. As que já chegaram continuam no app. Para revogar o acesso de vez, cancele o consentimento no app do banco ou no Meu Pluggy.`,
      confirmLabel: 'Desconectar',
      danger: true,
    });
    if (!ok) return;
    await unlinkItem(b.dataset.unlink);
    toast('Banco desconectado');
  })));

  root.querySelectorAll('[data-review]').forEach((row) => {
    const id = row.dataset.review;
    const select = row.querySelector('[data-review-cat]');
    row.querySelector('[data-confirm]').addEventListener('click', () => {
      store.confirmTransactions([id], { categoryId: select.value });
    });
    row.querySelector('[data-keep-bank]')?.addEventListener('click', () => {
      const t = store.state.transactions.find((x) => x.id === id);
      if (t?.dup) store.deleteTransaction(t.dup);
      store.confirmTransactions([id], { categoryId: select.value });
      toast('Ficou a do banco; a lançada à mão foi apagada');
    });
    row.querySelector('[data-keep-mine]')?.addEventListener('click', () => {
      store.deleteTransaction(id);
      toast('Ficou a sua; a do banco foi apagada');
    });
    row.querySelector('[data-not-dup]')?.addEventListener('click', () => store.clearDuplicate(id));
  });
  root.querySelector('[data-confirm-all]')?.addEventListener('click', async () => {
    const list = reviewList();
    const dups = list.filter((t) => t.dup).length;
    const ok = await confirmDialog({
      title: `Confirmar ${list.length} transações?`,
      message: `Todas ficam com a categoria sugerida.${dups ? ` <strong>${dups}</strong> parece${dups === 1 ? '' : 'm'} repetida${dups === 1 ? '' : 's'} de lançamentos manuais e ${dups === 1 ? 'fica' : 'ficam'} para você decidir.` : ''}`,
      confirmLabel: 'Confirmar',
    });
    if (!ok) return;
    store.confirmTransactions(list.filter((t) => !t.dup).map((t) => t.id));
    toast('Transações confirmadas');
  });
}
