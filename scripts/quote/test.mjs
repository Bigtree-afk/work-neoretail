// 견적서 테스트 — 진짜 SQLite(node:sqlite). 네트워크·실데이터 안 씀 (이름과 금액은 모두 지어낸 것).
//   node scripts/quote/test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../../functions/api/quotes.js';
import { onRequestPost as viewPost } from '../../functions/api/quote-view.js';
import { onRequest as gate } from '../../functions/api/_middleware.js';
import * as C from '../../quote/core.js';
import * as K from '../../quote/contract.js';
import * as L from '../../quote/listen.js';
import * as X from '../../quote/sections.js';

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
    add('ec-1', '지어낸 포스', '공식', { sale: 900000 }); add('ec-5', '쓰지 말라고 한 스캐너', '공식', { photo: { key: KEY('ec-5'), kind: '공식', ok: false } }); add('ec-2', '지어낸 단말기', '웹에서 찾음'); add('ec-3', '지어낸 서버', '직접 찍음'); add('ec-4', '안 쓰는 장비', '공식', { use: '안 씀' });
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
const ok = (q) => ({ ...q, priceOk: C.priceKey(C.cleanQuote(q)) });
const Q = (o = {}) => ok({ ...C.blankQuote(), to: { name: '별빛마트', person: '' }, storeId: 'st-secret', from: FROM, staff: { name: '한바다', phone: '' }, memo: '설치비 포함',
  items: [{ ref: 'ec-1', name: '포스', spec: '신품', qty: 2, price: 900000, photo: 'ec-1' }, { ref: 'ec-2', name: '단말기', spec: '', qty: 1, price: 100000, photo: 'ec-2' }, { ref: 'ec-3', name: '서버', spec: '', qty: 1, price: 0, free: true, photo: 'ec-3', costPrice: COST, cost: COST }], ...o });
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
  assert.deepEqual(r.items.map((x) => [x.ref, x.price, x.photo && x.photo.out]), [['eq-1', 1800000, null], ['eq-2', null, null], ['ec-1', 900000, true], ['ec-5', null, false], ['ec-2', null, false], ['ec-3', null, true]]);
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
  const v = await view(env, { t: l.link.token }); assert.equal(v.s, 200); assert.deepEqual(v.doc.items.map((x) => x.photo), [true, true, false]); assert.equal(v.doc.total, 2090000);
  for (const bad of [String(COST), 'cost', 'st-secret', 'ec-1', 'products/', a.quote.id, STAFF, 'shop.invalid', 'version']) assert.ok(!v.t.includes(bad), bad);
  assert.ok(!env.JOBS_DB.raw.prepare('SELECT data FROM quotes').get().data.includes(String(COST)));
  assert.equal((await view(env, { t: l.link.token, photo: 0 })).t, 'JPG:' + KEY('ec-3')); assert.equal((await view(env, { t: l.link.token, photo: 1 })).t, 'JPG:' + KEY('ec-1')); for (const i of [2, 9, -1, 'x']) assert.equal((await view(env, { t: l.link.token, photo: i })).s, 404);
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
await t('수량 0인 줄은 합계에도 고객 화면에도 없고, 사진 번호도 밀리지 않는다', async () => {
  const env = mk(), q = Q(), items = [{ ref: '', name: '', kind: '라벨 프린터', qty: 0, price: null }, { ref: 'ec-2', name: '빠지는 단말기', qty: 0, price: 500000, photo: 'ec-2' }, ...q.items];
  const a = await post(env, { op: 'save', quote: ok({ ...q, items }) }), l = await post(env, { op: 'link', id: a.quote.id, version: 1 }); assert.equal(l.s, 200); assert.equal(a.quote.items.length, 5);
  const v = await view(env, { t: l.link.token }); assert.equal(v.doc.items.length, 3); assert.equal(v.doc.total, 2090000); assert.ok(!v.t.includes('빠지는') && !v.t.includes('라벨 프린터'));
  assert.equal((await view(env, { t: l.link.token, photo: 0 })).t, 'JPG:' + KEY('ec-3')); assert.equal((await view(env, { t: l.link.token, photo: 1 })).t, 'JPG:' + KEY('ec-1')); assert.equal((await view(env, { t: l.link.token, photo: 2 })).s, 404);
});
await t('가격: 확인하지 않았거나, 비었거나, 0원이면 내보내지 못한다. 무상은 직원이 고른 것만', async () => {
  const env = mk(), q = Q(), link = async (x) => { const a = await post(env, { op: 'save', quote: x }); return post(env, { op: 'link', id: a.quote.id, version: 1 }); };
  assert.match((await link({ ...q, priceOk: '' })).message, /가격 확인/); assert.equal((await link(q)).s, 200);
  assert.match((await link({ ...q, items: q.items.map((x, i) => (i ? x : { ...x, price: 800000 })) })).message, /가격 확인/);   // 확인한 뒤에 바꿈
  assert.match((await link(ok({ ...q, items: [{ name: '영원짜리', qty: 1, price: 0 }] }))).message, /가격\(영원짜리\)/); assert.match((await link(ok({ ...q, items: [{ name: '', kind: '돈통', qty: 1, price: 1 }] }))).message, /고르지 않은 장비\(돈통\)/);
  assert.equal(C.publicDoc(C.cleanQuote({ items: [{ name: '포스', qty: 1, price: 1, used: true }] }), () => false).items[0].name, '포스 (중고)');
});
// 지어낸 상품 목록 — 진짜 목록은 저장소에 올리지 않는다
const CAT = [['s1', '서버PC', '', 'PC', 900000], ['c1', '클라이언트PC', '', 'PC', 600000], ['c2', '클라이언트PC(중고)', '', 'PC', 250000, '중고'], ['k1', '포스키보드/가나', '', '키보드', 60000], ['k2', '포스키보드/다라', '', '키보드', 70000],
  ['p1', '영수프린터', '빅솔론 SRP-350', '프린터', 150000], ['p2', '영수프린터', '세우 LK-T21', '프린터', 140000], ['l1', '바코드라벨프린터', 'LK-B30', '프린터', null], ['m1', '고객용모니터 10인치', '', '모니터', 120000], ['h1', '핸드스캐너', '유선', '스캐너', 80000],
  ['g1', '고정스캐너', '360도', '스캐너', 200000], ['d1', '돈통', '', '금전함', 50000], ['x1', '돈통내피', '', '부품', 9000], ['n1', '포스다이 차단줄', '', '포스다이', 30000]].map(([ref, name, spec, category, price, cond = '']) => ({ ref, name, spec, category, price, cond, photo: null }));
