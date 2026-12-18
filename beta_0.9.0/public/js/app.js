// Ponto de entrada: monta o menu, faz o roteamento por hash (#/rota) e re-renderiza as telas
// sempre que os dados mudam ou o mês selecionado muda.

import { store } from './store.js';
import { icon } from './icons.js';
import { currentMonth, addMonths, defaultDateFor } from './utils.js';
import { openTransactionModal } from './components/transaction-form.js';
import { sync, startSync, syncNow } from './sync.js';
import { escapeHtml } from './utils.js';
import * as dashboard from './views/dashboard.js';
import * as transactions from './views/transactions.js';
import * as categories from './views/categories.js';
import * as importer from './views/import.js';
import * as settings from './views/settings.js';
import * as goals from './views/goals.js';
import * as subscriptions from './views/subscriptions.js';
import * as bills from './views/bills.js';
import * as banks from './views/banks.js';
import { bank, reviewList } from './bank.js';

const ROUTES = {
  dashboard: { label: 'Visão geral', icon: 'grid', view: dashboard },
  transacoes: { label: 'Transações', icon: 'arrows', view: transactions },
  bancos: { label: 'Bancos', icon: 'database', view: banks },
  categorias: { label: 'Categorias', icon: 'tag', view: categories },
  metas: { label: 'Metas', icon: 'target', view: goals },
  assinaturas: { label: 'Assinaturas', icon: 'repeat', view: subscriptions },
  contas: { label: 'Contas', icon: 'wallet', view: bills },
  importar: { label: 'Importar', icon: 'upload', view: importer },
  configuracoes: { label: 'Ajustes', icon: 'sliders', view: settings },
};

// Módulos planejados (inspirados nas referências de design) — aparecem no menu como "em breve".
const COMING_SOON = [];

const MONTH_KEY = 'finance:selected-month';
const isMonth = (v) => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);

function readSavedMonth() {
  try {
    const saved = sessionStorage.getItem(MONTH_KEY);
    return isMonth(saved) ? saved : currentMonth();
  } catch {
    return currentMonth();
  }
}

const ctx = {
  month: readSavedMonth(),
  setMonth(month, rerender = true) {
    if (!isMonth(month)) return;
    ctx.month = month;
    try { sessionStorage.setItem(MONTH_KEY, month); } catch { /* sem storage, segue a vida */ }
    if (rerender) render();
  },
};

const currentRoute = () => {
  const name = location.hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return ROUTES[name] ? name : 'dashboard';
};

function renderSidebar(active) {
  const toReview = reviewList().length;
  document.getElementById('sidebar').innerHTML = `
    <a class="brand" href="#/dashboard">
      <span class="brand-mark">${icon('logo', 20)}</span>
      <span>Finance<small>beta 0.9.0</small></span>
    </a>
    <nav class="nav">
      ${Object.entries(ROUTES).map(([key, r]) => `
        <a href="#/${key}" class="${key === active ? 'active' : ''}" ${key === active ? 'aria-current="page"' : ''}>
          ${icon(r.icon)}<span>${r.label}</span>${key === 'bancos' && toReview ? `<b class="nav-badge" aria-label="${toReview} a revisar">${toReview > 99 ? '99+' : toReview}</b>` : ''}
        </a>`).join('')}
      ${COMING_SOON.length ? '<span class="nav-label">Em breve</span>' : ''}
      ${COMING_SOON.map((r) => `<span class="nav-soon">${icon(r.icon)}<span>${r.label}</span></span>`).join('')}
    </nav>
    <button type="button" class="btn btn-primary sidebar-cta" data-action="new-transaction">${icon('plus', 18)} Nova transação</button>
    <div class="sidebar-foot" data-sync-foot>${syncFoot()}</div>`;
  // No celular a barra inferior rola: mantém o item ativo visível.
  const nav = document.querySelector('.nav');
  const activeLink = nav.querySelector('a.active');
  if (activeLink && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft = activeLink.offsetLeft - (nav.clientWidth - activeLink.offsetWidth) / 2;
  }
}

/** Rodapé do menu: onde os dados estão salvos e a situação da sincronização. */
function syncFoot() {
  const label = {
    local: 'Dados salvos localmente neste navegador.',
    syncing: 'Sincronizando…',
    synced: `Sincronizado${sync.lastSync ? ` às ${sync.lastSync.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`,
    offline: 'Sem internet: salvo neste navegador, envia quando voltar.',
    error: 'Não foi possível sincronizar agora. Tentando de novo…',
    auth: 'Sua sessão expirou.',
  }[sync.status];
  if (sync.status === 'local') return `<p>${label}</p>`;
  return `
    <p class="sync-line ${sync.status}"><span class="sync-dot"></span>${label}</p>
    ${sync.email ? `<p class="sync-email" title="${escapeHtml(sync.email)}">${escapeHtml(sync.email)}</p>` : ''}
    <p class="sync-actions">
      ${sync.status === 'auth'
        ? '<a href="" data-reload>Entrar de novo</a>'
        : '<button type="button" class="linkish" data-sync-now>Sincronizar</button>'}
      <a href="/cdn-cgi/access/logout">Sair</a>
    </p>`;
}

function renderSyncFoot() {
  const el = document.querySelector('[data-sync-foot]');
  if (el) el.innerHTML = syncFoot();
}

function render() {
  const route = currentRoute();
  renderSidebar(route);
  const root = document.getElementById('view');
  // Preserva a rolagem ao re-renderizar a mesma tela (ex.: após salvar uma transação).
  const scroll = window.scrollY;
  ROUTES[route].view.render(root, ctx);
  window.scrollTo(0, scroll);
}

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

store.subscribe(() => render());

// Ações globais via atributos data-* (funcionam em qualquer tela).
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-sync-now]')) { syncNow(); return; }
  if (e.target.closest('[data-reload]')) { e.preventDefault(); location.reload(); return; }
  const el = e.target.closest('[data-month], [data-month-step], [data-action], [data-edit-tx]');
  if (!el || el.closest('.modal')) return;

  if (el.dataset.month) ctx.setMonth(el.dataset.month);
  else if (el.dataset.monthStep) ctx.setMonth(addMonths(ctx.month, Number(el.dataset.monthStep)));
  else if (el.dataset.action === 'new-transaction') openTransactionModal(null, { date: defaultDateFor(ctx.month) });
  else if (el.dataset.editTx) {
    const tx = store.state.transactions.find((t) => t.id === el.dataset.editTx);
    if (tx) openTransactionModal(tx);
  }
});

// Atalho: tecla "N" abre uma nova transação (fora de campos de texto e modais).
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('.modal-backdrop')) return;
  e.preventDefault();
  openTransactionModal(null, { date: defaultDateFor(ctx.month) });
});

sync.onChange(renderSyncFoot);
bank.onChange(() => { if (currentRoute() === 'bancos') render(); });
render();
startSync();
