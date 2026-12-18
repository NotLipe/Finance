// Cliente mínimo da API da Pluggy (https://docs.pluggy.ai), só com o que o Finance usa.
//
// As credenciais (PLUGGY_CLIENT_ID / PLUGGY_CLIENT_SECRET) ficam só no servidor, como segredos do Worker.
// O app no navegador nunca vê essas chaves: ele recebe no máximo um "connect token" de uso restrito,
// que só serve para abrir o widget de conexão.

const DEFAULT_API = 'https://api.pluggy.ai';
const KEY_TTL_MS = 100 * 60 * 1000; // a chave da Pluggy vale 2 h; renovamos antes

let cachedKey = null; // { key, exp, clientId } — reaproveitada enquanto o Worker estiver "quente"

export class PluggyError extends Error {
  constructor(status, body) {
    super(body?.message || `Pluggy respondeu ${status}`);
    this.status = status;
    this.body = body;
  }
}

export const pluggyConfigured = (env) => Boolean(env.PLUGGY_CLIENT_ID && env.PLUGGY_CLIENT_SECRET);

// Ids que vão no caminho da URL: só letras, números e hífen (os da Pluggy são UUIDs).
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;
export const isPluggyId = (id) => typeof id === 'string' && SAFE_ID.test(id);

function baseUrl(env) {
  return String(env.PLUGGY_API_URL || DEFAULT_API).replace(/\/+$/, '');
}

async function call(env, method, path, { query, body, auth = true } = {}) {
  const url = new URL(`${baseUrl(env)}/${path}`);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (auth) headers['X-API-KEY'] = await apiKey(env);
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
  if (!res.ok) {
    // Chave vencida antes da hora: limpa o cache para a próxima tentativa pegar outra.
    if (res.status === 401 || res.status === 403) cachedKey = null;
    throw new PluggyError(res.status, data);
  }
  return data;
}

async function apiKey(env) {
  if (cachedKey && cachedKey.clientId === env.PLUGGY_CLIENT_ID && cachedKey.exp > Date.now()) return cachedKey.key;
  const data = await call(env, 'POST', 'auth', {
    auth: false,
    body: { clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET },
  });
  if (!data?.apiKey) throw new PluggyError(500, { message: 'A Pluggy não devolveu a chave de acesso' });
  cachedKey = { key: data.apiKey, exp: Date.now() + KEY_TTL_MS, clientId: env.PLUGGY_CLIENT_ID };
  return cachedKey.key;
}

export const pluggy = {
  /** Token de uso restrito para o widget Pluggy Connect (vai para o navegador). */
  connectToken(env, { itemId, clientUserId, webhookUrl } = {}) {
    return call(env, 'POST', 'connect_token', {
      body: { itemId: itemId || undefined, options: { clientUserId, webhookUrl, avoidDuplicates: true } },
    });
  },

  getItem: (env, id) => call(env, 'GET', `items/${id}`),

  /** Pede para a Pluggy buscar dados novos no banco agora (a resposta chega depois, via webhook). */
  refreshItem: (env, id) => call(env, 'PATCH', `items/${id}`, { body: {} }),

  async accounts(env, itemId) {
    const data = await call(env, 'GET', 'accounts', { query: { itemId } });
    return data?.results ?? [];
  },

  /** Todas as transações da conta a partir de `dateFrom` (paginação por cursor da API v2). */
  async transactions(env, accountId, dateFrom, { maxPages = 20 } = {}) {
    const all = [];
    let after = null;
    for (let page = 0; page < maxPages; page++) {
      const data = await call(env, 'GET', 'v2/transactions', { query: { accountId, dateFrom, after } });
      all.push(...(data?.results ?? []));
      if (!data?.next) break;
      after = new URL(data.next, baseUrl(env)).searchParams.get('after');
      if (!after) break;
    }
    return all;
  },
};

/* ---------- Webhook ---------- */

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Confere a assinatura `X-Pluggy-Signature: t=<segundos>,v1=<hex>` (HMAC-SHA256 de "<t>.<corpo>"
 * com o segredo do webhook mostrado no painel da Pluggy). Aceita até 5 min de diferença de relógio.
 */
export async function verifyWebhookSignature(secret, header, rawBody, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!/^\d+$/.test(parts.t ?? '') || !/^[0-9a-f]{64}$/i.test(parts.v1 ?? '')) return false;
  if (Math.abs(Math.floor(now / 1000) - t) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts.t}.${rawBody}`));
  return safeEqual(hex(mac), parts.v1.toLowerCase());
}

export { safeEqual };