const brief = (s, w) => L.hear(s, CAT, w).lines.map((x) => [x.kit ? '포스 구성' : x.item || (x.state === 'none' ? '없음' : x.cands.join('/')), x.qty, x.price]);
await t('쭉 적은 글: 수량과 가격을 읽고, 목록에 있는 것만 넣는다', () => {
  assert.deepEqual(brief('포스 두 대랑 빅솔론 영수증 프린터 하나 십오만 원, 돈통 두 개 팔만 원씩'), [['포스 구성', 2, null], ['p1', 1, 150000], ['d1', 2, 80000]]);
  assert.deepEqual(brief('영수증 프린터 3대 총 42만원 / 차단줄 하나'), [['p1/p2', 3, 140000], ['n1', 1, null]]);
  assert.deepEqual(brief('핸드스캐너 세 대 아니 네 대 돈통은 빼고 클라이언트 중고로 한 대'), [['h1', 4, null], ['c2', 1, null]]);
  assert.deepEqual(brief('순번 발권기 한 대 사십만 원'), [['없음', 1, 400000]]); assert.deepEqual(brief('돈통 하나는 서비스로'), [['d1', 1, 0]].map((x) => x)); assert.deepEqual(brief(''), []);
  assert.deepEqual(brief('영수증 프린터 하나', [{ w: '영수프린터', ref: 'p2' }]), [['p2', 1, null]]);   // 전에 고른 것
  assert.deepEqual(brief('다 합쳐서 삼백만 원 포스 두 대'), [['포스 구성', 2, null]]);
  for (const [a, b] of [['백십오만', 1150000], ['3만2천', 32000], ['1850000', 1850000], ['천이백만', 12000000]]) assert.equal(L.number(a), b);
});
await t('포스 n대 구성: 들어가는 장비를 빠짐없이, 드문 장비는 0', () => {
  const k = (n) => Object.fromEntries(L.KIT.map(([a, f]) => [a, f(n)])), two = k(2);
  for (const [a, b] of Object.entries({ 포스: 2, 서버: 1, '사무실 PC': 1, '듀얼 모니터': 2, '360도 스캐너': 2, '핸드 스캐너': 3, '핸디 터미널': 1, '라벨 프린터': 1, '포스 다이': 2, '정육 저울': 1, '청과 저울': 2, '윈도우 라이선스': 2, '포스 윈도우 라이선스': 2, 설치비: 3, '투게더 MGR': 1, '투게더 OPR': 2, '토마토 포스': 0, '포스 키보드': 2, '영수증 프린터': 2, 클라이언트: 0, 키오스크: 0 })) assert.equal(two[a], b, a);
  const on = (o) => Object.keys(o).filter((x) => o[x] > 0); for (const n of [1, 3, 4, 6, 10]) assert.deepEqual(on(k(n)), on(two), n + '대');   // 대수가 늘어도 항목은 같다
  for (const g of Object.values(L.APART)) for (const x of g) assert.ok(x in two, x); for (const x of L.MONTHLY) assert.ok(L.JOBS.has(x));
  const c = (s, u) => { const r = L.choices(s, u, CAT); return r.item || r.cands; }; assert.equal(c('클라이언트'), 'c1'); assert.equal(c('클라이언트', true), 'c2'); assert.deepEqual(c('포스 키보드'), ['k1', 'k2']); assert.equal(c('360도 스캐너'), 'g1'); assert.deepEqual(c('돈통', true), []);
  for (const [s, want] of [['스캐너', '핸드 스캐너'], ['무선 핸드스캐너', '무선 핸드 스캐너'], ['주방프린터', '주방 프린터'], ['모니터', '모니터'], ['사무실 모니터', '사무실 모니터'], ['키보드다이', '키보드 다이'], ['돈통내피', '돈통 내피'], ['핸디 거치대', '핸디 터미널 거치대'], ['차단줄', '포스다이 차단줄'], ['번호등', '포스다이 번호등'], ['사무실 pc', '사무실 PC'], ['가격표', '프라이스텍']]) assert.equal(L.slotOf(L.hear(s + ' 하나', CAT).lines[0].w), want, s);
  assert.equal(new Set(L.KIT.map(([k]) => k)).size, L.KIT.length); assert.ok(L.KIT.length + 60 < C.MAX_ITEMS); assert.equal(L.tidy('신)지어낸 허브(GNM000000001)'), '지어낸 허브');
});
await t('고른 상품을 기억하고, 자주 고른 것이 먼저다', async () => {
  const env = mk(); for (const ref of ['a', 'b', 'b']) assert.equal((await post(env, { op: 'word', w: '돈통', ref })).s, 200); assert.equal((await post(env, { op: 'word', w: '', ref: 'a' })).s, 400);
  assert.deepEqual((await get(env)).words.map((x) => x.ref), ['b', 'a']);
});
await t('계약 조건을 쭉 적으면 양식의 칸에 들어간다', () => {
  const F = K.parseTemplate('@이름 선지급 시험\n@칸 방식 | 방식 | 고르기:A1 건수,A2 회수,B 기간 | A1 건수\n@칸 개월수 | 개월 | 숫자\n@칸 영업지원금 | 지원금 | 숫자\n@칸 신용건당회수액 | 신용 | 숫자\n@칸 체크건당회수액 | 체크 | 숫자\n@칸 반복지급 | 반복 | 고르기:예,아니오 | 아니오\n@칸 제외금액 | 제외 | 숫자\n@칸 제외기준 | 기준 | 고르기:이하,미만 | 이하\n@칸 간편결제제외 | 간편 | 고르기:예,아니오 | 아니오\n---\n@만약 반복지급=예\n다시 준다\n@끝\n|| 상호 | {{갑_상호}} ||');
  const r = K.readTerms('선불 300만원 주고 건당 50원씩 차감, 끝나면 다시 지급, 2년, 5,000원 미만 제외, 페이 제외, 체크카드는 25원씩', [F]);
  assert.deepEqual(r.values, { 방식: 'A2 회수', 개월수: '24', 영업지원금: '3000000', 신용건당회수액: '50', 체크건당회수액: '25', 반복지급: '예', 제외금액: '5000', 제외기준: '미만', 간편결제제외: '예' });
  assert.deepEqual(K.fill(F, K.valuesOf(F, { 갑_상호: '별빛마트' }, r.values)).blocks, [{ t: 'p', s: '다시 준다' }, { t: 'bx', cells: ['상호', '별빛마트'] }]); assert.equal(K.readTerms('아무 조건', [F]).tpl, '');
});
await t('등록하지 않은 매장: 말한 이름 그대로 쓰고, 비슷한 등록 매장으로 바꾸지 않는다', async () => {
  const ST = [{ id: 'a', name: '별빛마트 하늘점', address: '예시시 가온로' }, { id: 'c', name: '코끼리마트 1호점' }, { id: 'd', name: '코끼리마트 2호점' }], find = (q) => ST.filter((s) => (s.name + (s.address || '')).includes(q));
  const p = (s) => { const r = L.placeOf(s, L.hear(s, CAT).rest, find); return r && (r.store ? r.store.id : r.name); };
  for (const [s, want] of [['별빛마트 바다점 포스 2대 견적', '별빛마트 바다점'], ['별빛마트 하늘점 포스 2대', 'a'], ['별빛마트에 돈통 하나', 'a'], ['코끼리마트 2호점 포스 1대', 'd'], ['코끼리마트 포스 1대', null], ['새로운분식에 돈통 하나', '새로운분식'], ['나래 식자재마트 포스 한 대', '나래 식자재마트'], ['신규 가맹점 포스 2대 견적', null], ['예시시 포스 1대', null], ['포스 두 대랑 돈통 하나', null]]) assert.equal(p(s), want, s);
  // 매장 번호 없이도 저장, 링크까지 된다
  const env = mk(), r = await post(env, { op: 'save', quote: Q({ storeId: '', to: { name: '새로운분식', person: '' } }) }); assert.equal(r.s, 200); assert.equal((await post(env, { op: 'link', id: r.quote.id, version: r.version })).s, 200);
});
await t('프리셋: 직원이 함께 쓰고, 같은 이름은 물어본 뒤에만 바꾼다', async () => {
  const env = mk(), items = [{ ref: 'ec-1', name: '지어낸 포스', qty: 2, price: 900000, cost: COST }, { kind: '돈통', qty: 0 }];
  assert.equal((await post(env, { op: 'preset', name: '', items })).s, 400); assert.equal((await post(env, { op: 'preset', name: '빈 것', items: [] })).s, 400); assert.equal((await post(env, { op: 'preset', name: '가', items }, '')).s, 401);
  const a = await post(env, { op: 'preset', name: ' 소형  마트 ', items, memo: '설치비 포함' }); assert.equal(a.presets[0].name, '소형 마트'); assert.equal(a.presets[0].items.length, 2); assert.ok(!a.t.includes(String(COST)));
  assert.equal((await post(env, { op: 'preset', name: '소형 마트', items })).s, 409); const b = await post(env, { op: 'preset', name: '소형 마트', items: items.slice(0, 1), over: true }, ADMIN); assert.equal(b.presets.length, 1); assert.equal(b.presets[0].items.length, 1);
  assert.equal((await get(env)).presets.length, 1); assert.equal((await post(env, { op: 'unpreset', id: b.presets[0].id })).presets.length, 0);
});
await t('부분별 소계: 매달 내는 돈은 합계에 넣지 않고, 사진 번호는 보이는 차례를 따른다', async () => {
  const items = [{ ref: 'ec-1', name: '지어낸 포스', qty: 2, price: 900000, photo: 'ec-1', kind: '포스' }, { name: '사용료', kind: '포스 프로그램 사용료', qty: 2, price: 40000, month: true }, { name: '저울', kind: '저울', qty: 1, price: 500000 }, { name: '계산대', kind: '포스 다이', qty: 1, price: 100000 }, { name: '서버 PC', kind: '서버', qty: 1, price: 1000000 }];
  const env = mk(), q = C.cleanQuote(Q({ items })), d = C.publicDoc(q, () => true); assert.equal(d.total, 3740000); assert.equal(d.month.total, 88000);
  assert.deepEqual(d.items.map((x) => x.name), ['서버 PC', '지어낸 포스', '저울', '계산대', '사용료']); assert.deepEqual(d.parts.map((p) => [p.at, p.sum]), [[0, 1000000], [1, 1800000], [2, 500000], [3, 100000], [4, 80000]]);
  const r = await post(env, { op: 'save', quote: q }), l = await post(env, { op: 'link', id: r.quote.id, version: 1 }), v = await view(env, { t: l.link.token }); assert.deepEqual(v.doc.items.map((x) => x.photo), [false, true, false, false, false]); assert.equal((await view(env, { t: l.link.token, photo: 1 })).t, 'JPG:' + KEY('ec-1'));
  assert.equal(C.publicDoc(C.cleanQuote(Q({ items: [items[0]] })), () => true).parts, undefined);
  for (const [s, i] of [['사무실 PC', 0], ['윈도우 라이선스', 0], ['포스', 1], ['포스 키보드', 1], ['영수증 프린터', 1], ['듀얼 모니터', 1], ['포스 윈도우 라이선스', 1], ['360도 스캐너', 1], ['라벨 프린터', 1], ['일체형 포스', 1], ['셀프 계산대', 1], ['포스용지', 2], ['프라이스텍', 2], ['저울', 3], ['저울 라벨지', 3], ['정육 저울', 3], ['포스 다이', 4], ['돈통 내피', 4], ['포스다이 차단줄', 4], ['포스 프로그램', 5], ['설치비', 5]]) assert.equal(C.partOf({ kind: s }), i, s);
  for (const [s, i] of [['지어낸 라벨 프린터 X1', 1], ['전자저울 CL-1', 3], ['무전동 계산대 2100', 4], ['셀프 계산대', 1], ['서버 PC', 0], ['바코드 라벨 4 x 2.3', 2], ['출장비', 5]]) assert.equal(C.partOf({ name: s }), i, s);
  const long = '하나시스\nCPU: 지어낸 것\n메모리: 4GB'; assert.equal(C.publicDoc(C.cleanQuote(Q({ items: [{ name: '포스', spec: long, qty: 1, price: 1 }] })), () => false).items[0].spec, long); assert.equal(C.cleanGuide([{ kind: '포스', name: 'x', spec: long }])[0].spec, long);
  // 세트에 포함: 값 없이도 내보낼 수 있고, 고객 견적서에는 나오지 않는다. 사진 순서도 보이는 줄과 같다. 값을 적으면 풀린다
  const inc = C.cleanQuote(Q({ items: [items[0], { name: '포스 키보드', kind: '포스 키보드', qty: 2, price: null, inc: true }] })), w = C.publicDoc(inc, () => false); assert.equal(C.noPrice(inc.items[1]), false); assert.deepEqual(w.items.map((x) => x.name), [items[0].name]); assert.equal(C.ordered(inc).length, w.items.length); assert.ok(C.missing(C.cleanQuote(Q({ items: [{ name: '포스 키보드', kind: '포스 키보드', qty: 1, inc: true }] }))).includes('품목')); assert.equal(w.total, 1980000); assert.equal(C.cleanQuote({ items: [{ name: 'x', qty: 1, price: 5, inc: true }] }).items[0].inc, undefined);
});
await t('대략 가격: 관리자만 고치고, 모르는 칸은 버린다', async () => {
  const env = mk(), guide = [{ kind: '돈통', name: '지어낸 돈통', price: '80,000', at: '예시', cost: COST }, { kind: '', name: 'x' }, { kind: '저울' }];
  assert.equal((await post(env, { op: 'settings', guide })).s, 403); const r = await post(env, { op: 'settings', guide }, ADMIN); assert.deepEqual(r.guide, [{ kind: '돈통', name: '지어낸 돈통', spec: '', model: '', price: 80000, at: '예시' }]);
  assert.equal((await get(env)).guide.length, 1); assert.ok(!r.t.includes(String(COST)));
});
await t('더한 값: 묶음 소계를 더하면 공급가액, 부가세를 더하면 합계. 매달 내는 돈은 어디에도 안 섞인다', async () => {
  for (let k = 1; k <= 60; k++) for (const vat of ['별도', '포함']) {
    const q = C.cleanQuote(Q({ vat, items: L.KIT.map(([kind], i) => ({ name: kind, kind, qty: (i * k) % 7, price: ((i + 3) * k * 7919) % 900000, month: (i + k) % 5 === 0 })) })), d = C.publicDoc(q, () => false);
    const by = (m) => q.items.filter((x) => x.qty > 0 && !!x.month === m).reduce((s, x) => s + x.price * x.qty, 0), all = (d.parts ? C.sumParts(d).reduce((s, p) => s + p.sum, 0) : by(false));
    assert.equal(all, by(false)); assert.equal(vat === '별도' ? d.supply : d.total, all); assert.equal(d.supply + d.vat, d.total); if (d.month) assert.equal(vat === '별도' ? d.month.supply : d.month.total, by(true));
  }
  assert.match(C.vatNote({ vat: '별도' }), /별도/); assert.match(C.vatNote({ vat: '포함' }), /포함/);
});
await t('섹션 표: 말한 용도와 프로그램 회사대로 줄을 나누고, 세부 품목은 같은 상품을 하나로 묶는다', () => {
  for (const [k, say, want] of [['저울', '정육 저울', '정육 저울'], ['저울', '저울', '청과 저울'], ['저울', '생선 저울', '생선 저울'], ['저울', '야채 저울', '청과 저울'], ['저울 라벨지', '생선 라벨지', '생선 저울 라벨지'], ['포스 다이', '무전동 계산대', '무전동 포스 다이'], ['포스 다이', '계산대', '포스 다이'], ['포스 프로그램 사용료', '토마토 사용료', '토마토 포스'], ['포스 프로그램 사용료', '', '투게더 OPR'], ['돈통', '돈통', '돈통']]) assert.equal(X.rowName(k, say), want, say);
  const P = (ref, name, spec, more) => ({ ref, name, spec, category: '포스다이', price: null, cond: '', ...more }), l = [P('a', '포스다이(전동)', 'X-2300S'), P('b', '신)우)포스다이(전동)', 'X-2300S', { price: 5 }), P('c', '포스다이(무전동)', 'X-1800S'), P('d', '포스다이(전동)(중고)', 'X-2300S', { price: 3 }), P('e', '저울', 'x', { category: '전자저울' })];
  assert.deepEqual(X.pickList('포스 다이', l, L.tidy).map((x) => x.ref), ['b', 'd']); assert.deepEqual(X.pickList('무전동 포스 다이', l, L.tidy).map((x) => x.ref), ['c']); assert.equal(X.pickList('서버', l, L.tidy), null);
  for (const s of X.SECTIONS) for (const r of s.rows) { assert.equal(C.partOf({ kind: r.k, month: s.month }), X.SECTIONS.indexOf(s), r.k); assert.ok(!/\d{4,}/.test(JSON.stringify(r))); }
  // 직접 적은 줄은 이름이 무엇이든 넣은 섹션에 남는다
  assert.equal(C.partOf({ kind: '포스 장비', name: '처음 보는 것' }), 1); assert.equal(C.partOf({ kind: '계산대', name: '포스 받침' }), 4);
  assert.deepEqual(L.hear('무전동 계산대 두 개, 정육 저울 하나', [], []).lines.map((l) => [X.rowName(L.slotOf(l.w), l.say), l.qty]), [['무전동 포스 다이', 2], ['정육 저울', 1]]);
  assert.equal(L.placeOf('정육 저울 하나', [], () => []), null);
  // 전에 만든 고객 링크의 사용료 이름도 합계에 섞이지 않는다
  assert.equal(C.sumParts({ parts: [{ name: '매달 내는 사용료', sum: 1 }, { name: '저울', sum: 2 }] }).length, 1);
});
console.log(n + '개 통과');
