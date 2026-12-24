// 견적서 테스트 — 진짜 SQLite(node:sqlite). 네트워크·실데이터 안 씀 (이름과 금액은 모두 지어낸 것).
//   node scripts/quote/test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../../functions/api/quotes.js';
import { onRequestPost as viewPost } from '../../functions/api/quote-view.js';
import { onRequest as gate } from '../../functions/api/_middleware.js';
import * as C from '../../quote/core.js';
import * as K from '../../quote/contract.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const st = (sql) => {
    let a = [];
    const go = () => { const u = []; const q = sql.replace(/\?(\d+)/g, (_, n) => { u.push(a[n - 1]); return '?'; }); if (u.some((x) => x === undefined)) throw new Error('D1_TYPE_ERROR undefined'); return { results: db.prepare(q).all(...u) }; };
    return { bind(...x) { a = x; return this; }, go, async all() { return go(); }, async first() { return go().results[0] || null; }, async run() { return go(); } };
  };
  return { raw: db, prepare: st, async batch(l) { return l.map((s) => s.go()); } };
}
const COST = 777001, KEY = (n) => `products/${n}/a.jpg`;
const mk = (products = true) => {
  const db = d1();
  if (products) {
    db.raw.exec('CREATE TABLE products (id TEXT PRIMARY KEY, data TEXT, version INTEGER, updated_at INTEGER)');
    const add = (id, name, kind, more) => db.raw.prepare('INSERT INTO products VALUES (?, ?, 1, 1)').run(id, JSON.stringify({ id, name, spec: '', category: 'POS', photo: kind && { key: KEY(id), kind, page: 'https://shop.invalid/x', src: 'https://shop.invalid/y.jpg' }, cost: COST, ...more }));
    add('ec-1', '지어낸 포스', '공식', { sale: 900000 }); add('ec-2', '지어낸 단말기', '웹에서 찾음'); add('ec-3', '지어낸 서버', '직접 찍음'); add('ec-4', '안 쓰는 장비', '공식', { use: '안 씀' });
  }
  return { JOBS_DB: db, AUTH_SECRET: 'test', PRODUCT_PHOTOS: { async get(k) { return { body: 'JPG:' + k }; } },
    STORES_KV: { async get(k, t) { const v = k === 'equipment_catalog' ? JSON.stringify({ items: [{ id: 'eq-1', category: 'POS', name: '지어낸 키오스크', costPrice: COST, salePrice: 1800000 }, { id: 'eq-2', category: 'POS', name: '값 없는 장비', costPrice: COST, salePrice: 0 }] }) : null; return t === 'json' ? JSON.parse(v) : v; } } };
};
const STAFF = 'staff@example.com', ADMIN = 'zoolex@gmail.com';
const req = (body, type = 'application/json') => new Request('https://t.invalid/api/quotes', { method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const out = async (r) => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (_) { /* 사진 */ } return { ...j, s: r.status, t }; };
const post = async (env, body, email = STAFF, type) => out(await onRequestPost({ env, data: email ? { nsUser: { email } } : {}, request: req(body, type) }));
const get = async (env, q = '', email = STAFF) => out(await onRequestGet({ env, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/quotes' + q) }));
const view = async (env, body, type) => out(await viewPost({ env, data: {}, request: req(body, type) }));
const FROM = { name: '예시 회사', ceo: '김예시', biz: '000-00-00000', address: '예시시 예시로 1', phone: '', account: '' };
const Q = (o = {}) => ({ ...C.blankQuote(), to: { name: '별빛마트', person: '' }, storeId: 'st-secret', from: FROM, staff: { name: '한바다', phone: '' }, memo: '설치비 포함',
  items: [{ ref: 'ec-1', name: '포스', spec: '신품', qty: 2, price: 900000, photo: 'ec-1' }, { ref: 'ec-2', name: '단말기', spec: '', qty: 1, price: 100000, photo: 'ec-2' }, { ref: 'ec-3', name: '서버', spec: '', qty: 1, price: 0, photo: 'ec-3', costPrice: COST, cost: COST }], ...o });
let n = 0; const t = async (name, f) => { await f(); n++; console.log('✓', name); };

await t('유효기간은 견적일부터 15일, 날짜는 한국 시각', () => {
  const q = C.blankQuote(Date.UTC(2026, 11, 24, 16)); assert.equal(q.date, '2026-12-25'); assert.equal(q.valid, '2027-01-09');
  assert.equal(C.today(C.endOfDay('2027-01-09')), '2027-01-09'); assert.equal(C.today(C.endOfDay('2027-01-09') + 1000), '2027-01-10');
});
await t('합계와 부가세', () => {
  const i = (p, q) => ({ price: p, qty: q });
  assert.deepEqual(C.totals({ vat: '별도', items: [i(900000, 2), i(null, 3), i(55, 1)] }), { supply: 1800055, vat: 180006, total: 1980061 });
  assert.deepEqual(C.totals({ vat: '포함', items: [i(110000, 1)] }), { supply: 100000, vat: 10000, total: 110000 });
  const x = C.totals({ vat: '포함', items: [i(99999, 1)] }); assert.equal(x.supply + x.vat, x.total);
});
await t('한글 금액', () => {
  for (const [a, b] of [[80000000, '팔천만'], [160000000, '일억육천만'], [10630000, '일천육십삼만'], [3500010, '삼백오십만일십'], [0, '영'], [100000001, '일억일']]) assert.equal(C.hangul(a), b);
});
await t('장비 목록: 판매가는 있고 원가와 안 쓰는 장비는 없다. 상품 표가 아직 없어도 열린다', async () => {
  const r = await get(mk()); assert.equal(r.s, 200); assert.ok(!r.t.includes(String(COST)) && !/cost/i.test(r.t) && !r.t.includes('안 쓰는') && !r.t.includes('shop.invalid'));
  assert.deepEqual(r.items.map((x) => [x.ref, x.price, x.photo && x.photo.out]), [['eq-1', 1800000, null], ['eq-2', null, null], ['ec-1', 900000, true], ['ec-2', null, false], ['ec-3', null, true]]);
  assert.equal((await get(mk(false))).items.length, 2);
});
await t('로그인하지 않으면 직원용은 전부 막힌다', async () => {
  const env = mk(); assert.equal((await get(env, '', null)).s, 401); assert.equal((await post(env, { op: 'save', quote: Q() }, null)).s, 401);
  const via = (path) => gate({ env, data: {}, request: new Request('https://t.invalid' + path, { method: 'POST' }), next: async () => new Response('in') });
  assert.equal((await via('/api/quotes')).status, 401); assert.equal(await (await via('/api/quote-view')).text(), 'in');
  assert.equal((await post(env, 'op=save', STAFF, 'text/plain')).s, 415);
});
await t('저장: 번호가 이어지고, 다른 사람이 먼저 고치면 덮지 않는다', async () => {
  const env = mk(), d = C.today().replace(/-/g, ''), a = await post(env, { op: 'save', quote: Q() }), b = await post(env, { op: 'save', quote: Q() });
  assert.equal(a.quote.no, d + '-01'); assert.equal(b.quote.no, d + '-02');
  const c = await post(env, { op: 'save', quote: { ...a.quote, memo: '고침' }, version: 1 }); assert.equal(c.version, 2);
  assert.equal((await post(env, { op: 'save', quote: { ...a.quote, memo: '늦음' }, version: 1 })).s, 409); assert.equal((await get(env, '?id=' + a.quote.id)).quote.memo, '고침');
  assert.equal((await get(env)).list.length, 2);
  for (let i = 0; i < 100; i++) await post(env, { op: 'save', quote: Q() });
  assert.equal((await post(env, { op: 'save', quote: Q() })).quote.no, d + '-103');
});
await t('고객 링크: 정한 칸만 나가고 원가·내부 번호·판매처 사진은 없다', async () => {
  const env = mk(), a = await post(env, { op: 'save', quote: Q() }), l = await post(env, { op: 'link', id: a.quote.id, version: 1 });
  assert.match(l.link.token, /^[0-9a-f]{40}$/);
  const v = await view(env, { t: l.link.token }); assert.equal(v.s, 200); assert.deepEqual(v.doc.items.map((x) => x.photo), [true, false, true]); assert.equal(v.doc.total, 2090000);
  for (const bad of [String(COST), 'cost', 'st-secret', 'ec-1', 'products/', a.quote.id, STAFF, 'shop.invalid', 'version']) assert.ok(!v.t.includes(bad), bad);
  assert.ok(!env.JOBS_DB.raw.prepare('SELECT data FROM quotes').get().data.includes(String(COST)));
  assert.equal((await view(env, { t: l.link.token, photo: 0 })).t, 'JPG:' + KEY('ec-1')); for (const i of [1, 9, -1, 'x']) assert.equal((await view(env, { t: l.link.token, photo: i })).s, 404);
});
await t('고객 링크: 고친 내용은 반영을 눌러야 나가고, 끊으면 다시 안 열린다', async () => {
  const env = mk(), a = await post(env, { op: 'save', quote: Q() }), k = (await post(env, { op: 'link', id: a.quote.id, version: 1 })).link.token;
  const b = await post(env, { op: 'save', quote: { ...a.quote, memo: '새 내용' }, version: 1 }); assert.equal(b.link.stale, true); assert.equal((await view(env, { t: k })).doc.memo, '설치비 포함');
  assert.equal((await post(env, { op: 'link', id: a.quote.id, version: 1 })).s, 409);
  const c = await post(env, { op: 'link', id: a.quote.id, version: 2 }); assert.equal(c.link.token, k); assert.equal(c.link.stale, false); assert.equal((await view(env, { t: k })).doc.memo, '새 내용');
  assert.equal((await post(env, { op: 'unlink', id: a.quote.id })).link, null); assert.equal((await view(env, { t: k })).s, 404); assert.equal((await view(env, { t: k, photo: 0 })).s, 404);
  const d = await post(env, { op: 'link', id: a.quote.id, version: 2 }); assert.notEqual(d.link.token, k);
  await post(env, { op: 'remove', id: a.quote.id }); assert.equal((await view(env, { t: d.link.token })).s, 404); assert.equal((await get(env)).list.length, 0);
});
await t('고객 링크: 유효기간이 지나면 닫히고, 덜 채운 견적은 링크를 못 만든다', async () => {
  const env = mk(), a = await post(env, { op: 'save', quote: Q() }), k = (await post(env, { op: 'link', id: a.quote.id, version: 1 })).link.token;
  env.JOBS_DB.raw.prepare('UPDATE quotes SET until = ?').run(Date.now() - 1); assert.equal((await view(env, { t: k })).s, 410); assert.equal((await view(env, { t: k, photo: 0 })).s, 410);
  for (const o of [{ items: [] }, { from: {} }, { to: {} }, { items: [{ name: '값 없음', qty: 1, price: null }] }, { items: [{ name: '', qty: 1, price: 1 }] }]) { const x = await post(env, { op: 'save', quote: Q(o) }); assert.equal((await post(env, { op: 'link', id: x.quote.id, version: 1 })).s, 400); }
  const old = await post(env, { op: 'save', quote: Q({ date: '2020-01-01', valid: '2020-01-16' }) }); assert.equal((await post(env, { op: 'link', id: old.quote.id, version: 1 })).error, 'past');
  for (const x of ['', 'z', '0'.repeat(40), null]) assert.equal((await view(env, { t: x })).s, 404); assert.equal((await view(env, 't=1', 'text/plain')).s, 415);
});
const TPL = `@이름 시험 계약서
@초안 초안이에요
@칸 갑_상호* | 상호
@칸 방식* | 방식 | 고르기:A1 건수,B 기간 | A1 건수
@칸 시작일* | 시작일 | 날짜
@칸 지원금* | 지원금 | 숫자
@칸 건수* | 건수 | 숫자 | | 방식=A1
@칸 구간1 | 구간 1 | 숫자
@칸 구간2 | 구간 2 | 숫자
@칸 특약 | 특약 | 긴글
@계산 종료일 = 끝날(시작일, 36)
@계산 위약금 = 곱(지원금, 2)
@검사 오름차순(구간1, 구간2) 구간이 커져야 해요
---
# 계약서
{{갑_상호}}와 {{을_상호}}는 {{시작일}}부터 {{종료일}}까지[[특약:, 특약 있음]]
@만약 방식=A1
* {{건수}}건
@끝
@만약 방식=B
* 기간만
@끝
## 제1조
| 위약금 | {{위약금|한글}}원 ({{위약금}}원) |`;
await t('계약서: 조건 문단, 계산, 한글 금액, 빈칸 알림', () => {
  const p = K.parseTemplate(TPL), auto = { ...K.fromQuote(Q(), 100), 오늘: '2026-12-24' };
  let r = K.fill(p, K.valuesOf(p, auto, { 시작일: '2026-06-20', 지원금: '80000000', 건수: '2000000', 구간1: '100', 구간2: '100' }));
  const s = JSON.stringify(r.blocks); assert.ok(s.includes('별빛마트와 예시 회사는 2026년 6월 20일부터 2029년 6월 19일까지"')); assert.ok(s.includes('2,000,000건') && !s.includes('기간만')); assert.ok(s.includes('일억육천만원 (160,000,000원)'));
  assert.deepEqual(r.empty, []); assert.deepEqual(r.wrong, ['구간이 커져야 해요']);
  r = K.fill(p, K.valuesOf(p, auto, { 방식: 'B 기간', 특약: '있음' })); assert.deepEqual(r.empty.sort(), ['시작일', '위약금', '종료일', '지원금'].sort()); assert.ok(JSON.stringify(r.blocks).includes('특약 있음'));
  assert.equal(K.endDay('2024-01-31', 1), '2024-02-29'); assert.equal(K.endDay('2024-12-01', 36), '2027-11-30'); assert.equal(K.parseTemplate('아무 글'), null);
});
await t('계약서 파일: 한글과 중괄호가 깨지지 않는다', async () => {
  const x = await K.docFile([{ t: 'p', s: '가 {a} \\ 끝' }, { t: 'tr', cells: ['하나', '둘'] }], '').text();
  assert.ok(x.startsWith('{\\rtf1') && x.includes('\\u-21504? \\{a\\} \\\\ ')); assert.ok([...x].every((c) => c.charCodeAt(0) < 128)); assert.equal(x.replace(/\\[{}\\]/g, '').split('{').length, x.replace(/\\[{}\\]/g, '').split('}').length);
});
await t('회사와 양식은 관리자만 고치고, 계약서 값은 링크에 섞이지 않는다', async () => {
  const env = mk(), s = { op: 'settings', suppliers: [FROM, { name: '' }], templates: [TPL] };
  assert.equal((await post(env, s)).s, 403); assert.equal((await post(env, s, ADMIN)).suppliers.length, 1); const g = await get(env); assert.equal(g.templates.length, 1); assert.equal(g.admin, false);
  const a = await post(env, { op: 'save', quote: Q() }), k = (await post(env, { op: 'link', id: a.quote.id, version: 1 })).link.token;
  await post(env, { op: 'contract', id: a.quote.id, contract: { tpl: '시험 계약서', values: { 갑_핸드폰: '비밀번호칸' } } });
  const r = await get(env, '?id=' + a.quote.id); assert.equal(r.contract.values.갑_핸드폰, '비밀번호칸'); assert.equal(r.link.stale, false); assert.ok(!(await view(env, { t: k })).t.includes('비밀번호칸'));
});
await t('메신저 업무: 번호가 견적에 남고, 그 번호로 지금 상태를 읽는다', async () => {
  const env = mk(), J = { id: 'talk-77', text: '포스 두 대 견적 부탁' }, of = async (id = 'talk-77', who = STAFF) => get(env, '?job=' + id, who);
  assert.deepEqual((await of()).quotes, []); assert.equal((await of('talk-77', null)).s, 401);
  const a = await post(env, { op: 'save', quote: Q({ job: J }) }), id = a.quote.id; assert.deepEqual(a.quote.job, J); await post(env, { op: 'save', quote: Q() });
  let r = (await of()).quotes; assert.equal(r.length, 1); assert.equal(r[0].state, '작성 중'); assert.equal(r[0].open, '/m/quote/#id=' + id); assert.equal(r[0].total, 2090000);
  const k = (await post(env, { op: 'link', id, version: 1 })).link.token; assert.equal((await of()).quotes[0].state, '링크 만듦'); const v = await view(env, { t: k }); assert.ok(!v.t.includes('talk-77') && !v.t.includes('부탁'));
  const s = await post(env, { op: 'sent', id, how: 'link' }); assert.equal(s.version, 1); r = (await of()).quotes[0]; assert.equal(r.state, '보냄'); assert.equal(r.sent_how, 'link'); assert.ok(r.sent_at > 0);
  await post(env, { op: 'contract', id, contract: { tpl: '시험', values: {} } }); assert.equal((await of()).quotes[0].state, '계약서 작성');
  const o = await post(env, { op: 'save', quote: Q({ job: { id: 'talk-78' }, date: '2020-01-01', valid: '2020-01-16' }) }); assert.equal((await of('talk-78')).quotes[0].state, '기간 지남');
  await post(env, { op: 'remove', id: o.quote.id }); assert.deepEqual((await of('talk-78')).quotes, []);
});
console.log(n + '개 통과');
