// 밴 제안서 테스트 — 진짜 SQLite(node:sqlite). 네트워크·실데이터 안 씀 (이름과 숫자는 모두 지어낸 것).
//   node scripts/proposals/test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../../functions/api/proposals.js';
import { onRequestPost as viewPost } from '../../functions/api/proposal-view.js';
import { ADMIN_EMAILS } from '../../functions/_shared/auth.js';
import { onRequest as gate } from '../../functions/api/_middleware.js';
import { addDays, asDefaults, blank, clean, FORMATS, kstToday, missing, won } from '../../proposal/model.js';
import { sample } from '../../proposal/sample.js';

export function d1() {
  const db = new DatabaseSync(':memory:');
  const st = (sql) => { let a = []; const go = () => { const u = []; const q = sql.replace(/\?(\d+)/g, (_, n) => { u.push(a[n - 1]); return '?'; }); if (u.some((x) => x === undefined)) throw new Error('D1_TYPE_ERROR undefined'); return { results: db.prepare(q).all(...u) }; };
    return { bind(...x) { a = x; return this; }, go, async all() { return go(); }, async first() { return go().results[0] || null; }, async run() { return go(); } }; };
  return { raw: db, prepare: st, async batch(l) { db.exec('BEGIN'); try { const r = l.map((s) => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const ADMIN = ADMIN_EMAILS[0], A = 'a@example.com';
const env = { JOBS_DB: d1(), AUTH_SECRET: 'test', STORES_KV: { get: async (k) => (k === 'whitelist' ? JSON.stringify({ users: [{ email: A, name: '한바다' }] }) : null) } };
const req = (b, type = 'application/json') => new Request('https://t.invalid/api/x', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(b) });
const out = async (r) => ({ s: r.status, ...(await r.json()) });
const post = async (b, email = A, type) => out(await onRequestPost({ env, data: email ? { nsUser: { email } } : {}, request: req(b, type) }));
const get = async (q = '', email = A) => out(await onRequestGet({ env, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/proposals' + q) }));
const view = async (t) => out(await viewPost({ env, data: {}, request: req({ t }) }));
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await t('금액을 읽기 좋게', () => { assert.equal(won(40000000), '4,000만 원'); assert.equal(won('1500000000'), '15억 원'); assert.equal(won(12345678), '1,234만 5,678원'); assert.equal(won(''), ''); });
await t('모르는 칸과 이상한 값은 버린다', () => {
  const c = clean({ type: 'x', to: ' 예시\u0000마트 ', rate: '-1,1.5a', pay: 'zzz', vat: '<b>', until: '2026-02-30', secret: 1, supports: [{ name: '' }, { name: '가', x: 1 }], phone: '02-0<script>' });
  assert.deepEqual([c.type, c.to, c.rate, c.pay, c.vat, c.until, c.secret, c.supports, c.phone], ['one', '예시 마트', '115', 'talk', '', '', undefined, [{ name: '가', note: '' }], '02-0']);
  for (const f of FORMATS) { const s = sample(f.key); assert.deepEqual(clean(s), s); assert.deepEqual(missing(s), []); }
});
await t('새 제안서에는 숫자와 약속이 들어 있지 않다', () => { for (const f of FORMATS) { const b = clean(blank(f.key)); for (const k of ['rate', 'support', 'months', 'minTicket', 'under', 'vat', 'about']) assert.equal(b[k], ''); assert.deepEqual(b.supports, []); assert.ok(missing(b).length >= 4); } });

let a;
await t('저장, 다시 읽기, 겹쳐 고치면 막기', async () => {
  a = await post({ op: 'save', data: sample('one') }); assert.equal(a.s, 200);
  const same = await post({ op: 'save', id: a.id, version: 1, data: sample('one') }); assert.equal(same.version, 1);
  const b = await post({ op: 'save', id: a.id, version: 1, data: { ...sample('one'), rate: 13 } }); assert.equal(b.version, 2);
  assert.equal((await post({ op: 'save', id: a.id, version: 1, data: { ...sample('one'), rate: 15 } })).s, 409);
  assert.equal((await get('?id=' + a.id)).item.data.rate, '13');
  const l = await get(); assert.equal(l.items.length, 1); assert.equal(l.items[0].by, '한바다'); assert.equal(l.admin, false);
});
let link;
await t('링크는 그때의 내용 한 장만, 직원 정보 없이 연다', async () => {
  assert.equal((await post({ op: 'link', id: a.id, version: 1 })).s, 409);
  link = await post({ op: 'link', id: a.id, version: 2 }); assert.match(link.token, /^[a-z0-9]{28}$/);
  assert.equal((await post({ op: 'link', id: a.id, version: 2 })).token, link.token);
  const v = await view(link.token); assert.deepEqual(Object.keys(v), ['s', 'data']); assert.equal(v.data.rate, '13');
  assert.ok(!JSON.stringify(v).includes('example.com') && !JSON.stringify(v).includes(a.id));
  await post({ op: 'save', id: a.id, version: 2, data: { ...sample('one'), rate: 17 } });
  assert.equal((await view(link.token)).data.rate, '13');
  assert.equal((await get('?id=' + a.id)).item.link, '');
});
await t('없는 번호, 지난 링크, 닫은 링크는 열리지 않는다', async () => {
  for (const x of ['', 'a'.repeat(28), "' OR 1=1 --", null, link.token.slice(0, 27)]) assert.equal((await view(x)).s, 404);
  env.JOBS_DB.raw.prepare('UPDATE proposal_links SET expires = 1').run(); assert.equal((await view(link.token)).s, 410);
  const l2 = await post({ op: 'link', id: a.id, version: 3 }); assert.equal((await view(l2.token)).s, 200);
  assert.equal((await post({ op: 'unlink', id: a.id })).ok, true); assert.equal((await view(l2.token)).s, 404);
  const l3 = await post({ op: 'link', id: a.id, version: 3 }); assert.notEqual(l3.token, l2.token);
  await post({ op: 'hide', id: a.id }); assert.equal((await view(l3.token)).s, 404); assert.equal((await get()).items.length, 0);
});
await t('빠진 칸이나 지난 날짜로는 링크를 만들지 않는다', async () => {
  const b = await post({ op: 'save', data: { ...sample('one'), vat: '' } }); assert.match((await post({ op: 'link', id: b.id, version: 1 })).message, /VAT/);
  const c = await post({ op: 'save', data: { ...sample('one'), until: addDays(kstToday(), -1) } }); assert.equal((await post({ op: 'link', id: c.id, version: 1 })).error, 'expired');
  const d = await post({ op: 'save', data: { ...sample('one'), until: kstToday() } }); assert.equal((await post({ op: 'link', id: d.id, version: 1 })).s, 200);
});
await t('기본값은 관리자만, 받는 곳은 빼고', async () => {
  assert.equal((await post({ op: 'defaults', type: 'one', data: sample('one') })).s, 403);
  assert.equal((await post({ op: 'defaults', type: 'one', data: sample('one') }, ADMIN)).s, 200);
  const d = (await get()).defaults.one; assert.equal(d.rate, '11'); for (const k of ['to', 'phone', 'staff', 'until', 'stores', 'monthly']) assert.ok(!(k in d));
  assert.deepEqual(d, asDefaults(sample('one')));
});
await t('로그인 확인: 직원 API 는 막히고, 받는 분 화면만 열린다', async () => {
  const run = (path) => gate({ env, data: {}, request: new Request('https://t.invalid' + path, { method: 'POST' }), next: async () => new Response('in') });
  assert.equal((await run('/api/proposals')).status, 401); assert.equal((await run('/api/proposal-view')).status, 200); assert.equal((await run('/api/proposal-viewer')).status, 401);
  assert.equal((await post({ op: 'save', data: {} }, '')).s, 401); assert.equal((await get('', '')).s, 401); assert.equal((await post({}, A, 'text/plain')).s, 415);
});
console.log(`\n${n}개 통과`);
