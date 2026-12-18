// Sincronização com a nuvem (Cloudflare Workers + D1).
//
// O app continua salvando tudo no navegador (funciona offline). Quando o site está publicado com login,
// este módulo envia as mudanças para o servidor e busca o que mudou em outros aparelhos
// (e, no futuro, as transações que chegarem dos bancos).
//
// Como sabe o que mudou: guarda uma "impressão digital" (hash) de cada transação e do estado na última
// sincronização. Diferença entre o que está no app e essas impressões = o que precisa ser enviado.
// Sem servidor (ex.: rodando com `npx http-server`), fica em modo local e não faz nada.

import { store } from './store.js';

const META_KEY = 'finance:sync';
const PUSH_DELAY = 1200;
const PULL_EVERY = 60_000;
const CHUNK = 400; // transações por requisição

/** Estado da sincronização, mostrado no menu. */
export const sync = {
  status: 'local', // local | syncing | synced | offline | auth | error
  email: null,
  lastSync: null,
  listeners: new Set(),
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
};

function setStatus(status, extra = {}) {
  Object.assign(sync, { status }, extra);
  sync.listeners.forEach((fn) => fn(sync));
}

/* ---------- Impressões digitais ---------- */

function hash(str) {
  // FNV-1a 32 bits: rápido e suficiente para detectar mudança (não é segurança).
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Tudo menos as transações. */
const stateOf = (s) => {
  const { transactions, ...rest } = s;
  return rest;
};

let meta = loadMeta();

function loadMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) ?? 'null');
    if (m && typeof m === 'object' && m.tx && typeof m.tx === 'object') return m;
  } catch { /* ignora */ }
  return { email: null, rev: null, state: null, tx: {} };
}

function saveMeta() {
  try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (err) { console.error('Falha ao salvar a sincronização', err); }
}

/** Marca o que está no app agora como "igual ao servidor". */
function snapshotAll() {
  meta.state = hash(JSON.stringify(stateOf(store.state)));
  meta.tx = Object.fromEntries(store.state.transactions.map((t) => [t.id, hash(JSON.stringify(t))]));
}

function diff() {
  const stateHash = hash(JSON.stringify(stateOf(store.state)));
  const upserts = [];
  const seen = new Set();
  for (const t of store.state.transactions) {
    seen.add(t.id);
    if (meta.tx[t.id] !== hash(JSON.stringify(t))) upserts.push(t);
  }
  const deletes = Object.keys(meta.tx).filter((id) => !seen.has(id));
  return { stateChanged: stateHash !== meta.state, stateHash, upserts, deletes };
}

/* ---------- Rede ---------- */

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    redirect: 'manual', // sessão do Access expirada vira redirecionamento para o login
    ...options,
  });
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    const e = new Error('auth');
    e.auth = true;
    throw e;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ---------- Enviar e buscar ---------- */

let busy = false;
let again = false;

async function push() {
  const d = diff();
  if (!d.stateChanged && !d.upserts.length && !d.deletes.length) return false;
  let first = true;
  for (let i = 0; first || i < d.upserts.length; i += CHUNK) {
    const part = d.upserts.slice(i, i + CHUNK);
    const body = { upserts: part };
    if (first) { if (d.stateChanged) body.state = stateOf(store.state); body.deletes = d.deletes; }
    const before = meta.rev;
    const { rev } = await api('/api/sync', { method: 'POST', body: JSON.stringify(body) });
    for (const t of part) meta.tx[t.id] = hash(JSON.stringify(t));
    if (first) {
      if (d.stateChanged) meta.state = d.stateHash;
      for (const id of d.deletes) delete meta.tx[id];
    }
    // Se ninguém mais gravou no meio tempo, já estamos na revisão nova; senão, o próximo pull busca a diferença.
    if (before !== null && rev === before + 1) meta.rev = rev;
    saveMeta();
    first = false;
  }
  return true;
}

