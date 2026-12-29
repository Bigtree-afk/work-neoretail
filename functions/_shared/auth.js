/**
 * 🔐 서버측 로그인 확인 (세션 쿠키) — 공용 헬퍼
 *
 *   로그인:  브라우저가 받은 Google ID 토큰(JWT)을 POST /api/auth 로 보냄
 *            → 서버가 Google 공개키로 서명·aud·만료·화이트리스트를 확인
 *            → HMAC 서명한 세션 쿠키(ns_session, HttpOnly) 발급 (30일)
 *   이후:    모든 /api/* 요청에 쿠키가 자동으로 붙음 → _middleware.js 가 확인
 *
 * 서명 키: env.AUTH_SECRET (있으면) → 없으면 env.SYNC_SECRET 에서 파생.
 * 화이트리스트: KV "whitelist" (기존 /api/whitelist 와 같은 데이터) + ADMIN_EMAILS.
 */

export const ADMIN_EMAILS = ['zoolex@gmail.com'];   // app-03.js / m-core.js 와 동일
export const SESSION_COOKIE = 'ns_session';
export const SESSION_TTL_SEC = 30 * 24 * 3600;      // 30일
export const RECHECK_SEC = 10 * 60;                 // 10분마다 화이트리스트 재확인 (퇴사자를 명단에서 빼면 10분 안에 막힘)

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64urlEncode(bytes) {
  if (typeof bytes === 'string') bytes = enc.encode(bytes);
  let bin = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  str = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ── 세션 서명 키 ── */
let _keyCache = null; // { raw, key }
async function hmacKey(env) {
  const raw = env.AUTH_SECRET ? String(env.AUTH_SECRET)
            : env.SYNC_SECRET ? 'ns-session-v1:' + String(env.SYNC_SECRET)
            : '';
  if (!raw) return null;
  if (_keyCache && _keyCache.raw === raw) return _keyCache.key;
  const key = await crypto.subtle.importKey('raw', enc.encode(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  _keyCache = { raw, key };
  return key;
}
export async function authConfigured(env) { return !!(await hmacKey(env)); }

/* ── 세션 토큰: base64url(JSON).base64url(HMAC) ── */
export async function signSession(env, { email, iat, chk }) {
  const key = await hmacKey(env);
  if (!key) throw new Error('auth_not_configured');
  const now = Math.floor(Date.now() / 1000);
  const body = b64urlEncode(JSON.stringify({ v: 1, e: email, iat: iat || now, chk: chk || now }));
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return body + '.' + b64urlEncode(sig);
}
export async function verifySession(env, token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const key = await hmacKey(env);
  if (!key) return null;
  const body = token.slice(0, dot);
  let sig;
  try { sig = b64urlDecode(token.slice(dot + 1)); } catch { return null; }
  const ok = await crypto.subtle.verify('HMAC', key, sig, enc.encode(body));
  if (!ok) return null;
  let p;
  try { p = JSON.parse(dec.decode(b64urlDecode(body))); } catch { return null; }
  if (!p || p.v !== 1 || !p.e || !p.iat) return null;
  const now = Math.floor(Date.now() / 1000);
  if (now - p.iat > SESSION_TTL_SEC) return null;
  return { email: String(p.e).toLowerCase(), iat: p.iat, chk: p.chk || p.iat };
}

export function getCookie(request, name) {
  const h = request.headers.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
export function sessionCookie(token, maxAge = SESSION_TTL_SEC) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/* ── 화이트리스트 (KV 원문이 같으면 isolate 안에서 재사용) ── */
let _wlMemo = null; // { raw, emails:Set, clientId }
export async function loadWhitelist(env) {
  const raw = env.STORES_KV ? await env.STORES_KV.get('whitelist') : null;
  if (_wlMemo && _wlMemo.raw === raw) return _wlMemo;
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
  const emails = new Set();
  for (const e of (Array.isArray(data.emails) ? data.emails : [])) emails.add(String(e || '').trim().toLowerCase());
  for (const u of (Array.isArray(data.users) ? data.users : [])) if (u && u.email) emails.add(String(u.email).trim().toLowerCase());
  emails.delete('');
  _wlMemo = { raw, data, emails, clientId: String(data.googleClientId || '').trim() };
  return _wlMemo;
}
export function isAllowed(wl, email) {
  const e = String(email || '').toLowerCase();
  return ADMIN_EMAILS.includes(e) || wl.emails.has(e);
}

/* ── Google ID 토큰(JWT, RS256) 검증 ── */
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let _jwks = null; // { exp, keys: Map(kid → CryptoKey) }
async function googleKey(kid, force) {
  const now = Date.now();
  if (!force && _jwks && _jwks.exp > now && _jwks.keys.has(kid)) return _jwks.keys.get(kid);
  const res = await fetch(GOOGLE_CERTS, { cf: { cacheTtl: 3600 } });
  if (!res.ok) throw new Error('google_certs_' + res.status);
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  const ttl = Math.min(m ? Number(m[1]) : 3600, 6 * 3600) * 1000;
  const j = await res.json();
  const keys = new Map();
  for (const k of (j.keys || [])) {
    if (k.kty !== 'RSA' || !k.kid) continue;
    keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  _jwks = { exp: now + ttl, keys };
  return keys.get(kid) || null;
}

/** 성공 시 { email, name, picture } — 실패 시 Error(code) */
export async function verifyGoogleIdToken(idToken, clientId) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('bad_token');
  let header, payload;
  try {
    header = JSON.parse(dec.decode(b64urlDecode(parts[0])));
    payload = JSON.parse(dec.decode(b64urlDecode(parts[1])));
  } catch { throw new Error('bad_token'); }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('bad_token');
  let key = await googleKey(header.kid, false);
  if (!key) key = await googleKey(header.kid, true); // 키 교체 직후
  if (!key) throw new Error('unknown_key');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(parts[2]), enc.encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad_signature');
  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com') throw new Error('bad_issuer');
  if (!clientId || payload.aud !== clientId) throw new Error('bad_audience');
  if (!payload.exp || payload.exp < now - 60) throw new Error('expired');
  if (!payload.email || payload.email_verified === false || payload.email_verified === 'false') throw new Error('email_not_verified');
  return { email: String(payload.email).toLowerCase(), name: payload.name || payload.given_name || '', picture: payload.picture || '' };
}

export function authJson(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
  });
}

/* ── 관리자 전용 API ──
 *   화면에서 메뉴를 숨기는 것만으로는 부족하다: 주소를 아는 직원은 API 를 바로 부를 수 있다.
 *   data 는 _middleware.js 가 채운다. SYNC_SECRET 을 가진 관리자 도구도 통과.
 *   쓰는 법:  const no = requireAdmin(context); if (no) return no;                                  */
export function isAdminRequest(data) {
  return !!data && (data.nsService === 'sync' || ADMIN_EMAILS.includes(String(data.nsUser?.email || '').toLowerCase()));
}
export function requireAdmin({ data }) {
  return isAdminRequest(data) ? null : authJson({ error: 'admin_only', message: '관리자만 쓸 수 있습니다' }, 403);
}
