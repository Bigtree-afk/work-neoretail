// 업무 메신저 테스트 — 진짜 SQLite(node:sqlite) + 진짜 스키마. 네트워크·실데이터 안 씀 (이름은 모두 지어낸 것).
//   node scripts/talk/test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../../functions/api/talk.js';
import { onRequestPost as jobsPost } from '../../functions/api/jobs.js';
import { onRequestPost as photoPost } from '../../functions/api/talk/photo.js';
import { onRequestPost as pairPost } from '../../functions/api/auth/pair.js';
import { onRequestPost as okPost } from '../../functions/api/install-ok.js';
import { encrypt, newVapid, okEndpoint, sendPush, vapidHeader } from '../../functions/_shared/webpush.js';
import { notify } from '../../functions/_shared/talk.js';
import { b64urlDecode as unb64, b64urlEncode as b64, verifySession } from '../../functions/_shared/auth.js';
import { d1JobsPost } from '../../functions/_shared/jobs-d1.js';
import * as C from '../../talk/job-rules.js';

globalThis.fetch = async () => { throw new Error('시험 중에는 네트워크를 쓰지 않는다'); };
const root = new URL('../../', import.meta.url);
const schema = readFileSync(new URL('scripts/jobs-d1/schema.sql', root), 'utf8');

