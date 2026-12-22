// 업무 등록 창 테스트 — 진짜 SQLite(node:sqlite) + 진짜 스키마. 네트워크·실데이터 안 씀 (이름은 모두 지어낸 것).
//   node scripts/reg/test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../../functions/api/reg.js';
import { d1JobsPost } from '../../functions/_shared/jobs-d1.js';
import * as C from '../../reg/reg-core.js';

const root = new URL('../../', import.meta.url);
const schema = readFileSync(new URL('scripts/jobs-d1/schema.sql', root), 'utf8');

// ── 가짜 D1 (batch 는 한 덩어리로) ──
function d1() {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const st = (sql) => {
    let a = [];
    const go = () => { const u = []; const q = sql.replace(/\?(\d+)/g, (_, n) => { u.push(a[n - 1]); return '?'; }); return { results: db.prepare(q).all(...u) }; };
    return { bind(...x) { a = x; return this; }, go, async all() { await 0; return go(); }, async first() { await 0; return go().results[0] || null; } };
  };
  return { raw: db, prepare: st, async batch(l) { await 0; db.exec('BEGIN'); try { const r = l.map((s) => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const USERS = { googleClientId: 'x', users: [{ email: 'a@example.com', name: '한바다' }, { email: 'b@example.com', name: '오솔길' }] };
const mk = (o = {}) => ({ JOBS_DB: d1(), JOBS_BACKEND: 'd1', REG_WINDOW: 'on', STORES_KV: { get: async (k) => (k === 'whitelist' ? JSON.stringify(USERS) : null) }, ...o });
let seq = 0; const rid = () => 'testrequest' + String(++seq).padStart(5, '0');
const send = async (env, body, email = 'a@example.com', type = 'application/json') => {
  const r = await onRequestPost({ env, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/reg', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) }) });
  return { s: r.status, ...(await r.json()) };
};
const get = async (env, q = '', h = {}, email = 'a@example.com') => {
  const r = await onRequestGet({ env, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/reg' + q, { headers: h }) });
  return { s: r.status, tag: r.headers.get('etag'), ...(r.status === 304 ? {} : await r.json()) };
};
const S = { id: 'S1', name: '노을마트', address: '가상시 바람길 1', bizNo: '' };
const AS = (o) => ({ op: 'create', rid: rid(), kind: 'as', store: S, text: '영수증이 안 나와요', urgency: 'now', ...o });
const SUP = (o) => ({ op: 'create', rid: rid(), kind: 'supplies', store: S, items: [{ type: '소모품/POS용지', qty: '2' }], mode: 'support', ...o });
const act = (j, action, o) => ({ op: 'act', rid: rid(), jobId: j.id, action, ...o });
const rowOf = (env, id) => env.JOBS_DB.raw.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
const count = (env) => env.JOBS_DB.raw.prepare('SELECT count(*) n FROM jobs').get().n;
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

// ── m-core.js 에서 함수만 떼어 와 규칙이 같은지 본다 ──
const core = readFileSync(new URL('m-core.js', root), 'utf8');
const grab = (name) => { const i = core.indexOf('  function ' + name + '('); assert.ok(i >= 0, name); return core.slice(i, core.indexOf('\n  }\n', i) + 5); };
const M = new Function('getStores', 'global', ['_normalizeSearch', '_scoreStore', '_searchStores', '_normalizeStatus', '_threadMigrate', 'classifyJobCategory', '_isJobDone', '_isJobEffectivelyDone'].map(grab).join('\n')
  + '\nfunction _kstNow(){return "2026-12-23 00:00"}\nreturn { _searchStores, classifyJobCategory, _isJobEffectivelyDone };');

await t('매장 검색 결과가 m-core.js 와 같다', async () => {
  const names = ['노을마트', '(주)노을마트', '새노을마트', '노을 할인마트 별빛점', '주식회사 별마루마트', '별마루', '솔바람식자재', '푸른들'];
  const stores = names.map((name, i) => ({ id: 'S' + i, name, address: ['가상시 바람길 ' + i, '별빛군 노을로 2'][i % 2], bizNo: '000-00-0000' + i, ceo: ['김하늘', '한바다'][i % 2], code: 'T' + i, aliases: i === 6 ? ['솔바람마트'] : [] }));
  const m = M(() => stores, {});
  for (const q of ['노을마트', '노을', '별빛 노을', '마트 노을', '김하늘', '00001', '솔바람마트', 'T3', '주식회사 별마루마트', '없는이름', '']) assert.deepEqual(C.searchStores(stores, q).map((s) => s.id), m._searchStores(q).map((s) => s.id), q);
});
await t('업무 구분이 m-core.js 와 같다', async () => {
  const m = M(() => [], {});
  for (const type of ['AS 처리', 'AS/POS', '소모품/POS용지', '소모품/기타', '장비출고', '택배', 'VAN/신규등록', '신규가맹', '폐업', '이동단말기', ''])
    for (const lineCategory of ['', 'pos_as', 'label', 'van_doc', 'open_store', 'churn', 'equip_out']) {
      const c = m.classifyJobCategory({ type, lineCategory });
      assert.equal(C.kindOf({ type, lineCategory }), c === 'as' || c === 'supplies' ? c : '', type + '|' + lineCategory);
    }
});
await t('A/S 등록 → 기존 목록이 읽는 모양으로 저장, 저장한 사람은 로그인 계정', async () => {
  const env = mk(), r = await send(env, AS({ who: '남의이름', createdBy: '남의이름', assignee: '오솔길' }), 'b@example.com');
  const j = r.jobs[0]; assert.equal(r.s, 200); assert.equal(r.dup, false);
  assert.deepEqual([j.category, j.lineCategory, j.storeId, j.status, j.completed, j.createdBy, j.thread[0].author, j.thread[0].status, j.thread[0].parentId], ['as', 'pos_as', 'S1', '접수', false, '오솔길', '오솔길', '요청접수', null]);
  assert.equal(j.asDueDate, C.kstDay(Date.now())); assert.equal(C.stageOf(j), '담당 정함'); assert.equal(M(() => [], {})._isJobEffectivelyDone(j), false);
  assert.equal(rowOf(env, j.id).mtime, j.updatedAt);
});
await t('같은 요청을 동시에 여러 번 보내도 한 건', async () => {
  const env = mk(), b = AS(), rs = await Promise.all(Array.from({ length: 8 }, () => send(env, b)));
  assert.equal(count(env), 1); assert.equal(rs.filter((r) => !r.dup).length, 1); assert.ok(rs.every((r) => r.jobs[0].id === rs[0].jobs[0].id));
});
await t('용지·라벨은 품목 하나가 업무 하나, 수량은 비워 둘 수 있음', async () => {
  const env = mk(), r = await send(env, SUP({ items: [{ type: '소모품/POS용지', qty: '1,200' }, { type: '소모품/가격라벨', qty: '' }], mode: 'postpaid', amount: '55,000' }));
  assert.deepEqual(r.jobs.map((j) => [j.type, j.supplyQty, j.supplyUnit, j.amount, j.shipDate]), [['소모품/POS용지', 1200, '박스', 55000, ''], ['소모품/가격라벨', 0, '롤', 0, '']]);
  assert.deepEqual(C.missingOf(r.jobs[1]), ['수량 확인']); assert.ok(r.jobs[0].thread[0].text.startsWith('[후불] 3" POS용지 1200박스'));
});
await t('매장을 몰라도 등록, 이름과 전화번호가 다 없으면 안 됨', async () => {
  const env = mk(), r = await send(env, AS({ store: { name: '노을인지 놀인지' }, contactPhone: '010-0000-0000' }));
  assert.deepEqual([r.jobs[0].storeId, r.jobs[0].unregistered, C.missingOf(r.jobs[0]).includes('매장 확인')], ['', true, true]);
  assert.equal((await send(env, AS({ store: {} }))).error, 'need_store'); assert.equal((await send(env, AS({ text: ' ' }))).error, 'need_text');
  assert.equal((await send(env, SUP({ mode: '' }))).error, 'need_mode'); assert.equal((await send(env, SUP({ items: [{ type: '소모품/기타', qty: 1 }] }))).error, 'need_item');
  assert.equal(count(env), 1);
});
await t('한 업무에 20명이 동시에 적어도 모두 남음', async () => {
  const env = mk(), j = (await send(env, AS())).jobs[0], bodies = Array.from({ length: 20 }, (_, i) => act(j, 'note', { text: '메모 ' + i }));
  let left = bodies; for (let k = 0; k < 10 && left.length; k++) { const rs = await Promise.all(left.map((b) => send(env, b))); left = left.filter((_, i) => { assert.ok([200, 503].includes(rs[i].s)); return rs[i].s === 503; }); }
  const th = JSON.parse(rowOf(env, j.id).data).thread; assert.equal(new Set(th.map((e) => e.text)).size, 21); assert.equal(th.length, 21);
});
await t('A/S 는 처리 방법과 한 일이 있어야 완료', async () => {
  const env = mk(), j = (await send(env, AS())).jobs[0];
  assert.equal((await send(env, act(j, 'assign', { assignee: '오솔길' }))).job.thread[0].assignee, '오솔길');
  assert.equal((await send(env, act(j, 'done', { text: '교체' }))).error, 'need_how'); assert.equal((await send(env, act(j, 'done', { how: '방문' }))).error, 'need_text');
  const r = await send(env, act(j, 'done', { how: '방문', text: '프린터 교체' }));
  assert.deepEqual([r.job.status, r.job.completed, r.job.completedBy, r.job.thread.at(-1).text], ['완료', true, '한바다', '[방문] 프린터 교체']); assert.ok(r.job.doneAt);
  assert.equal(M(() => [], {})._isJobEffectivelyDone(r.job), true);
  assert.equal((await send(env, act(j, 'note', { text: '또' }))).error, 'already_done');
});
await t('요청이 둘이면 어느 것인지 고르고, 모두 끝나야 완료', async () => {
  const env = mk(), j = { id: 'JOB-T1', type: 'AS 처리', category: 'as', storeId: 'S1', storeName: '노을마트', status: '접수', createdAt: 1, updatedAt: 1, thread: [{ threadId: 'A', parentId: null, status: '요청접수', text: '가' }, { threadId: 'B', parentId: null, status: '요청접수', text: '나' }] };
  await d1JobsPost(env, { jobs: [j] });
  assert.equal((await send(env, act(j, 'done', { how: '전화', text: '됨' }))).error, 'pick_request');
  const r = await send(env, act(j, 'done', { how: '전화', text: '됨', rootId: 'A' })); assert.deepEqual([r.job.status, r.job.completed], ['진행중', false]);
  assert.equal((await send(env, act(j, 'note', { text: 'x', rootId: 'A' }))).error, 'root_closed');
  assert.equal((await send(env, act(j, 'done', { how: '전화', text: '됨' }))).job.status, '완료');   // 하나 남으면 고르지 않아도 됨
});
await t('용지: 선불은 입금 확인 뒤에만, 발송일은 오늘까지, 업체 요청도 완료', async () => {
  const env = mk(), today = C.kstDay(Date.now()), j = (await send(env, SUP({ mode: 'prepaid' }))).jobs[0], done = { shipBy: 'direct', how: '택배', date: today };
  assert.equal((await send(env, act(j, 'done', done))).error, 'need_deposit'); assert.equal((await send(env, act(j, 'deposit'))).job.depositConfirmedBy, '한바다');
  assert.equal(C.stageOf((await send(env, act(j, 'prep'))).job), '발송 준비');
  assert.equal((await send(env, act(j, 'done', { ...done, date: '2999-01-01' }))).error, 'future_date'); assert.equal((await send(env, act(j, 'done', { ...done, date: '2026-02-31' }))).error, 'need_date');
  const r = await send(env, act(j, 'done', done)); assert.deepEqual([r.job.status, r.job.shipDate, r.job.shipHow], ['완료', today, '택배']);
  const k = (await send(env, SUP({ items: [{ type: '소모품/POS용지', qty: '' }] }))).jobs[0];
  assert.equal((await send(env, act(k, 'done', { shipBy: 'vendor', date: today }))).error, 'need_qty');
  const v = await send(env, act(k, 'done', { shipBy: 'vendor', date: today, qty: '3' })); assert.deepEqual([v.job.supplyQty, v.job.shipBy, v.job.completed], [3, 'vendor', true]);
});
await t('다른 화면이 옛 내용으로 덮어도 같은 요청을 다시 보내면 되살아나고, 남아 있으면 그대로', async () => {
  const env = mk(), j = (await send(env, AS())).jobs[0], b = act(j, 'note', { text: '부품 주문함' }); await send(env, b);
  await d1JobsPost(env, { jobs: [{ ...j, memo: '옛 화면에서 고침', updatedAt: Date.now() + 5000 }] });
  assert.equal(JSON.parse(rowOf(env, j.id).data).thread.length, 1);
  const r = await send(env, b); assert.deepEqual([r.dup, r.job.thread.length, r.job.memo], [false, 2, '옛 화면에서 고침']);
  const v = rowOf(env, j.id).version; assert.equal((await send(env, b)).dup, true); assert.equal(rowOf(env, j.id).version, v);
});
await t('PC 시계가 빨라 저장 시각이 앞서 있어도 기록이 밀리지 않음', async () => {
  const env = mk(), ahead = Date.now() + 600e3; await d1JobsPost(env, { jobs: [{ id: 'JOB-T2', type: 'AS 처리', storeId: 'S1', status: '접수', createdAt: 1, updatedAt: ahead, thread: [{ threadId: 'A', parentId: null, status: '요청접수', text: '가' }] }] });
  await send(env, act({ id: 'JOB-T2' }, 'note', { text: '확인' })); assert.equal(rowOf(env, 'JOB-T2').mtime, ahead + 1);
});
await t('삭제한 업무와 기록은 되살아나지 않음', async () => {
  const env = mk(), b = AS(), j = (await send(env, b)).jobs[0], c = act(j, 'note', { text: '지울 메모' }), r = await send(env, c);
  await d1JobsPost(env, { jobs: [], threadTombstones: [{ type: 'thread', threadId: r.job.thread[1].threadId, jobId: j.id }] });
  assert.equal((await send(env, c)).error, 'deleted'); assert.equal(JSON.parse(rowOf(env, j.id).data).thread.length, 1);
  await d1JobsPost(env, { jobs: [], jobTombstones: [{ id: j.id }] });
  assert.equal((await send(env, b)).error, 'deleted'); assert.equal((await send(env, act(j, 'note', { text: 'x' }))).error, 'deleted'); assert.equal(count(env), 0);
});
await t('번호 없는 옛 기록에도 이어 쓸 수 있고 다시 읽어도 번호가 같음', async () => {
  const env = mk(); await d1JobsPost(env, { jobs: [{ id: 'JOB-T3', type: 'AS 처리', storeId: 'S1', status: '진행중', createdAt: 1, thread: [{ ts: '2026-01-01 10:00', status: '접수', text: '가' }, { status: '진행', text: '나' }] }] });
  const r = await send(env, act({ id: 'JOB-T3' }, 'done', { how: '원격', text: '설정 고침' })); assert.equal(r.job.status, '완료'); assert.equal(new Set(r.job.thread.map((e) => e.threadId)).size, 3);
  assert.deepEqual(C.normThread(r.job), r.job.thread);
});
await t('목록: A/S·용지만, 안 끝난 것 먼저, 바뀐 게 없으면 304', async () => {
  const env = mk(); await d1JobsPost(env, { jobs: [{ id: 'V', type: 'VAN/신규등록', lineCategory: 'van_doc', storeId: 'S1', createdAt: 9 }, { id: 'O', type: 'AS 처리', store: '노을 마트', status: '접수', createdAt: 5 }] });
  const a = (await send(env, AS())).jobs[0], b = (await send(env, AS({ store: { id: 'S2', name: '푸른들' } }))).jobs[0]; await send(env, act(a, 'done', { how: '전화', text: '안내' }));
  const f = await get(env, '?feed=1'); assert.deepEqual(f.jobs.map((j) => j.id), [b.id, 'O', a.id]); assert.equal((await get(env, '?feed=1', { 'if-none-match': f.tag })).s, 304);
  assert.deepEqual((await get(env, '?storeId=S1&name=' + encodeURIComponent('노을마트'))).jobs.map((j) => j.id), ['O', a.id]);
  assert.deepEqual((await get(env)).me, { email: 'a@example.com', name: '한바다' });
});
await t('스위치가 꺼졌거나 저장소가 KV 면 읽기도 쓰기도 안 함', async () => {
  for (const o of [{ REG_WINDOW: 'off' }, { REG_WINDOW: undefined }, { REG_WINDOW: '' }, { JOBS_BACKEND: 'kv' }]) {
    const env = mk(o); assert.equal((await send(env, AS())).error, 'off'); assert.equal(count(env), 0);
    for (const q of ['', '?feed=1', '?storeId=S1']) { const r = await get(env, q); assert.equal(r.on, false); assert.equal(r.jobs, undefined); }
  }
  assert.match(readFileSync(new URL('wrangler.toml', root), 'utf8'), /^REG_WINDOW = "(on|off)"$/m);
});
await t('로그인 없이는 안 되고, 다른 형식·이상한 요청은 거절', async () => {
  const env = mk(); assert.equal((await send(env, AS(), null)).s, 401); assert.equal((await get(env, '', {}, null)).s, 401); assert.equal((await send(env, AS(), 'a@example.com', 'text/plain')).s, 415);
  assert.equal((await send(env, AS({ rid: 'x' }))).s, 400); assert.equal((await send(env, AS({ text: '가'.repeat(30000) }))).s, 413); assert.equal(count(env), 0);
});
await t('비밀번호로 보이는 글만 알림', async () => {
  for (const x of ['비번 abcd1234', '비밀번호: 9999xx', 'pw=test1234']) assert.ok(C.looksSecret(x), x);
  for (const x of ['비밀번호를 잊어버리셨대요', '비밀번호 초기화 요청', '영수증이 안 나와요 010-0000-0000']) assert.ok(!C.looksSecret(x), x);
});
console.log(`\n${n}개 통과`);
