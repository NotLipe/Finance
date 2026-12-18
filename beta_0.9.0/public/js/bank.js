// Integração com bancos no app: conversa com /api/bank (servidor) e abre o widget da Pluggy.
// As transações em si chegam pela sincronização normal (sync.js); aqui ficam só as conexões.

import { store } from './store.js';
import { syncNow } from './sync.js';

// Widget oficial da Pluggy (Pluggy Connect). A versão fixa vem primeiro; "latest" é o plano B.
const WIDGET_URLS = [
  'https://cdn.pluggy.ai/pluggy-connect/v2.16.0/pluggy-connect.js',
  'https://cdn.pluggy.ai/pluggy-connect/latest/pluggy-connect.js',
];

/** Situação das conexões, compartilhada entre as telas. */
export const bank = {
  loaded: false,
  loading: false,
  available: null, // false = sem servidor (modo local) ou sem login
  configured: false,
  items: [],
  error: null,
  busy: new Set(), // ids de itens com ação em andamento
  listeners: new Set(),
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
};

const emit = () => bank.listeners.forEach((fn) => fn(bank));

/** Pede para as telas se redesenharem (ex.: "mostrar mais"). */
export const notifyBank = emit;

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/bank${path}`, {
      method,
      credentials: 'same-origin',
      redirect: 'manual',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Confira a internet.');
  }
  if (res.type === 'opaqueredirect' || res.status === 401) throw Object.assign(new Error('Sua sessão expirou. Recarregue a página.'), { auth: true });
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  if (!isJson) throw Object.assign(new Error('Servidor indisponível'), { noServer: true });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

/** Carrega as conexões (uma vez; `force` para recarregar). */
export async function loadBank(force = false) {
  if (bank.loading || (bank.loaded && !force)) return;
  bank.loading = true;
  emit();
  try {
    const data = await api('');
    Object.assign(bank, { available: true, configured: data.configured, items: data.items ?? [], error: null });
  } catch (err) {
    Object.assign(bank, err.noServer ? { available: false, error: null } : { error: err.message });
  } finally {
    bank.loading = false;
    bank.loaded = true;
    emit();
  }
}

function upsertItem(item) {
  const i = bank.items.findIndex((x) => x.id === item.id);
  if (i >= 0) bank.items[i] = item;
  else bank.items.push(item);
}

async function withBusy(id, fn) {
  bank.busy.add(id);
  emit();
  try { return await fn(); } finally { bank.busy.delete(id); emit(); }
}

/** Liga ao Finance uma conexão criada no widget (ou colada à mão) e importa as transações. */
export async function linkItem(itemId, importFrom) {
  return withBusy(itemId, async () => {
    const data = await api('/items', { method: 'POST', body: { itemId, importFrom } });
    upsertItem(data.item);
    await syncNow();
    return data.result;
  });
}

/** Pede dados novos ao banco e importa o que já tiver chegado. */
export async function refreshItem(itemId) {
  return withBusy(itemId, async () => {
    const data = await api(`/items/${encodeURIComponent(itemId)}/refresh`, { method: 'POST' });
    upsertItem(data.item);
    await syncNow();
    return data.result;
  });
}

export async function unlinkItem(itemId) {
  return withBusy(itemId, async () => {
    await api(`/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    bank.items = bank.items.filter((x) => x.id !== itemId);
  });
}

/* ---------- Widget da Pluggy ---------- */

let widgetPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => (window.PluggyConnect ? resolve(window.PluggyConnect) : reject(new Error('widget vazio')));
    s.onerror = () => { s.remove(); reject(new Error(`falha ao carregar ${src}`)); };
    document.head.appendChild(s);
  });
}

function loadWidget() {
  if (window.PluggyConnect) return Promise.resolve(window.PluggyConnect);
  widgetPromise ??= WIDGET_URLS.reduce(
    (p, url) => p.catch(() => loadScript(url)),
    Promise.reject(new Error('início')),
  ).catch((err) => {
    widgetPromise = null;
    throw new Error(`Não foi possível abrir o widget da Pluggy (${err.message}).`);
  });
  return widgetPromise;
}

/**
 * Abre o widget da Pluggy. Resolve com o id do item quando a conexão dá certo,
 * ou null se a pessoa fechar sem conectar. `itemId` = reconectar uma conexão existente.
 */
export async function openPluggyConnect({ itemId } = {}) {
  const [{ accessToken }, PluggyConnect] = await Promise.all([
    api('/connect-token', { method: 'POST', body: itemId ? { itemId } : {} }),
    loadWidget(),
  ]);
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (!done) { done = true; fn(v); } };
    const widget = new PluggyConnect({
      connectToken: accessToken,
      updateItem: itemId || undefined,
      includeSandbox: false,
      onSuccess: ({ item }) => finish(resolve, item?.id ?? null),
      onError: (err) => finish(reject, new Error(err?.message || 'A conexão com o banco não deu certo.')),
      onClose: () => finish(resolve, null),
    });
    widget.init();
  });
}

/* ---------- Transações a revisar ---------- */

export const reviewList = () => store.state.transactions
  .filter((t) => t.source === 'bank' && t.review)
  .sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description));