// ── 가짜 D1 (batch 는 한 덩어리로) ──
function d1() {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const st = (sql) => {
    let a = [];
    const go = () => { const u = []; const q = sql.replace(/\?(\d+)/g, (_, n) => { u.push(a[n - 1]); return '?'; }); if (u.some((x) => x === undefined)) throw new Error('D1_TYPE_ERROR undefined'); return { results: db.prepare(q).all(...u) }; };
    return { bind(...x) { a = x; return this; }, go, async all() { await 0; return go(); }, async first() { await 0; return go().results[0] || null; }, async run() { await 0; return go(); } };
  };
  return { raw: db, prepare: st, async batch(l) { await 0; db.exec('BEGIN'); try { const r = l.map((s) => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const USERS = { googleClientId: 'x', users: [{ email: 'a@example.com', name: '한바다' }, { email: 'b@example.com', name: '오솔길' }] };
const mk = (o = {}) => ({ JOBS_DB: d1(), JOBS_BACKEND: 'd1', TALK: 'on', SYNC_SECRET: 'x', AUTH_SECRET: 'test-secret', ATTACHMENTS: { m: new Map(), async put(k, v) { this.m.set(k, v); } }, STORES_KV: { get: async (k) => (k === 'whitelist' ? JSON.stringify(USERS) : null) }, ...o });
let seq = 0; const rid = () => 'testrequest' + String(++seq).padStart(5, '0');
const later = [];   // waitUntil 로 미룬 일 (알림)
const waitUntil = (p) => later.push(p);
const send = async (env, body, email = 'a@example.com', type = 'application/json') => {
  const r = await onRequestPost({ env, waitUntil, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/talk', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) }) });
  return { s: r.status, ...(await r.json()) };
};
const get = async (env, q = '', h = {}, email = 'a@example.com') => {
  const r = await onRequestGet({ env, waitUntil, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/api/talk' + q, { headers: h }) });
  return { s: r.status, ...(await r.json()) };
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
      const k = C.kindOf({ type, lineCategory });
      if (k === 'equip') { assert.ok(c === 'supplies' || c === 'as'); assert.ok(type === '장비출고' || lineCategory === 'equip_out'); } else assert.equal(k, c === 'as' || c === 'supplies' ? c : '', type + '|' + lineCategory);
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
await t('최근 업무: 다루는 업무만, 안 끝난 것 먼저', async () => {
  const env = mk(); await d1JobsPost(env, { jobs: [{ id: 'V', type: 'VAN/신규등록', lineCategory: 'van_doc', storeId: 'S1', createdAt: 9 }, { id: 'O', type: 'AS 처리', store: '노을 마트', status: '접수', createdAt: 5 }] });
  const a = (await send(env, AS())).jobs[0], b = (await send(env, AS({ store: { id: 'S2', name: '푸른들' } }))).jobs[0]; await send(env, act(a, 'done', { how: '전화', text: '안내' }));
  const f = await get(env, '?recent=1'); assert.deepEqual(f.jobs.map((j) => j.id), [b.id, 'O', a.id]);
  assert.deepEqual((await get(env, '?storeId=S1&name=' + encodeURIComponent('노을마트'))).jobs.map((j) => j.id), ['O', a.id]);
  assert.deepEqual((await get(env)).me, { email: 'a@example.com', name: '한바다' });
});
await t('스위치가 꺼졌거나 저장소가 KV 면 읽기도 쓰기도 안 함', async () => {
  for (const o of [{ TALK: 'off' }, { TALK: undefined }, { TALK: '' }, { JOBS_BACKEND: 'kv' }, { TALK: 'admin' }]) {
    const env = mk(o); assert.equal((await send(env, AS())).error, 'off'); assert.equal(count(env), 0);
    for (const q of ['', '?recent=1', '?storeId=S1', '?after=0', '?room=as']) { const r = await get(env, q); assert.equal(r.on, false); assert.equal(r.jobs, undefined); }
  }
  assert.match(readFileSync(new URL('wrangler.toml', root), 'utf8'), /^TALK = "(on|off|admin)"$/m);
});
await t('로그인 없이는 안 되고, 다른 형식·이상한 요청은 거절', async () => {
  const env = mk(); assert.equal((await send(env, AS(), null)).s, 401); assert.equal((await get(env, '', {}, null)).s, 401); assert.equal((await send(env, AS(), 'a@example.com', 'text/plain')).s, 415);
  assert.equal((await send(env, AS({ rid: 'x' }))).s, 400); assert.equal((await send(env, AS({ text: '가'.repeat(30000) }))).s, 413); assert.equal(count(env), 0);
});
await t('비밀번호로 보이는 글만 알림', async () => {
  for (const x of ['비번 abcd1234', '비밀번호: 9999xx', 'pw=test1234']) assert.ok(C.looksSecret(x), x);
  for (const x of ['비밀번호를 잊어버리셨대요', '비밀번호 초기화 요청', '영수증이 안 나와요 010-0000-0000']) assert.ok(!C.looksSecret(x), x);
});

// ── 메신저 ──
const say = (o) => ({ op: 'say', rid: rid(), room: 'all', text: '안녕하세요', ...o });
await t('업무를 등록하거나 이어 적으면 방에 글이 함께 남고, 읽으면 안 읽은 수가 줄어듦', async () => {
  const env = mk(); await get(env); const j = (await send(env, AS())).jobs[0]; await send(env, act(j, 'note', { text: '부품 주문' }));
  const b = await get(env, '', {}, 'b@example.com'); assert.equal(b.rooms.find((r) => r.id === 'as').unread, 2); assert.equal((await get(env)).rooms.find((r) => r.id === 'as').unread, 0);
  const s = await get(env, '?after=0', {}, 'b@example.com'); assert.deepEqual(s.msgs.map((m) => [m.kind, m.text, m.mine, m.jobId]), [['job', '영수증이 안 나와요', false, j.id], ['step', '부품 주문', false, j.id]]); assert.equal(s.jobs[0].thread.length, 2);
  await send(env, { op: 'read', room: 'as', id: s.last }, 'b@example.com'); await send(env, { op: 'read', room: 'as', id: 1 }, 'b@example.com');
  assert.equal((await get(env, '', {}, 'b@example.com')).rooms.find((r) => r.id === 'as').unread, 0); assert.equal((await get(env, '?after=' + s.last)).msgs, undefined);
});
await t('글: 두 번 보내도 하나, 비밀번호는 가리고, 내 글만 지울 수 있고, 이메일은 내보내지 않음', async () => {
  const env = mk(), b = say({ text: '와이파이 비밀번호: abcd1234' }), a = await send(env, b), a2 = await send(env, b); assert.deepEqual([a.id, a2.dup], [a2.id, true]);
  const m = (await get(env, '?room=all')).msgs[0]; assert.ok(!/abcd1234/.test(m.text)); assert.ok(!JSON.stringify(m).includes('@'));
  assert.equal((await send(env, { op: 'del', id: a.id }, 'b@example.com')).error, 'not_mine'); assert.ok((await send(env, { op: 'del', id: a.id })).ok); assert.equal((await get(env, '?room=all')).msgs.length, 0);
  assert.equal((await get(env, '?after=0')).msgs.at(-1).kind, 'gone'); assert.equal((await send(env, say({ room: '없는방' }))).s, 400); assert.equal((await send(env, say({ text: ' ' }))).error, 'need_text');
  const j = (await send(env, AS({ text: '비번 qwer1234 로 안 열려요' }))).jobs[0]; assert.ok(!rowOf(env, j.id).data.includes('qwer1234'));
});
await t('개선 요청: 장비·설치 다음 방에 글과 이미지로 올라가고, 업무는 만들지 않음', async () => {
  const env = mk(), rooms = (await get(env)).rooms; assert.deepEqual(rooms.map((r) => r.id), ['all', 'as', 'supplies', 'equip', 'ideas']); assert.equal(rooms.at(-1).name, '메신저 개선 요청');
  const key = 'images/2026/12/' + 'a'.repeat(32) + '.jpg', b = say({ room: 'ideas', text: '[개선 요청] 글자가 작아요', photos: [key] }); await send(env, b); assert.equal((await send(env, b)).dup, true);
  const m = (await get(env, '?room=ideas', {}, 'b@example.com')).msgs; assert.deepEqual(m.map((x) => [x.kind, x.text, x.photos, x.jobId]), [['text', '[개선 요청] 글자가 작아요', [key], '']]);
  assert.equal((await get(env, '', {}, 'b@example.com')).rooms.at(-1).unread, 1); assert.equal(count(env), 0);
});
await t('기존 work 화면에서 등록한 업무도 방에 한 줄만 보임 (켜기 전 것은 안 옴)', async () => {
  const env = mk(), old = { id: 'O1', type: 'AS 처리', storeName: '노을마트', status: '접수', createdAt: 1, thread: [{ threadId: 'a', parentId: null, status: '요청접수', text: '예전' }] };
  await d1JobsPost(env, { jobs: [old] }); await get(env); assert.equal((await get(env, '?after=0')).msgs, undefined);
  await d1JobsPost(env, { jobs: [{ ...old, id: 'N1', createdBy: '오솔길', thread: [{ threadId: 'b', parentId: null, status: '요청접수', text: '새 업무' }] }, { id: 'V1', type: 'VAN/신규등록', lineCategory: 'van_doc', createdAt: 2 }] });
  await Promise.all(Array.from({ length: 5 }, () => get(env, '?after=0'))); const s = await get(env, '?after=0'); assert.deepEqual(s.msgs.map((m) => [m.author, m.text, m.room]), [['오솔길', '새 업무', 'as']]);
  await send(env, AS()); assert.equal((await get(env, '?after=0')).msgs.length, 2);
});
const EQ = (o) => ({ op: 'create', rid: rid(), kind: 'equip', store: S, equip: [{ name: '포스', condition: 'used', qty: '2' }, { name: '영수증 프린터', condition: 'new', qty: 1 }], text: '계산대 옆', sendBy: 'direct', ...o });
const ok = async (env, t, b, o = {}) => { const r = await okPost({ env, waitUntil, request: new Request('https://t.invalid/api/install-ok' + (o.photo ? '?t=' + t : ''), { method: 'POST', headers: { 'content-type': o.photo ? 'image/jpeg' : 'application/json' }, body: o.photo || JSON.stringify({ t, ...b }) }) }); return { s: r.status, ...(await r.json()) }; };
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), shipped = async (env) => { const j = (await send(env, EQ())).jobs[0]; assert.equal((await send(env, act(j, 'ship', { sendBy: 'direct', date: C.kstDay(Date.now()) }))).job.shipHow, '직배'); return j; };
await t('장비 출고 → 설치 확인 요청 → 매장이 누르면 언제 누가 확인했는지 남고 완료', async () => {
  const env = mk(), j0 = (await send(env, EQ())).jobs[0]; assert.equal((await send(env, { op: 'confirm', rid: rid(), jobId: j0.id })).error, 'need_ship');
  const s0 = await shipped(env); assert.equal((await send(env, { op: 'confirm', rid: rid(), jobId: s0.id, to: '12' })).error, 'bad_phone');
  const sent = (await send(env, { op: 'confirm', rid: rid(), jobId: s0.id, to: '010 1234 5678' })).job; assert.equal(sent.installAskedTo, '010-1234-5678'); assert.match(sent.thread.at(-1).text, /요청함 · 010-1234-5678$/);
  assert.deepEqual(['0212345678', '0311234567', '0212345'].map(C.phoneText), ['02-1234-5678', '031-123-4567', '0212345']);
  const j = await shipped(env), c = await send(env, { op: 'confirm', rid: rid(), jobId: j.id }), tk = c.url.split('#')[1]; assert.equal(C.stageOf(c.job), '설치 확인 대기'); assert.match(tk, /^[0-9a-f]{40}$/);
  assert.ok(!JSON.stringify(env.JOBS_DB.raw.prepare('SELECT * FROM talk_confirms').all()).includes(tk));   // 링크 번호는 저장하지 않음
  const v = await ok(env, tk, { op: 'open' }); assert.deepEqual(v, { s: 200, ok: true, store: '노을마트', items: '중고 포스 2대, 신품 영수증 프린터 1대', shipDate: C.kstDay(Date.now()), how: '직배', staff: '한바다', roles: ['사장', '점장', '직원'] });
  assert.equal((await ok(env, tk, { op: 'ok', role: '점장' })).error, 'need_name'); assert.equal((await ok(env, tk, { op: 'ok', name: '김하늘' })).error, 'need_role');
  const ph = await ok(env, tk, {}, { photo: JPG }); assert.ok(C.isPhotoKey(ph.key)); assert.equal((await ok(env, tk, {}, { photo: new Uint8Array([1, 2, 3]) })).error, 'not_photo');
  const tr = await ok(env, tk, { op: 'trouble', name: '김하늘', role: '점장', text: '프린터가 안 켜져요' }); assert.equal(tr.sent, true); assert.equal(C.isDone(JSON.parse(rowOf(env, j.id).data)), false);
  const rs = await Promise.all(Array.from({ length: 4 }, () => ok(env, tk, { op: 'ok', name: '김하늘', role: '점장', photos: [ph.key, 'https://evil.invalid/x.jpg'] }))); assert.ok(rs.every((r) => r.doneBy === '김하늘 점장'));
  const d = JSON.parse(rowOf(env, j.id).data), last = d.thread.filter((e) => e.regStep === 'installed'); assert.equal(last.length, 1); assert.match(last[0].text, /^\d{4}-\d\d-\d\d \d\d:\d\d 김하늘 점장 님이 설치 확인 완료함$/); assert.deepEqual([d.status, d.completedBy, d.installOkBy, last[0].attachments.length], ['완료', '김하늘 점장', '김하늘 점장', 1]);
  assert.equal((await get(env, '?room=equip')).msgs.at(-1).author, '김하늘 점장'); assert.ok((await ok(env, tk, { op: 'open' })).doneAt);
});
await t('설치 확인 링크: 새로 만들면 앞 링크는 못 쓰고, 기간이 지나거나 틀린 번호·꺼진 메신저는 거절', async () => {
  const env = mk(), j = await shipped(env), one = (await send(env, { op: 'confirm', rid: rid(), jobId: j.id })).url.split('#')[1], two = (await send(env, { op: 'confirm', rid: rid(), jobId: j.id })).url.split('#')[1];
  assert.equal((await ok(env, one, { op: 'open' })).error, 'bad_link'); assert.equal((await ok(env, two, { op: 'open' })).s, 200); assert.equal((await ok(env, 'f'.repeat(40), { op: 'open' })).s, 404); assert.equal((await ok(env, "' OR 1=1", { op: 'open' })).s, 404);
  env.JOBS_DB.raw.prepare('UPDATE talk_confirms SET expires = 1').run(); assert.equal((await ok(env, two, { op: 'ok', name: '가', role: '사장' })).error, 'expired');
  env.TALK = 'off'; assert.equal((await ok(env, two, { op: 'open' })).s, 403);
});
await t('직원은 매장 확인을 대신 누를 수 없고, 확인 없이 끝낼 때는 까닭을 적음', async () => {
  const env = mk(), j = await shipped(env); for (const a of ['installed', 'trouble', 'ask']) assert.equal((await send(env, act(j, a, { text: 'x' }))).s, 400);
  assert.equal((await send(env, act(j, 'done'))).error, 'need_text'); assert.equal((await send(env, act(j, 'done', { text: '전화로 확인' }))).job.thread.at(-1).text, '매장 확인 없이 완료 · 전화로 확인');
});
await t('장비 출고: 택배와 직배를 나누고, 직배 일정은 배정받은 사람만 적음', async () => {
  const env = mk(), day = C.kstDay(Date.now() + 2 * 864e5);
  assert.equal((await send(env, EQ({ sendBy: '' }))).error, 'need_how'); assert.equal((await send(env, EQ({ equip: [] }))).error, 'need_item');
  const p = (await send(env, EQ({ sendBy: 'parcel', assignee: '오솔길' }))).jobs[0]; assert.equal(C.whoOf(p), ''); assert.ok(!C.missingOf(p).length); assert.match(p.thread[0].text, /^\[장비 출고 · 택배 발송\]/);
  for (const a of ['assign', 'plan']) assert.equal((await send(env, act(p, a, { assignee: '한바다', date: day }))).s, 400);
  const j = (await send(env, EQ({ equip: [{ category: '프린터', name: '영수증 프린터', model: 'M-1', productId: 'ec-1', qty: '1' }] }))).jobs[0];
  assert.deepEqual(j.equipment[0], { category: '프린터', name: '영수증 프린터', model: 'M-1', condition: '', productId: 'ec-1', qty: 1 }); assert.match(j.thread[0].text, /프린터 영수증 프린터 1대/); assert.deepEqual(C.missingOf(j), ['담당 미정']);
  const g = (await send(env, EQ({ equip: [{ name: '저울', condition: 'used', grade: '상', qty: 1 }, { name: '포스', condition: 'new', grade: '하', qty: 1 }, { name: '스캐너', condition: 'used', grade: 'x', qty: 1 }] }))).jobs[0];
  assert.deepEqual(g.equipment.map((e) => e.grade), ['상', undefined, undefined]); assert.match(g.thread[0].text, /중고\(상\) 저울 1대, 신품 포스 1대, 중고 스캐너 1대/); assert.ok(!C.equipText(g).includes('상'), '매장이 보는 글에는 등급이 없다');
  assert.equal((await send(env, act(j, 'plan', { date: day }))).error, 'need_assignee');
  const a = (await send(env, act(j, 'assign', { assignee: '오솔길' }))).job; assert.deepEqual([C.whoOf(a), C.stageOf(a), C.missingOf(a)[0]], ['오솔길', '담당 정함', '일정 미정']);
  assert.equal((await send(env, act(j, 'plan', { date: day }))).error, 'not_yours');   // 한바다는 담당이 아님
  const mine = (o) => send(env, act(j, 'plan', o), 'b@example.com');
  assert.equal((await mine({ date: C.kstDay(Date.now() - 864e5) })).error, 'past_date'); assert.equal((await mine({ date: day, time: '25:00' })).error, 'need_time'); assert.equal((await mine({})).error, 'need_date');
  const q = (await mine({ date: day, time: '14:00' })).job; assert.deepEqual([q.scheduleDate, q.scheduleTime, C.stageOf(q), C.missingOf(q).length], [day, '14:00', '일정 잡힘', 0]); assert.match(C.planText(q), / 14:00$/);
  const r = (await send(env, act(j, 'assign', { assignee: '한바다' }))).job; assert.deepEqual([r.scheduleDate, C.missingOf(r)[0]], ['', '일정 미정']);   // 담당이 바뀌면 일정을 다시 적는다
  const x = (await send(env, act(j, 'ship', { sendBy: 'parcel', date: C.kstDay(Date.now()) }))).job; assert.deepEqual([x.sendBy, x.shipHow], ['parcel', '택배']);
});
await t('사진: JPEG 만, DB 에는 이름만, 남의 주소는 넣을 수 없음', async () => {
  const env = mk(), up = async (b, email = 'a@example.com', e = env) => { const r = await photoPost({ env: e, data: email ? { nsUser: { email } } : {}, request: new Request('https://t.invalid/', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: b }) }); return { s: r.status, ...(await r.json()) }; };
  const k = (await up(JPG)).key; assert.ok(C.isPhotoKey(k)); assert.ok(env.ATTACHMENTS.m.has(k)); assert.equal((await up(new Uint8Array([60, 115]))).error, 'not_photo'); assert.equal((await up(JPG, null)).s, 401); assert.equal((await up(JPG, 'a@example.com', { ...env, TALK: 'off' })).s, 403);
  const j = (await send(env, AS({ photos: [k, 'files/2026/12/a.exe', '../x'] }))).jobs[0]; assert.deepEqual(j.thread[0].attachments.map((a) => a.url), ['/api/file?key=' + encodeURIComponent(k)]); assert.ok(!rowOf(env, j.id).data.includes('r2.dev'));
  assert.equal((await send(env, act(j, 'note', { photos: [k] }))).job.thread[1].text, '사진 1장'); assert.deepEqual((await get(env, '?room=as')).msgs.map((m) => m.photos), [[k], [k]]);
});
await t('work 에서 맨 끝 업무를 지우고 새로 등록해도 방에 빠지지 않음', async () => {
  const env = mk(), job = (id) => ({ id, type: 'AS 처리', storeName: '노을마트', status: '접수', createdAt: 1, thread: [{ threadId: 't' + id, parentId: null, status: '요청접수', text: id }] });
  await get(env); await d1JobsPost(env, { jobs: [job('N1'), job('N2')] }); await get(env, '?after=0');
  await d1JobsPost(env, { jobTombstones: [{ id: 'N1' }, { id: 'N2' }] }); await d1JobsPost(env, { jobs: [job('N3'), job('N4')] });
  assert.deepEqual((await get(env, '?after=0')).msgs.map((m) => m.text), ['N1', 'N2', 'N3', 'N4']);
  await d1JobsPost(env, { jobs: [{ ...job('N3'), memo: '고침', updatedAt: Date.now() }] }); assert.equal((await get(env, '?after=0')).msgs.length, 4);   // 고친 것은 새 업무가 아님
});
await t('매장이 설치 확인한 뒤 work 화면이 옛 내용으로 덮어도 확인이 되살아남', async () => {
  const env = mk(), save = async (jobs, extra) => { const r = await jobsPost({ env, waitUntil, request: new Request('https://t.invalid/api/jobs', { method: 'POST', body: JSON.stringify({ jobs, ...extra }) }) }); await Promise.all(later.splice(0)); return r.status; };
  const j = await shipped(env), c = await send(env, { op: 'confirm', rid: rid(), jobId: j.id }), tk = c.url.split('#')[1], now = () => JSON.parse(rowOf(env, j.id).data);
  const ph = await ok(env, tk, {}, { photo: JPG }); await ok(env, tk, { op: 'ok', name: '김하늘', role: '점장', text: '잘 돼요', photos: [ph.key] }); const was = now(), entry = (d) => d.thread.find((e) => e.regStep === 'installed');
  assert.equal(await save([{ ...c.job, memo: '옛 화면', updatedAt: Date.now() + 5000 }]), 200);
  const d = now(); assert.equal(C.isDone(d), true); assert.equal(d.memo, '옛 화면'); assert.deepEqual(entry(d), entry(was)); assert.equal(d.installOkAt, was.installOkAt); assert.equal(entry(d).attachments.length, 1);
  assert.equal((await get(env, '?room=equip')).msgs.filter((m) => m.author === '김하늘 점장').length, 1);   // 방의 글은 그대로 하나
  await save([{ ...d, memo: '그 뒤', updatedAt: Date.now() + 9000 }]); assert.equal(now().thread.length, d.thread.length);
  // 직원이 확인 기록을 일부러 지웠으면 그대로 둔다
  await save([{ ...c.job, updatedAt: Date.now() + 20000 }], { threadTombstones: [{ type: 'thread', threadId: entry(d).threadId, jobId: j.id }] }); assert.equal(entry(now()), undefined);
});
await t('휴대폰 연결 번호: 한 번만, 5분, 많이 틀리면 막힘, 명단에서 빠지면 안 됨', async () => {
  const env = mk(), pair = async (code, ip = '192.0.2.1') => { const r = await pairPost({ env, request: new Request('https://t.invalid/', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ code }) }) }); return { s: r.status, c: r.headers.get('set-cookie'), ...(await r.json()) }; };
  const mkCode = async () => (await send(env, { op: 'pair' })).code, c = await mkCode(); assert.match(c, /^[2-9A-HJ-NP-Z]{8}$/); assert.ok(!JSON.stringify(env.JOBS_DB.raw.prepare('SELECT * FROM talk_pair').all()).includes(c));
  const rs = await Promise.all([pair(c.slice(0, 4) + ' ' + c.slice(4).toLowerCase()), pair(c)]); assert.deepEqual(rs.map((r) => r.s).sort(), [200, 401]);
  const ck = /ns_session=([^;]+)/.exec(rs.find((r) => r.s === 200).c); assert.equal((await verifySession(env, ck[1])).email, 'a@example.com'); assert.match(rs.find((r) => r.s === 200).c, /HttpOnly; Secure/);
  const x = await mkCode(); env.JOBS_DB.raw.prepare('UPDATE talk_pair SET expires = 1').run(); assert.equal((await pair(x)).s, 401);
  const g = await mkCode(), kv = env.STORES_KV; env.STORES_KV = { get: async () => JSON.stringify({ users: [] }) }; assert.equal((await pair(g)).s, 401); env.STORES_KV = kv;
  for (let i = 0; i < 40; i++) await pair('AAAA2222'); const h = await mkCode(); assert.equal((await pair(h)).s, 429);
  assert.equal((await pair(h, '192.0.2.2')).s, 200);   // 남이 틀려도 다른 곳의 직원은 로그인된다
  assert.ok(!JSON.stringify(env.JOBS_DB.raw.prepare('SELECT * FROM talk_tries').all()).includes('192.0.2'));
});
await t('명단에서 빠진 직원은 로그인이 남아 있어도 바로 막힘', async () => { const env = mk(); assert.equal((await get(env, '', {}, 'left@example.com')).s, 401); assert.equal((await send(env, say(), 'left@example.com')).s, 401); });

// ── 알림 ──
await t('알림 암호화가 RFC 8291 부록 A 의 값과 같음', async () => {
  const out = await encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { salt: unb64('DGv6ra1nlYgDCS1FRnbzlw'), pub: unb64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'), priv: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' });
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
await t('보내는 쪽 확인(VAPID) 서명이 맞음', async () => {
  const v = await newVapid(), h = await vapidHeader('https://web.push.apple.com/abc', v), [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(h), [a, b, s] = jwt.split('.'), p = unb64(k);
  const key = await crypto.subtle.importKey('raw', p, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(s), new TextEncoder().encode(a + '.' + b)));
  const c = JSON.parse(Buffer.from(unb64(b)).toString()); assert.equal(c.aud, 'https://web.push.apple.com'); assert.ok(c.exp - Date.now() / 1000 < 86400);
});
await t('알림: 쓴 사람 빼고, 끈 방은 빼되 담당은 받고, 지운 기기는 정리, 엉뚱한 주소는 거절', async () => {
  for (const u of ['http://fcm.googleapis.com/x', 'https://evil.invalid/', 'https://fcm.googleapis.com.evil.invalid/', 'https://localhost/', 'https://push.apple.com:8080/']) assert.ok(!okEndpoint(u), u);
  const env = mk(), ks = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, sub = (n, e) => send(env, { op: 'sub', sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + n, keys: ks } }, e);
  await sub('a'); await sub('b1', 'b@example.com'); await sub('b2', 'b@example.com'); assert.equal((await send(env, { op: 'sub', sub: { endpoint: 'https://evil.invalid/', keys: ks } })).s, 400);
  const hit = [], net = async (u, o) => { hit.push(u.split('/').pop()); assert.equal(o.headers['content-encoding'], 'aes128gcm'); return new Response(null, { status: u.endsWith('b2') ? 410 : 201 }); }, o = { room: 'as', from: 'a@example.com', title: 't', body: 'b', tag: 'x', url: '/talk/' };
  assert.equal(await notify(env, 'on', o, net), 1); assert.deepEqual(hit.sort(), ['b1', 'b2']); hit.length = 0;
  await send(env, { op: 'mute', room: 'as', on: true }, 'b@example.com'); assert.equal(await notify(env, 'on', o, net), 0); assert.equal(await notify(env, 'on', { ...o, must: ['b@example.com'] }, net), 1); assert.deepEqual(hit, ['b1']);   // 410 이었던 b2 는 지워짐
  assert.equal(await notify(env, 'admin', { ...o, must: ['b@example.com'] }, net), 0); assert.equal(await sendPush({ endpoint: 'https://evil.invalid/' }, {}, {}, net), 'gone');
});
await Promise.all(later);
console.log(`\n${n}개 통과`);
