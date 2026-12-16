/**
 * 🔐 서버 로그인 (세션 쿠키 발급/확인/삭제)
 *
 *   POST   /api/auth   body: { credential: <Google ID 토큰> }
 *          → Google 서명·aud(=whitelist.googleClientId)·만료 확인 + 화이트리스트 확인
 *          → 200 { ok, email } + Set-Cookie ns_session (HttpOnly, 30일)
 *          → 403 { error:'not_allowed' } / 400·401 { error:<사유> }
 *   GET    /api/auth   → { loggedIn, email }
 *   DELETE /api/auth   → 쿠키 삭제 (로그아웃)
 */
import {
  verifyGoogleIdToken, loadWhitelist, isAllowed, signSession, sessionCookie,
  clearSessionCookie, authConfigured, authJson,
} from '../_shared/auth.js';

export async function onRequestPost({ request, env }) {
  if (!env.STORES_KV) return authJson({ error: 'KV not bound' }, 500);
  if (!(await authConfigured(env))) return authJson({ error: 'auth_not_configured' }, 503);
  let body = {};
  try { body = await request.json(); } catch { return authJson({ error: 'invalid_json' }, 400); }
  const wl = await loadWhitelist(env);
  if (!wl.clientId) return authJson({ error: 'google_client_id_missing', message: '관리자 페이지에서 Google Client ID 를 먼저 등록하세요' }, 503);
  let info;
  try { info = await verifyGoogleIdToken(body.credential, wl.clientId); }
  catch (e) { return authJson({ error: 'invalid_credential', reason: String(e && e.message || e) }, 401); }
  if (!isAllowed(wl, info.email)) return authJson({ error: 'not_allowed', email: info.email }, 403);
  const token = await signSession(env, { email: info.email });
  return authJson({ ok: true, email: info.email, name: info.name }, 200, { 'set-cookie': sessionCookie(token) });
}

export async function onRequestGet({ data }) {
  const u = data && data.nsUser;
  return authJson({ loggedIn: !!u, email: u ? u.email : null });
}

export async function onRequestDelete() {
  return authJson({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
}
