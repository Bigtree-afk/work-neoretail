/**
 * 🔐 /api/* 공통 로그인 확인 (2026-12-16)
 *
 * 그동안 로그인은 화면(브라우저)에서만 확인해서, 주소만 알면 누구나
 * /api/stores 등 모든 API 를 읽고 쓸 수 있었다. 이제 서버가 요청마다 확인한다.
 *
 * 통과 조건 (하나라도 맞으면 통과):
 *   1) 세션 쿠키 ns_session 이 유효 (POST /api/auth 로 Google 로그인 후 발급)
 *   2) Authorization: Bearer <SYNC_SECRET>        — 이카운트 동기화 스크립트·관리자 도구
 *   3) Authorization: Bearer <STORES_READ_TOKEN>  — GET /api/stores 만 (van.neoretail.net 서버용)
 *   4) 아래 OPEN_ROUTES — 각 핸들러가 자체 확인을 하거나 로그인 전에 필요한 것
 *
 * 실패 시 401 { error: 'login_required' } + 헤더 x-ns-auth: required
 *   → /auth-guard.js 가 이걸 보고 로컬 로그인 상태를 지우고 로그인 화면으로 보냄.
 */
import {
  SESSION_COOKIE, RECHECK_SEC, getCookie, verifySession, signSession, sessionCookie,
  clearSessionCookie, loadWhitelist, isAllowed, authConfigured, authJson,
} from '../_shared/auth.js';
import { retryNewStores } from '../_shared/ops-notify.js';
import { schedulePull } from '../_shared/ops-pull.js';

// 로그인 없이 핸들러까지 보내는 경로 (각자 확인함)
const OPEN_ROUTES = new Set([
  'auth',            // 로그인/로그아웃 자체
  'line-webhook',    // LINE 서버 → x-line-signature 서명 확인
  'line-parse-cron', // cron-worker / GitHub Actions → Bearer parseSecret 확인
  'install-ok',      // 매장 설치 확인 → 링크 번호(난수 160비트) 확인, 정해진 칸만 돌려줌
  'quote-view',      // 고객 견적서 링크 → 링크 번호(난수 160비트) 확인, 고객용 내용만 돌려줌
  'whitelist',       // GET: 로그인 전엔 googleClientId 만 돌려줌 / POST: Bearer SYNC_SECRET 확인
]);

function routeName(url) {
  // /api/stores, /api/file/abc → 'stores', 'file'
  const m = /^\/api\/([^/?#]+)/.exec(url.pathname);
  return m ? m[1].replace(/\.js$/, '') : '';
}

function bearer(request) {
  const h = request.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function denied(extra) {
  return authJson({ error: 'login_required', message: '로그인이 필요합니다' }, 401, {
    'x-ns-auth': 'required',
    ...(extra || {}),
  });
}

export async function onRequest(context) {
  const { request, env, data } = context;
  const url = new URL(request.url);
  const route = routeName(url);

  if (request.method === 'OPTIONS') return context.next();

  // 세션 쿠키 확인 (열린 경로에서도 로그인 여부를 핸들러에 알려줌)
  let session = null;
  const tok = getCookie(request, SESSION_COOKIE);
  if (tok) session = await verifySession(env, tok);

  let refreshCookie = '';
  if (session) {
    // 10분(RECHECK_SEC)마다 화이트리스트 재확인 → 삭제된 직원은 세션 만료
    const now = Math.floor(Date.now() / 1000);
    if (now - session.chk > RECHECK_SEC) {
      let wl = null;
      try { wl = await loadWhitelist(env); } catch { /* 명단을 잠깐 못 읽으면 내보내지 않고 다음 요청 때 다시 확인 */ }
      if (wl && !isAllowed(wl, session.email)) {
        if (!OPEN_ROUTES.has(route)) return denied({ 'set-cookie': clearSessionCookie() });
        session = null;
      } else if (wl) {
        refreshCookie = sessionCookie(await signSession(env, { email: session.email, iat: session.iat, chk: now }));
      }
    }
  }
  if (session) data.nsUser = { email: session.email };

  if (!OPEN_ROUTES.has(route) && !session) {
    const b = bearer(request);
    const isSync = !!(b && env.SYNC_SECRET && b === String(env.SYNC_SECRET));
    const isStoresRead = !!(b && env.STORES_READ_TOKEN && b === String(env.STORES_READ_TOKEN)
      && route === 'stores' && (request.method === 'GET' || request.method === 'HEAD'));
    if (isSync || isStoresRead) {
      data.nsService = isSync ? 'sync' : 'stores-read';
    } else if (!(await authConfigured(env))) {
      return authJson({ error: 'auth_not_configured', message: '서버 로그인 설정(AUTH_SECRET 또는 SYNC_SECRET)이 없습니다' }, 503);
    } else {
      return denied();
    }
  }

  if (session) { retryNewStores(context); schedulePull(context); } // 관제에 못 알린 새 매장 다시 보내기 · 관제의 새 매장 가져오기
  const res = await context.next();
  if (!refreshCookie && res.headers.has('x-content-type-options')) return res;
  const out = new Response(res.body, res);
  out.headers.set('x-content-type-options', 'nosniff'); // 올린 파일을 브라우저가 멋대로 웹페이지로 열지 않게
  if (refreshCookie) out.headers.append('set-cookie', refreshCookie);
  return out;
}
