// 보안 테스트 — 네트워크·실데이터 안 씀 (이름은 모두 지어낸 것).   node scripts/security/test.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { onRequest as gate } from '../../functions/api/_middleware.js';
import * as cfg from '../../functions/api/line-config.js';
import * as alertTest from '../../functions/api/line-alert-test.js';
import * as vandocs from '../../functions/api/vandocs.js';
import { ADMIN_EMAILS, RECHECK_SEC, SESSION_COOKIE, signSession } from '../../functions/_shared/auth.js';

globalThis.fetch = async () => { throw new Error('시험 중에는 네트워크를 쓰지 않는다'); };
const root = new URL('../../', import.meta.url);
const STAFF = 'a@example.com', BOSS = ADMIN_EMAILS[0];
const mk = (kv = {}) => {
  const m = new Map(Object.entries({ whitelist: JSON.stringify({ emails: [STAFF] }), ...kv }));
  return { m, AUTH_SECRET: 'test', SYNC_SECRET: 'sync-test', STORES_KV: {
    async get(k, t) { const v = m.get(k); if (v == null) return null; if (typeof v !== 'string') return v; return (t === 'json' || t?.type === 'json') ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, async list() { return { keys: [] }; } } };
};
/** 미들웨어를 지나 실제 핸들러까지 부른다 */
const call = async (env, mod, path, { who, method = 'GET', body, chk, bearer } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (who) headers.cookie = `${SESSION_COOKIE}=${await signSession(env, { email: who, chk })}`;
  if (bearer) headers.authorization = 'Bearer ' + bearer;
  const request = new Request('https://t.invalid' + path, { method, headers, body: body && JSON.stringify(body) });
  const ctx = { request, env, data: {}, waitUntil() {}, params: {} };
  const h = mod.onRequest || mod['onRequest' + method[0] + method.slice(1).toLowerCase()];
  ctx.next = () => h(ctx);
  return gate(ctx);
};
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await ok('대표 노트 API 는 관리자만', async () => {
  for (const f of readdirSync(new URL('functions/api/', root)).filter((x) => /^one(-|\.)/.test(x))) {
    const mod = await import(new URL('functions/api/' + f, root));
    for (const method of ['GET', 'POST']) {
      if (!mod.onRequest && !mod['onRequest' + method[0] + method.slice(1).toLowerCase()]) continue;
      const o = { method, body: method === 'POST' ? {} : undefined }, p = '/api/' + f.replace('.js', '');
      assert.equal((await call(mk(), mod, p, { ...o, who: STAFF })).status, 403, f + method);
      assert.equal((await call(mk(), mod, p, o)).status, 401, f + method);
      assert.ok(![401, 403].includes((await call(mk(), mod, p, { ...o, who: BOSS })).status), f + method);
    }
  }
});
await ok('LINE 설정: PIN 이 없어도 직원은 열쇠·중계 주소를 보거나 바꿀 수 없다', async () => {
  const P = '/api/line-config', env = mk({ line_config: '{"claudeApiKey":"old"}' });
  assert.equal((await call(env, cfg, P, { who: STAFF })).status, 401);
  for (const body of [{ claudeRelayUrl: 'https://x.invalid' }, { categoryRooms: {}, claudeApiKey: 'new' }, {}, []])
    assert.equal((await call(env, cfg, P, { who: STAFF, method: 'POST', body })).status, 401);
  assert.equal((await call(env, cfg, P, { who: STAFF, method: 'PUT', body: { newAdminPin: '1' } })).status, 401);
  assert.equal(env.m.get('line_config'), '{"claudeApiKey":"old"}'); assert.equal(env.m.has('admin_pin'), false);
  assert.equal((await call(env, alertTest, '/api/line-alert-test', { who: STAFF, method: 'POST' })).status, 401);
  assert.equal((await call(env, cfg, P, { who: BOSS })).status, 200);
  assert.equal((await call(env, cfg, P, { bearer: 'sync-test' })).status, 200);
  assert.equal((await call(env, cfg, P, { who: BOSS, method: 'POST', body: { claudeApiKey: 'new' } })).status, 200);
});
await ok('LINE 설정: 직원은 기본 채팅방만, PIN 을 정했으면 PIN 도 맞아야', async () => {
  const body = { categoryRooms: { as: 'room1' } }, o = { who: STAFF, method: 'POST', body };
  assert.equal((await call(mk(), cfg, '/api/line-config', o)).status, 200);
  const env = mk({ admin_pin: '1234' });
  const r = await call(env, cfg, '/api/line-config', o);
  assert.equal(r.status, 401); assert.equal((await r.json()).error, 'unauthorized');   // 화면이 이 모양을 보고 안내한다
  assert.equal((await call(env, cfg, '/api/line-config?admin=1234', o)).status, 200);
});
await ok('명단에서 뺀 직원은 10분 안에 막힌다. 명단을 못 읽을 때는 내보내지 않는다', async () => {
  assert.ok(RECHECK_SEC <= 600);
  const pass = { onRequest: async () => new Response('ok') }, chk = Math.floor(Date.now() / 1000) - RECHECK_SEC - 5;
  assert.equal((await call(mk({ whitelist: '{"emails":["b@example.com"]}' }), pass, '/api/x', { who: STAFF, chk })).status, 401);
  const r = await call(mk(), pass, '/api/x', { who: STAFF, chk });
  assert.equal(r.status, 200); assert.ok(r.headers.get('set-cookie')); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const env = mk(); env.STORES_KV.get = async () => { throw new Error('kv down'); };
  assert.equal((await call(env, pass, '/api/x', { who: STAFF, chk })).status, 200);
});
await ok('밴 서류: 웹페이지 형식은 내려받기로만', async () => {
  const files = [['text/html', 'attachment', 'application/octet-stream'], ['application/pdf', 'inline', 'application/pdf']];
  for (const [type, disp, out] of files) {
    const env = mk({ 'vandoc:d1': JSON.stringify({ files: [{ name: 'f', type, data: 'eA==' }] }) });
    const r = await call(env, vandocs, '/api/vandocs?id=d1&fileIdx=0&download=1', { who: STAFF });
    assert.equal(r.status, 200); assert.ok(r.headers.get('content-disposition').startsWith(disp)); assert.equal(r.headers.get('content-type'), out);
  }
});
await ok('화면의 onclick 안에 매장 이름을 작은따옴표로 넣지 않는다', () => {
  for (const f of readdirSync(new URL('app/', root)).filter((x) => x.endsWith('.js')))
    assert.doesNotMatch(readFileSync(new URL('app/' + f, root), 'utf8'), /on\w+="[^"\n]*'\$\{esc\([^}]*(storeName|\.store\b)/, f);
});
await ok('사이트로 나가는 파일에 문서·스크립트·설정이 없다', () => {
  execSync('bash scripts/build-site.sh', { cwd: root });
  for (const x of ['CLAUDE.md', 'TODO.md', 'wrangler.toml', 'docs', 'scripts', 'sync', 'proxy', 'preview', 'cron-worker', 'functions', '.claude', '.wrangler', '.github'])
    assert.equal(existsSync(new URL('_site/' + x, root)), false, x);
  // 전에 나갔던 주소는 첫 화면으로 돌린다 (배포에서 빼도 Cloudflare 가 일주일쯤 더 보여 줌)
  const redirects = readFileSync(new URL('_redirects', root), 'utf8');
  for (const x of ['/CLAUDE.md', '/wrangler.toml', '/docs/*', '/scripts/*', '/sync/*', '/proxy/*', '/preview/*']) assert.ok(redirects.includes(`\n${x} / 302\n`), x);
  // 화면이 부르는 파일은 모두 들어 있다
  for (const page of execSync('find _site -name "*.html"', { cwd: root }).toString().trim().split('\n')) {
    const html = readFileSync(new URL(page, root), 'utf8');
    for (const [, u] of html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)="([^"#?$]+)[^"]*"/g)) {
      if (/^(https?:|data:|\/\/|\/api\/)/.test(u) || /[<{+']/.test(u)) continue;
      const at = u.startsWith('/') ? new URL('_site' + u, root) : new URL(u, new URL(page, root));
      assert.ok(existsSync(at), `${page} → ${u}`);
    }
  }
  assert.match(readFileSync(new URL('wrangler.toml', root), 'utf8'), /pages_build_output_dir = "_site"/);
});
console.log(`\n${n}개 통과`);
