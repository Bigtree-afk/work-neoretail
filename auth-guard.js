/**
 * 🔐 auth-guard.js — 서버 로그인(세션 쿠키) 클라이언트 쪽 (2026-12-16)
 *
 * 모든 페이지에서 다른 스크립트보다 먼저 로드한다.
 *   - window.nsServerLogin(credential): Google ID 토큰을 POST /api/auth 로 보내 세션 쿠키를 받음.
 *       → { ok:true, email } 또는 { ok:false, error, message }
 *   - window.nsServerLogout(): 세션 쿠키 삭제.
 *   - fetch 감시: 같은 사이트 /api/* 가 401 + x-ns-auth:required 를 돌려주면
 *       (= 서버 세션이 없거나 만료) 로컬 로그인 상태(ns_auth)를 지우고 새로고침
 *       → 각 화면의 기존 로그인 게이트가 Google 로그인 버튼을 띄움.
 *     로컬에 로그인 상태가 없을 때는 아무것도 안 함(로그인 화면에서 무한 새로고침 방지).
 */
(function (global) {
  'use strict';
  if (global.__nsAuthGuard) return;
  global.__nsAuthGuard = true;

  var LOGIN_MSG = {
    not_allowed: '등록되지 않은 계정입니다. 관리자에게 접근 권한을 요청하세요.',
    invalid_credential: '구글 로그인 확인에 실패했습니다. 다시 시도해 주세요.',
    google_client_id_missing: 'Google Client ID 가 서버에 등록되지 않았습니다. 관리자에게 문의하세요.',
    auth_not_configured: '서버 로그인 설정이 없습니다. 관리자에게 문의하세요.',
    network: '네트워크 오류로 로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  };

  var _fetch = global.fetch ? global.fetch.bind(global) : null;

  function isSameOriginApi(input) {
    try {
      var u = typeof input === 'string' ? input : (input && input.url) || '';
      var url = new URL(u, global.location.href);
      return url.origin === global.location.origin && url.pathname.indexOf('/api/') === 0
        && url.pathname.indexOf('/api/auth') !== 0;
    } catch (_) { return false; }
  }

  function hasLocalLogin() {
    try { var a = JSON.parse(global.localStorage.getItem('ns_auth') || 'null'); return !!(a && a.loggedIn); }
    catch (_) { return false; }
  }

  var _kicking = false;
  function sessionExpired() {
    if (_kicking || !hasLocalLogin()) return;
    _kicking = true;
    try { global.localStorage.removeItem('ns_auth'); } catch (_) {}
    try { global.sessionStorage.setItem('ns_auth_kicked', String(Date.now())); } catch (_) {}
    setTimeout(function () { try { global.location.reload(); } catch (_) {} }, 50);
  }

  if (_fetch) {
    global.fetch = function (input, init) {
      var p = _fetch(input, init);
      if (!isSameOriginApi(input)) return p;
      return p.then(function (res) {
        if (res && res.status === 401 && res.headers && res.headers.get('x-ns-auth') === 'required') sessionExpired();
        return res;
      });
    };
  }

  global.nsServerLogin = function (credential) {
    var f = _fetch || global.fetch;
    return f('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: credential }),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (res.ok && j && j.ok) return { ok: true, email: j.email };
        var code = (j && j.error) || ('http_' + res.status);
        return { ok: false, error: code, message: LOGIN_MSG[code] || ('로그인 실패 (' + code + ')') };
      });
    }).catch(function () { return { ok: false, error: 'network', message: LOGIN_MSG.network }; });
  };

  global.nsServerLogout = function () {
    var f = _fetch || global.fetch;
    try { return f('/api/auth', { method: 'DELETE', credentials: 'same-origin' }).catch(function () {}); }
    catch (_) { return Promise.resolve(); }
  };

  // 세션 만료로 튕겨나온 직후라면 한 번 안내
  global.nsAuthKickedNotice = function () {
    try {
      var t = Number(global.sessionStorage.getItem('ns_auth_kicked') || 0);
      if (t && Date.now() - t < 60000) { global.sessionStorage.removeItem('ns_auth_kicked'); return true; }
    } catch (_) {}
    return false;
  };

  // LINE 인앱 브라우저는 구글 로그인이 막힘 → 외부 브라우저로 여는 주소
  global.nsIsLineInApp = function () { return / Line\//i.test(global.navigator.userAgent || ''); };
  global.nsExternalBrowserUrl = function () {
    var u = new URL(global.location.href);
    u.searchParams.set('openExternalBrowser', '1');
    return u.toString();
  };
})(window);
