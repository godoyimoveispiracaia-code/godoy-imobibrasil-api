import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';

const host = 'godoy-imobibrasil-api.onrender.com';
const cookieName = '__Host-godoy-operator';
const flags = '; Path=/; Secure; HttpOnly; SameSite=Strict';
const ttl = 20 * 60 * 1000;
const operations = new Set(['read','create','update','upload','order','status','cover']);
const codeFor = token => createHash('sha256').update(token).digest('hex');
const validReference = ref => typeof ref === 'string' && /^[\w .-]{1,50}$/.test(ref) && ref === ref.trim();

export const logoutCookie = cookieName + '=; Max-Age=0' + flags;

export function createPairing(nowMillis = Date.now()) {
  if (!Number.isSafeInteger(nowMillis) || nowMillis < 0) throw new Error('invalid_clock');
  const expires = nowMillis + ttl;
  // Render receives only the hash. Changing even the expiry changes the approved hash.
  const token = randomBytes(32).toString('hex') + '.' + expires;
  return {
    cookie: cookieName + '=' + token + '; Max-Age=1200' + flags,
    code: codeFor(token),
    expiresAt: new Date(expires).toISOString()
  };
}

export function sameOrigin(req) {
  const h = req?.headers;
  if (h?.host !== host || h['sec-fetch-site'] !== 'same-origin') return false;
  if (h['x-forwarded-proto'] !== undefined && h['x-forwarded-proto'] !== 'https') return false;
  if (h['sec-fetch-mode'] !== undefined && !['same-origin','cors'].includes(h['sec-fetch-mode'])) return false;
  if (h.origin !== 'https://' + host && !(req.method === 'GET' && h.origin === undefined)) return false;
  if (req.method === 'GET') return req.url === '/v2/properties/capabilities';
  return req.method === 'POST' && typeof h['content-type'] === 'string' &&
    /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type']);
}

function deadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
  const ms = Date.parse(value);
  const iso = value.includes('.') ? value : value.slice(0, -1) + '.000Z';
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso) return NaN;
  return ms;
}

export function pairing(req, env, nowMillis = Date.now()) {
  if (env?.GODOY_SESSIONS_ENABLED !== 'true' || !Number.isSafeInteger(nowMillis) ||
      nowMillis < 0 || !sameOrigin(req)) return null;
  const {GODOY_SESSION_CODE: code, GODOY_SESSION_REFERENCE: reference,
    GODOY_SESSION_OPERATION: operation, GODOY_SESSION_UNTIL: until} = env;
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code) ||
      !validReference(reference) || !operations.has(operation)) return null;
  const cookies = req.headers.cookie;
  if (typeof cookies !== 'string') return null;
  const matches = cookies.split(';').map(c => c.trim()).filter(c => c.startsWith(cookieName + '='));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(cookieName.length + 1);
  if (!/^[a-f0-9]{64}\.[1-9]\d{0,15}$/.test(token) ||
      !timingSafeEqual(Buffer.from(codeFor(token)), Buffer.from(code))) return null;
  const end = Number(token.split('.')[1]);
  const expires = Math.min(end, deadline(until));
  if (!(end <= nowMillis + ttl && expires > nowMillis)) return null;
  return {reference, operation, code, expires};
}

// The caller additionally binds apply and receipt to the exact stored plan and session.
export function permitted(session, action, body = {}) {
  if (!validReference(session?.reference) || !operations.has(session.operation) ||
      !body || typeof body !== 'object' || Array.isArray(body)) return false;
  const {operation, reference} = session;
  switch (action) {
    case 'capabilities': return true;
    case 'types': return operation === 'read' || operation === 'create';
    case 'photos':
      return ['read','cover','order','upload'].includes(operation) && body.reference === reference;
    case 'read': case 'search': case 'inspect': return body.reference === reference;
    case 'preview':
      if (operation === 'read' || body.operation !== operation) return false;
      if (operation === 'create') return !Object.hasOwn(body,'reference') && body.fields?.referenciaImovel === reference;
      return body.reference === reference && !Object.hasOwn(body.fields ?? {}, 'referenciaImovel');
    case 'apply': case 'receipt': return operation !== 'read';
    default: return false;
  }
}