async function pull() {
  const res = await api(`/api/sync?since=${meta.rev ?? 0}`);
  const pendingState = hash(JSON.stringify(stateOf(store.state))) !== meta.state;
  const current = new Map(store.state.transactions.map((t) => [t.id, t]));

  // Mudança local ainda não enviada tem prioridade (ela vai ser enviada logo em seguida).
  const state = res.state && !pendingState ? res.state : null;
  const transactions = res.transactions.filter((r) => {
    const local = current.get(r.id);
    const pending = local ? meta.tx[r.id] !== hash(JSON.stringify(local)) : false;
    return !pending;
  });

  if (state || transactions.length) {
    applying = true;
    try { store.applyRemote({ state, transactions }); } finally { applying = false; }
    // O que veio do servidor passa a ser a referência.
    if (state) meta.state = hash(JSON.stringify(stateOf(store.state)));
    const byId = new Map(store.state.transactions.map((t) => [t.id, t]));
    for (const r of transactions) {
      if (r.deleted) delete meta.tx[r.id];
      else if (byId.has(r.id)) meta.tx[r.id] = hash(JSON.stringify(byId.get(r.id)));
    }
  }
  meta.rev = res.rev;
  saveMeta();
}

/**
 * Primeira sincronização neste navegador: se a nuvem já tem dados, eles substituem os locais;
 * se a nuvem está vazia, os dados deste navegador são enviados.
 */
async function firstSync() {
  const res = await api('/api/sync?since=0');
  const hasCloud = Boolean(res.state) || res.transactions.some((t) => !t.deleted);
  if (hasCloud) {
    applying = true;
    try {
      store.replaceAll({ ...(res.state ?? {}), version: res.state?.version, transactions: res.transactions.filter((t) => !t.deleted) });
    } finally { applying = false; }
    snapshotAll();
    meta.rev = res.rev;
    saveMeta();
  } else {
    meta.rev = res.rev;
    meta.state = null;
    meta.tx = {};
    saveMeta();
    await push();
  }
}

async function run(kind = 'both') {
  if (sync.status === 'local' || sync.status === 'auth') return;
  if (busy) { again = true; return; }
  busy = true;
  setStatus('syncing');
  try {
    if (meta.rev === null) await firstSync();
    else {
      if (kind !== 'push') await pull();
      await push();
    }
    setStatus('synced', { lastSync: new Date() });
  } catch (err) {
    if (err.auth) setStatus('auth');
    else { console.warn('Sincronização falhou', err); setStatus(navigator.onLine ? 'error' : 'offline'); }
  } finally {
    busy = false;
    if (again) { again = false; schedule(0); }
  }
}

let timer = null;
let applying = false;

function schedule(delay = PUSH_DELAY, kind = 'push') {
  clearTimeout(timer);
  timer = setTimeout(() => run(kind), delay);
}

/** Liga a sincronização se o site estiver rodando com o servidor (Cloudflare). */
export async function startSync() {
  let me;
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin', redirect: 'manual' });
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) { setStatus('auth'); return; }
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return; // sem servidor: modo local
    me = await res.json();
  } catch {
    return; // sem servidor: modo local
  }

  // Outro usuário neste navegador: os dados locais são do anterior, então começa do zero com os da nuvem.
  if (meta.email && meta.email !== me.email) {
    meta = { email: me.email, rev: null, state: null, tx: {} };
    applying = true;
    try { store.reset(); } finally { applying = false; }
  }
  meta.email = me.email;
  saveMeta();
  setStatus('syncing', { email: me.email });

  store.subscribe(() => { if (!applying) schedule(); });
  window.addEventListener('focus', () => schedule(0, 'both'));
  window.addEventListener('online', () => schedule(0, 'both'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(0, 'both'); });
  setInterval(() => { if (document.visibilityState === 'visible') run('both'); }, PULL_EVERY);

  await run('both');
}

/** Força uma sincronização agora (botão no menu). */
export const syncNow = () => run('both');
