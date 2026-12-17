// Autenticação via Cloudflare Access.
//
// Quando o site está protegido pelo Access, toda requisição que chega ao Worker traz o cabeçalho
// `Cf-Access-Jwt-Assertion`: um token (JWT) assinado pela Cloudflare com o e-mail de quem entrou.
// Aqui conferimos a assinatura com as chaves públicas da sua equipe, o "audience" (AUD) da aplicação
// e a validade. Só então o e-mail é usado para separar os dados de cada usuário.

const enc = new TextEncoder();
let jwksCache = { url: '', keys: [], at: 0 };

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const decodePart = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

/** Chaves públicas da equipe (cache de 1 hora). */
async function getKeys(teamDomain, force = false) {
  const url = `${teamDomain}/cdn-cgi/access/certs`;
  if (!force && jwksCache.url === url && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao buscar as chaves do Access (${res.status})`);
  const { keys = [] } = await res.json();
  jwksCache = { url, keys, at: Date.now() };
  return keys;
}

async function verifyAccessJwt(token, env) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  const header = decodePart(h);
  const payload = decodePart(p);
  if (header.alg !== 'RS256') return null;

  const teamDomain = env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, '');
  let keys = await getKeys(teamDomain);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { keys = await getKeys(teamDomain, true); jwk = keys.find((k) => k.kid === header.kid); } // chaves trocadas
  if (!jwk) return null;

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(sig), enc.encode(`${h}.${p}`));
  if (!ok) return null;

  const now = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.iss !== teamDomain) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now) return null;
  if (typeof payload.email !== 'string' || !payload.email.includes('@')) return null;
  return payload.email.toLowerCase();
}

/**
 * Descobre quem está fazendo a requisição. Retorna o e-mail ou null.
 * Em desenvolvimento local (`wrangler dev` em localhost) aceita DEV_USER_EMAIL do arquivo .dev.vars.
 */
export async function authenticate(request, env) {
  const url = new URL(request.url);
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (env.DEV_USER_EMAIL && isLocal) return String(env.DEV_USER_EMAIL).toLowerCase();

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null; // Access ainda não configurado: ninguém entra
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return null;
  try {
    return await verifyAccessJwt(token, env);
  } catch (err) {
    console.error('Erro ao validar o login do Access', err);
    return null;
  }
}
