// 상품 목록 테스트 — 진짜 SQLite(node:sqlite). 네트워크·실데이터 안 씀 (이름은 지어낸 것이거나 공개된 모델명).
//   node scripts/products/test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import * as P from '../../functions/_shared/products.js';
import { onRequestGet, onRequestPost } from '../../functions/api/products.js';
import { ADMIN_EMAILS } from '../../functions/_shared/auth.js';
import * as IMG from '../../functions/api/product-image.js';
import { parseCsv, readProductFile, rowsToProducts, searchProducts } from '../../products/products-core.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const st = (sql) => { let a = [];
    const go = () => { const u = []; const q = sql.replace(/\?(\d+)/g, (_, n) => { u.push(a[n - 1]); return '?'; }); return { results: db.prepare(q).all(...u) }; };
    return { bind(...x) { a = x; return this; }, go, async all() { return go(); }, async run() { return go(); }, async first() { return go().results[0] || null; } }; };
  return { raw: db, prepare: st, async batch(l) { db.exec('BEGIN'); try { const r = l.map((s) => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const r2 = () => { const m = new Map(); return { m, async put(k, v) { m.set(k, v); }, async get(k) { return m.has(k) ? { body: m.get(k) } : null; } }; };
const ADMIN = ADMIN_EMAILS[0], STAFF = 'a@example.com';
const mk = () => ({ JOBS_DB: d1(), PRODUCT_PHOTOS: r2() });
const who = (e) => (e ? { nsUser: { email: e } } : {});
const get = async (env, e = STAFF, h = {}, q = '') => { const r = await onRequestGet({ env, data: who(e), request: new Request('https://t.invalid/api/products' + q, { headers: h }) }); return { s: r.status, tag: r.headers.get('etag'), ...(r.status === 304 ? {} : await r.json()) }; };
const send = async (env, b, e = ADMIN, type = 'application/json') => { const r = await onRequestPost({ env, data: who(e), request: new Request('https://t.invalid/api/products', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(b) }) }); return { s: r.status, ...(await r.json()) }; };
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const img = async (env, q, body, e = ADMIN, type = 'image/jpeg') => { const r = await IMG.onRequestPost({ env, data: who(e), request: new Request('https://t.invalid/api/product-image?' + q, { method: 'POST', headers: { 'content-type': type }, body }) }); return { s: r.status, ...(await r.json()) }; };
const imgGet = (env, q, e = STAFF) => IMG.onRequestGet({ env, data: who(e), request: new Request('https://t.invalid/api/product-image?' + q) });
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const ROWS = [
  { code: 'A1', name: '카드체크기 K501', spec: '신품' }, { code: 'A2', name: '영수증프린터 SLK-TS100', spec: '중고', kind: '공식', owner: '가나정밀', terms: '복제 금지', src: 'http://img.example.com/a.png', page: 'https://maker.example.com/1' },
  { code: 'A3', name: '포스용지 79x70', unit: '박스' },
];

await t('분류: 체크기는 카드단말기, 가격체크기는 따로', () => {
  const want = { '카드체크기 K501': '카드단말기', '체크기': '카드단말기', '가격체크기': '기타', 'KTC-K400': '카드단말기', 'SC4200': '카드단말기', '무선단말기 C602Q': '무선단말기', '서명패드 K301': '서명패드',
    '멀티패드(303F)': '리더기·멀티패드', '코세스 리더기 SC101': '리더기·멀티패드', '핸디스캐너 UV-6400': '스캐너', '고정스캐너 마젤란8400': '스캐너', '핸디터미널 DT-930': '핸디터미널', '핸디거치대 수직형': '핸디터미널',
    '라벨프린터 SRP-770II': '프린터', '저울라벨 58x40': '용지·소모품', '단말용지': '용지·소모품', 'TS100 케이블': '부품', 'K220D 스탠드': '부품', '하나시스 키오스크 K220D': '키오스크', '포스 다이': '포스다이',
    'PLU키보드': '키보드', '사각 금전함': '금전함', 'IC 키보드리더기': '키보드 리더기', '유무선 공유기': '네트워크', '무선 마우스': '마우스', '일체형포스': 'POS', '서버PC': 'PC', '모니터 24인치': '모니터', '전자저울 CL-5200': '전자저울', '설치비': 'S/W·서비스', 'SPC 연고': '기타', '': '기타' };
  for (const [k, v] of Object.entries(want)) assert.equal(P.classify(k), v, k);
});
await t('상태는 적혀 있을 때만 정한다', () => { assert.equal(P.condOf('체크기', '중고'), '중고'); assert.equal(P.condOf('체크기 신품'), '신품'); assert.equal(P.condOf('체크기'), ''); });
await t('받아 올 주소는 이름 있는 바깥 사이트만', () => {
  for (const u of ['http://127.0.0.1/x', 'http://a.com:8080/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://a.internal/x', 'https://u:p@a.com/x', 'https://a.com:8080/x', 'https://[::1]/x', 'javascript:alert(1)', 'file:///x', '']) assert.equal(P.safeWebUrl(u), '', u);
  assert.equal(P.safeWebUrl('https://img.example.com/a b.png'), 'https://img.example.com/a%20b.png'); assert.equal(P.pageUrl('javascript:alert(1)'), '');
});
await t('파일: 따옴표, 탭, EUC-KR, 직원용 정리표, 이카운트 단가', async () => {
  const no = () => { throw new Error('엑셀 도구를 부르면 안 된다'); };
  assert.deepEqual(parseCsv('a,"b ""x"", c"\r\n1,"2\n3"\n'), [['a', 'b "x", c'], ['1', '2\n3']]);
  const csv = '\ufeff카테고리(추정),품목코드,품목명,규격,입고단가\n체크기·ESL,A1,"체크기, K501",신품,99000\n,,빈 줄,,\n';
  assert.deepEqual(await readProductFile(new TextEncoder().encode(csv), no), [{ code: 'A1', name: '체크기, K501', spec: '신품', ecCost: '99000' }]);
  assert.deepEqual(await readProductFile(Uint8Array.from([0xc7, 0xb0, 0xb8, 0xf1, 0xc4, 0xda, 0xb5, 0xe5, 0x2c, 0xc7, 0xb0, 0xb8, 0xf1, 0xb8, 0xed, 10, 0x31, 0x2c, 0x41]), no), [{ code: '1', name: 'A' }]);
  await assert.rejects(readProductFile(new TextEncoder().encode('이름,값\n1,2'), no));
  const sheet = [['품목코드', '분류', '품목명', '규격명', '모델', '제조사', '상태', '사용 여부', '원가(원)', '판매가(원)', '메모'], ['B1', 'PC', '서버', null, null, '', '', '안 씀', 100000, 0, '창고']];
  assert.deepEqual(rowsToProducts(sheet), [{ code: 'B1', name: '서버', spec: '', category: 'PC', maker: '', model: '', cond: '', use: '안 씀', memo: '창고', cost: '100000', sale: '0' }]);
  // 엑셀 파일이면 도구에게 맡긴다
  const X = { read: () => ({ SheetNames: ['안내', '표'], Sheets: { 안내: [['설명']], 표: sheet } }), utils: { sheet_to_json: (s) => s } };
  assert.equal((await readProductFile(Uint8Array.from([0x50, 0x4b, 3, 4]), async () => X))[0].code, 'B1');
});
await t('미리보기는 저장하지 않고, 저장 뒤 다시 들여오면 그대로', async () => {
  const env = mk(); let r = await send(env, { op: 'import', rows: ROWS, dryRun: true });
  assert.deepEqual([r.added, r.changed, r.same], [3, 0, 0]); assert.equal((await get(env)).items.length, 0);
  r = await send(env, { op: 'import', rows: ROWS }); assert.deepEqual([r.added, r.conflicts], [3, 0]);
  r = await send(env, { op: 'import', rows: ROWS }); assert.deepEqual([r.added, r.changed, r.same], [0, 0, 3]);
  const g = await get(env), a2 = g.items.find((x) => x.code === 'A2');
  assert.deepEqual([a2.category, a2.cond, a2.photo, a2.photoTodo], ['프린터', '중고', null, true]);
  assert.ok(!JSON.stringify(g.items).includes('img.example.com'), '받아 올 주소는 화면에 주지 않는다');
});
await t('이름이 바뀌어도 직원이 고친 분류와 사진은 남는다', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS });
  assert.equal((await send(env, { op: 'save', id: 'ec-A1', patch: { category: '무선단말기', maker: '코세스' } }, STAFF)).item.category, '무선단말기');
  assert.equal((await img(env, 'id=ec-A1&from=own', JPG, STAFF)).s, 200);
  const r = await send(env, { op: 'import', rows: [{ code: 'A1', name: '카드체크기 K501 (신형)', kind: '공식', owner: '가나정밀', src: 'https://img.example.com/z.png' }] });
  assert.deepEqual([r.changed, r.missing], [1, 2]);
  const a = (await get(env)).items.find((x) => x.code === 'A1');
  assert.deepEqual([a.name, a.category, a.maker, a.photo.kind, a.photoTodo], ['카드체크기 K501 (신형)', '무선단말기', '코세스', '직접 찍음', false]);
});
await t('들여오는 사이 고쳐진 줄은 덮지 않는다', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS });
  const real = env.JOBS_DB.batch; env.JOBS_DB.batch = async (l) => { env.JOBS_DB.batch = real; await send(env, { op: 'save', id: 'ec-A3', patch: { memo: '먼저 고침' } }, STAFF); return real(l); };
  const r = await send(env, { op: 'import', rows: ROWS.map((x) => ({ ...x, name: x.name + '!' })) });
  assert.deepEqual([r.changed, r.conflicts], [3, 1]);
  const a = (await get(env)).items.find((x) => x.code === 'A3'); assert.deepEqual([a.name, a.memo], ['포스용지 79x70', '먼저 고침']);
});
await t('권한과 형식', async () => {
  const env = mk();
  assert.equal((await get(env, '')).s, 401); assert.equal((await send(env, { op: 'import', rows: ROWS }, STAFF)).s, 403);
  assert.equal((await send(env, { op: 'import', rows: ROWS }, ADMIN, 'text/plain')).s, 415); assert.equal((await send(env, { op: 'save', id: 'ec-없음', patch: {} })).s, 404);
  await send(env, { op: 'import', rows: ROWS }); assert.equal((await send(env, { op: 'save', id: 'ec-A1', patch: { category: '아무거나' } })).s, 400);
  assert.equal((await get(env, STAFF)).canImport, false); assert.equal((await get(env, ADMIN)).canImport, true);
});
await t('바뀐 게 없으면 304, 고치면 새로', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS }); const { tag } = await get(env);
  assert.equal((await get(env, STAFF, { 'if-none-match': 'W/' + tag })).s, 304);
  await send(env, { op: 'save', id: 'ec-A1', patch: { memo: 'x' } }); assert.equal((await get(env, STAFF, { 'if-none-match': tag })).s, 200);
});
await t('사진: 파일은 버킷에, 표에는 이름만', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS });
  assert.equal((await img(env, 'id=ec-A2&from=web', JPG, STAFF)).s, 403); assert.equal((await img(env, 'id=ec-A2&from=web', new Uint8Array([1, 2, 3, 4]))).s, 400);
  assert.equal((await img(env, 'id=ec-A2&from=web', JPG, ADMIN, 'text/plain')).s, 415); assert.equal((await img(env, 'id=ec-A1&from=web', JPG)).s, 409);
  const r = await img(env, 'id=ec-A2&from=web', JPG); assert.deepEqual([r.item.photo.kind, r.item.photo.owner, r.item.photo.page, r.item.photoTodo], ['공식', '가나정밀', 'https://maker.example.com/1', false]);
  assert.equal(env.PRODUCT_PHOTOS.m.size, 1); assert.ok(r.item.photo.key.startsWith('products/ec-A2/'));
  const g = await imgGet(env, 'key=' + encodeURIComponent(r.item.photo.key)); assert.equal(g.status, 200); assert.match(g.headers.get('cache-control'), /^private/);
  for (const k of ['files/01ABC', 'products/../files/x.jpg', 'products/a/b/c.jpg']) assert.equal((await imgGet(env, 'key=' + encodeURIComponent(k))).status, 400, k);
  assert.equal((await imgGet(env, 'key=x', '')).status, 401);
});
await t('웹 사진 받기: 옮겨 간 주소도 다시 확인하고, 사진이 아니면 버린다', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS }); const real = globalThis.fetch, seen = [];
  const run = async (f) => { globalThis.fetch = async (u) => { seen.push(u); return f(u); }; try { return await imgGet(env, 'source=ec-A2', ADMIN); } finally { globalThis.fetch = real; } };
  assert.equal((await run(() => new Response(JPG))).headers.get('content-type'), 'image/jpeg');
  assert.equal((await run(() => new Response('<html>'))).status, 502);
  seen.length = 0; assert.equal((await run(() => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }))).status, 502); assert.equal(seen.length, 1);
  assert.equal((await imgGet(env, 'source=ec-A2', STAFF)).status, 403); assert.equal((await imgGet(env, 'source=ec-A1', ADMIN)).status, 404);
});
await t('제조사 공식 사이트 사진만: 판매처나 주인 모르는 사진은 들여오지 않는다', async () => {
  const env = mk(), src = 'https://img.example.com/b.png';
  await send(env, { op: 'import', rows: [{ code: 'B1', name: '가', kind: '판매처', owner: '어느몰', src }, { code: 'B2', name: '나', kind: '공식', src }, { code: 'B3', name: '다', kind: '공식', owner: '가나정밀', src }] });
  assert.deepEqual((await get(env)).items.map((x) => [x.code, x.photoTodo]), [['B1', false], ['B2', false], ['B3', true]]);
  const page = '&page=' + encodeURIComponent('https://maker.example.com/9'), owner = '&owner=' + encodeURIComponent('가나정밀');
  for (const q of ['', page, owner, owner + '&page=' + encodeURIComponent('javascript:alert(1)')]) assert.equal((await img(env, 'id=ec-B1&from=found' + q, JPG, STAFF)).s, 400, q);
  const r = await img(env, 'id=ec-B1&from=found' + owner + page, JPG, STAFF);
  assert.deepEqual([r.item.photo.kind, r.item.photo.owner, r.item.photo.page], ['공식', '가나정밀', 'https://maker.example.com/9']);
  assert.equal((await img(env, 'id=ec-B2&from=own', JPG, STAFF)).item.photo.kind, '직접 찍음'); assert.equal((await img(env, 'id=ec-B1&from=x', JPG, STAFF)).s, 400);
});
await t('제조사 끄기: 그 제조사 사진만 바로 빠지고, 켜면 돌아온다', async () => {
  const env = mk(), f = (o) => ({ kind: '공식', owner: o, src: 'https://img.example.com/c.png' });
  await send(env, { op: 'import', rows: [{ code: 'C1', name: '가', model: 'M1', ...f('가나정밀') }, { code: 'C2', name: '나', model: 'M2', ...f('가나정밀') }, { code: 'C3', name: '다', ...f('다라전자') }, { code: 'C4', name: '라', ...f('가나정밀') }] });
  const web = (id) => img(env, `id=ec-${id}&from=web`, JPG), pics = async () => Object.fromEntries((await get(env)).items.map((x) => [x.code, x.photo ? x.photo.kind : x.photoTodo ? '받을 것' : '없음']));
  for (const c of ['C1', 'C3', 'C4']) await web(c);
  await img(env, 'id=ec-C4&from=own', JPG, STAFF);
  let g = await get(env); assert.deepEqual(g.makers.map((m) => [m.name, m.items, m.state, m.label]), [['가나정밀', 2, 'on', '사용함, 허락은 대표가 처리 중'], ['다라전자', 1, 'on', '사용함, 허락은 대표가 처리 중']]); assert.deepEqual(g.makers[0].models, ['M1', 'M2']);
  const mk1 = (state, e, name = '가나정밀') => send(env, { op: 'maker', name, state }, e);
  assert.equal((await mk1('off', STAFF)).s, 403); assert.equal((await mk1('아무거나')).s, 400); assert.equal((await mk1('constructor')).s, 400); assert.equal((await mk1('off', ADMIN, '없는곳')).s, 404);
  assert.equal((await mk1('off')).makers[0].state, 'off');
  assert.deepEqual(await pics(), { C1: '없음', C2: '없음', C3: '공식', C4: '직접 찍음' });
  // 견적서는 표의 photo 를 바로 읽는다 → 거기에도 남아 있으면 안 된다
  assert.ok(!JSON.parse(env.JOBS_DB.raw.prepare(`SELECT data FROM products WHERE id = 'ec-C1'`).get().data).photo);
  // 꺼 둔 동안에는 다시 들여와도, 직원이 올려도 돌아오지 않는다
  assert.equal((await send(env, { op: 'import', rows: [{ code: 'C1', name: '가', model: 'M1', ...f('가나정밀') }, { code: 'C5', name: '마', ...f('가나정밀') }] })).changed, 0);
  assert.equal((await img(env, 'id=ec-C1&from=found&owner=' + encodeURIComponent('가나정밀') + '&page=https%3A%2F%2Fa.example.com', JPG, STAFF)).s, 409);
  assert.deepEqual(await pics(), { C1: '없음', C2: '없음', C3: '공식', C4: '직접 찍음', C5: '없음' });
  const { tag } = await get(env); await mk1('on'); assert.deepEqual(await pics(), { C1: '공식', C2: '받을 것', C3: '공식', C4: '직접 찍음', C5: '받을 것' });
  g = await get(env, STAFF, { 'if-none-match': tag }); assert.equal(g.s, 200);
  await new Promise((r) => setTimeout(r, 2)); await mk1('ok'); const h = await get(env, STAFF, { 'if-none-match': g.tag }); assert.deepEqual([h.s, h.makers[0].label], [200, '사용함, 허락 받음']);
});
await t('안 쓰는 장비는 지우지 않고 숨기고, 원가와 판매가는 달라고 할 때만', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS });
  let r = await send(env, { op: 'save', id: 'ec-A1', patch: { use: '안 씀', cost: '80,000원', sale: 120000 } }, STAFF);
  assert.deepEqual([r.item.use, r.item.hidden, r.item.cost, r.item.sale], ['안 씀', true, 80000, 120000]);
  const plain = await get(env), priced = await get(env, STAFF, {}, '?prices=1');
  assert.equal(plain.items.length, 3); assert.ok(!/"cost"|"sale"|80000|120000/.test(JSON.stringify(plain.items))); assert.equal(priced.items.find((x) => x.code === 'A1').cost, 80000); assert.notEqual(plain.tag, priced.tag);
  for (const patch of [{ use: '아마' }, { cost: '비쌈' }, { sale: '-5' }]) assert.equal((await send(env, { op: 'save', id: 'ec-A1', patch }, STAFF)).s, 400);
  r = await send(env, { op: 'save', id: 'ec-A1', patch: { use: '사용', cost: '' } }, STAFF); assert.deepEqual([r.item.hidden, r.item.cost], [false, null]);
});
await t('정리표: 빈칸은 덮지 않고, 이카운트 단가는 직원이 적은 가격을 이기지 못한다', async () => {
  const env = mk(), row = (o) => ({ code: 'A1', name: '카드체크기 K501', spec: '신품', ...o }), one = async () => { const x = (await get(env, STAFF, {}, '?prices=1')).items[0]; return [x.use, x.cost, x.sale]; };
  await send(env, { op: 'import', rows: [row({ ecCost: '70000', ecSale: '0' })] }); assert.deepEqual(await one(), ['', 70000, null]);
  await send(env, { op: 'import', rows: [row({ ecCost: '71000' })] }); assert.deepEqual(await one(), ['', 71000, null]);
  await send(env, { op: 'import', rows: [row({ use: '사용', cost: '65,000', sale: '0' })] }); assert.deepEqual(await one(), ['사용', 65000, 0]);
  assert.equal((await send(env, { op: 'import', rows: [row({ use: '', cost: '', sale: '', ecCost: '90000' })] })).same, 1); assert.deepEqual(await one(), ['사용', 65000, 0]);
  const r = await send(env, { op: 'import', rows: [row({ use: '글쎄', cost: '문의' })], dryRun: true }); assert.deepEqual([r.unread, r.same], [2, 1]);
});
await t('직원이 상품 추가: 서버를 넣고 사진을 올리고, 들여오기가 건드리지 않는다', async () => {
  const env = mk(); await send(env, { op: 'import', rows: ROWS });
  const r = await send(env, { op: 'add', item: { name: '서버PC 미들타워', spec: 'i5', category: '', cost: '650000' } }, STAFF);
  assert.deepEqual([r.s, r.item.category, r.item.code, r.item.use, r.item.cost], [200, 'PC', '', '사용', 650000]);
  assert.equal((await send(env, { op: 'add', item: { name: '서버PC  미들타워', spec: 'I5' } }, STAFF)).s, 409); assert.equal((await send(env, { op: 'add', item: { name: ' ' } }, STAFF)).s, 400);
  assert.equal((await send(env, { op: 'add', item: { name: 'x' } }, '')).s, 401);
  assert.equal((await img(env, `id=${r.item.id}&from=own`, JPG, STAFF)).s, 200);
  assert.equal((await send(env, { op: 'save', id: r.item.id, patch: { name: '서버PC 빅타워' } }, STAFF)).item.name, '서버PC 빅타워');
  assert.equal((await send(env, { op: 'save', id: 'ec-A1', patch: { name: '바꿈' } }, STAFF)).item.name, '카드체크기 K501', '이카운트 이름은 여기서 못 바꾼다');
  assert.equal((await send(env, { op: 'import', rows: ROWS, dryRun: true })).missing, 0);
});
await t('이카운트에 없는 상품과 예전 견적 가격: 오래된 값은 표시하고, 직원이 적은 값이 이긴다', async () => {
  const env = mk(), row = (o) => ({ code: 'add-01', name: '핸드스캐너 가나100', spec: '신품', oldSale: '180000', oldAt: '2015-08', oldNote: '견적 3건 평균', ...o });
  const imp = (rows) => send(env, { op: 'import', rows }), one = async (id = 'my-add-01') => (await get(env, STAFF, {}, '?prices=1')).items.find((x) => x.id === id);
  await imp([row(), { code: 'A1', name: '카드체크기 K501', ecSale: '90000', oldSale: '70000', oldAt: '2026-01' }, { code: 'A2', name: '저울', oldSale: '50000', oldAt: '언제' }]);
  let x = await one(); assert.deepEqual([x.code, x.name, x.category, x.cond, x.use, x.cost, x.sale, x.saleFrom], ['', '핸드스캐너 가나100', '스캐너', '신품', '', null, 180000, { at: '2015-08', note: '견적 3건 평균', old: true }]);
  x = await one('ec-A1'); assert.deepEqual([x.sale, x.saleFrom], [90000, null], '이카운트 단가가 먼저'); assert.equal((await one('ec-A2')).saleFrom.old, true, '날짜를 모르면 오래된 값');
  assert.ok(!JSON.stringify((await get(env)).items).includes('saleFrom'), '가격을 달라고 할 때만');
  assert.equal((await imp([row()])).same, 1); assert.equal((await imp([row({ oldSale: '190000', oldAt: '2026-10' })])).changed, 1);
  assert.ok(P.isOld('2023-10', Date.UTC(2026, 10, 1)) && !P.isOld('2023-11', Date.UTC(2026, 10, 1)));
  // 직원이 이름과 가격을 고치면 다시 들여와도 그대로
  await send(env, { op: 'save', id: 'my-add-01', patch: { name: '스캐너 가나100', sale: '200000' } }, STAFF); await imp([row()]);
  x = await one(); assert.deepEqual([x.name, x.sale, x.saleFrom], ['스캐너 가나100', 200000, null]);
  await send(env, { op: 'save', id: 'my-add-01', patch: { sale: '' } }, STAFF); await imp([row()]); assert.equal((await one()).sale, null, '일부러 비운 판매가도 그대로');
  assert.equal((await img(env, 'id=my-add-01&from=own', JPG, STAFF)).s, 200); assert.equal((await send(env, { op: 'import', rows: ROWS, dryRun: true })).missing, 0);
});
await t('찾기', () => {
  const items = [{ id: 1, name: '카드체크기', model: 'KTC-K501', spec: '', maker: '코세스', code: 'A1', category: '카드단말기' }, { id: 2, name: 'K501 어댑터', category: '부품' }, { id: 3, name: '포스용지', category: '용지·소모품' }, { id: 4, name: '숨김 K501', hidden: true, category: '카드단말기' }];
  const o = { equipmentOnly: true, categories: P.CATEGORIES }; const f = (q, x) => searchProducts(items, q, { ...o, ...x }).map((i) => i.id);
  assert.deepEqual(f('k-501'), [2, 1]); assert.deepEqual(f('코세스 k501'), [1]); assert.deepEqual(f('용지'), []); assert.deepEqual(f('용지', { category: '용지·소모품' }), [3]); assert.deepEqual(f('숨김', { includeHidden: true }), [4]);
});
console.log(`\n${n}개 통과`);
