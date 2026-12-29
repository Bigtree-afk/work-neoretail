// 업무 메신저 테스트 — 진짜 SQLite(node:sqlite) + 진짜 스키마. 네트워크·실데이터 안 씀 (이름은 모두 지어낸 것).
//   node scripts/talk/test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { onRequestPost as feedPost } from './test-site/line-feed/api.js';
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
import { onRequestGet as docsGet, onRequestPost as docsPost } from '../../functions/api/talk/docs.js';
import * as D from '../../talk/doc-rules.js';
import { onRequestGet as sitesGet, onRequestPost as sitesPost } from '../../functions/api/talk/sites.js';
import * as T from '../../talk/site-rules.js';
import { onRequestPost as quotesPost } from '../../functions/api/quotes.js';
import { feedLine, maskLine, roomFor } from '../../functions/_shared/line-feed.js';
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
    return { bind(...x) { a = x; return this; }, go, async all() { await 0; return go(); }, async first() { await 0; return go().results[0] || null; }, async run() { await 0; const r = go(); return { ...r, meta: { changes: db.prepare('SELECT changes() n').get().n } }; } };
  };
  return { raw: db, prepare: st, async batch(l) { await 0; db.exec('BEGIN'); try { const r = l.map((s) => s.go()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const USERS = { googleClientId: 'x', users: [{ email: 'a@example.com', name: '한바다' }, { email: 'b@example.com', name: '오솔길' }, { email: 'c@example.com', name: '윤슬' }] };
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
await t('AS 는 완료할 때 무상·유상·장비 판매 중에 고르고, 한 일은 비워도 됨', async () => {
  const env = mk(), j = (await send(env, AS())).jobs[0];
  assert.equal((await send(env, act(j, 'assign', { assignee: '오솔길' }))).job.thread[0].assignee, '오솔길');
  for (const o of [{ text: '교체' }, { outcome: 'x' }, { outcome: 'constructor' }]) assert.equal((await send(env, act(j, 'done', o))).error, 'need_outcome');
  const e = (await send(env, AS())).jobs[0], er = await send(env, act(e, 'done', { outcome: 'sale' })); assert.deepEqual([er.job.completed, er.job.asOutcome, er.job.thread.at(-1).text, C.titleOf(er.job)], [true, 'sale', '[고장으로 인한 장비 판매] 처리 완료', 'AS · 고장으로 인한 장비 판매']);
  const r = await send(env, act(j, 'done', { outcome: 'free', how: '방문', text: '프린터 교체' }));
  assert.deepEqual([r.job.status, r.job.completed, r.job.completedBy, r.job.thread.at(-1).text], ['완료', true, '한바다', '[무상 AS · 방문] 프린터 교체']); assert.ok(r.job.doneAt);
  assert.equal(M(() => [], {})._isJobEffectivelyDone(r.job), true);
  assert.equal((await send(env, act(j, 'note', { text: '또' }))).error, 'already_done');
});
await t('요청이 둘이면 어느 것인지 고르고, 모두 끝나야 완료', async () => {
  const env = mk(), j = { id: 'JOB-T1', type: 'AS 처리', category: 'as', storeId: 'S1', storeName: '노을마트', status: '접수', createdAt: 1, updatedAt: 1, thread: [{ threadId: 'A', parentId: null, status: '요청접수', text: '가' }, { threadId: 'B', parentId: null, status: '요청접수', text: '나' }] };
  await d1JobsPost(env, { jobs: [j] });
  assert.equal((await send(env, act(j, 'done', { outcome: 'free', text: '됨' }))).error, 'pick_request');
  const r = await send(env, act(j, 'done', { outcome: 'free', how: '전화', text: '됨', rootId: 'A' })); assert.deepEqual([r.job.status, r.job.completed], ['진행중', false]);
  assert.equal((await send(env, act(j, 'note', { text: 'x', rootId: 'A' }))).error, 'root_closed');
  assert.equal((await send(env, act(j, 'done', { outcome: 'paid' }))).job.status, '완료');   // 하나 남으면 고르지 않아도 됨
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
  const r = await send(env, act({ id: 'JOB-T3' }, 'done', { outcome: 'free', how: '원격', text: '설정 고침' })); assert.equal(r.job.status, '완료'); assert.equal(new Set(r.job.thread.map((e) => e.threadId)).size, 3);
  assert.deepEqual(C.normThread(r.job), r.job.thread);
});
await t('최근 업무: 다루는 업무만, 안 끝난 것 먼저', async () => {
  const env = mk(); await d1JobsPost(env, { jobs: [{ id: 'V', type: 'VAN/신규등록', lineCategory: 'van_doc', storeId: 'S1', createdAt: 9 }, { id: 'O', type: 'AS 처리', store: '노을 마트', status: '접수', createdAt: 5 }] });
  const a = (await send(env, AS())).jobs[0], b = (await send(env, AS({ store: { id: 'S2', name: '푸른들' } }))).jobs[0]; await send(env, act(a, 'done', { outcome: 'free', text: '안내' }));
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
await t('개선 요청: 업무 방 다음 방에 글과 이미지로 올라가고, 업무는 만들지 않음', async () => {
  const env = mk(), rooms = (await get(env)).rooms; assert.deepEqual(rooms.map((r) => r.id), ['all', ...Object.keys(C.BIG), 'ideas']); assert.equal(rooms.at(-1).name, '메신저 개선 요청');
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
  assert.match((await send(env, { op: 'confirm', rid: rid(), jobId: s0.id, qr: true })).job.thread.at(-1).text, /요청함 · 매장에서 QR$/);
  const j = await shipped(env), c = await send(env, { op: 'confirm', rid: rid(), jobId: j.id }), tk = c.url.split('#')[1]; assert.equal(C.stageOf(c.job), '설치 확인 대기'); assert.match(tk, /^[0-9a-f]{40}$/);
  assert.ok(!JSON.stringify(env.JOBS_DB.raw.prepare('SELECT * FROM talk_confirms').all()).includes(tk));   // 링크 번호는 저장하지 않음
  const v = await ok(env, tk, { op: 'open' }); assert.deepEqual(v, { s: 200, ok: true, store: '노을마트', items: '중고 포스 2대, 신품 영수증 프린터 1대', shipDate: C.kstDay(Date.now()), how: '직배', staff: '한바다', roles: ['사장', '점장', '직원'] });
  assert.equal((await ok(env, tk, { op: 'ok', role: '점장' })).error, 'need_name'); assert.equal((await ok(env, tk, { op: 'ok', name: '김하늘' })).error, 'need_role');
  const ph = await ok(env, tk, {}, { photo: JPG }); assert.ok(C.isPhotoKey(ph.key)); assert.equal((await ok(env, tk, {}, { photo: new Uint8Array([1, 2, 3]) })).error, 'not_photo');
  const tr = await ok(env, tk, { op: 'trouble', name: '김하늘', role: '점장', text: '프린터가 안 켜져요' }); assert.equal(tr.sent, true); assert.equal(C.isDone(JSON.parse(rowOf(env, j.id).data)), false);
  const rs = await Promise.all(Array.from({ length: 4 }, () => ok(env, tk, { op: 'ok', name: '김하늘', role: '점장', photos: [ph.key, 'https://evil.invalid/x.jpg'] }))); assert.ok(rs.every((r) => r.doneBy === '김하늘 점장'));
  const d = JSON.parse(rowOf(env, j.id).data), last = d.thread.filter((e) => e.regStep === 'installed'); assert.equal(last.length, 1); assert.match(last[0].text, /^\d{4}-\d\d-\d\d \d\d:\d\d 김하늘 점장 님이 설치 확인 완료함$/); assert.deepEqual([d.status, d.completedBy, d.installOkBy, last[0].attachments.length], ['완료', '김하늘 점장', '김하늘 점장', 1]);
  assert.equal((await get(env, '?room=sale')).msgs.at(-1).author, '김하늘 점장'); assert.ok((await ok(env, tk, { op: 'open' })).doneAt);
});
await t('설치 확인 링크: 새로 만들면 앞 링크는 못 쓰고, 기간이 지나거나 틀린 번호·꺼진 메신저는 거절', async () => {
  const env = mk(), j = await shipped(env), one = (await send(env, { op: 'confirm', rid: rid(), jobId: j.id })).url.split('#')[1], two = (await send(env, { op: 'confirm', rid: rid(), jobId: j.id })).url.split('#')[1];
  assert.equal((await ok(env, one, { op: 'open' })).error, 'bad_link'); assert.equal((await ok(env, two, { op: 'open' })).s, 200); assert.equal((await ok(env, 'f'.repeat(40), { op: 'open' })).s, 404); assert.equal((await ok(env, "' OR 1=1", { op: 'open' })).s, 404);
  env.JOBS_DB.raw.prepare('UPDATE talk_confirms SET expires = 1').run(); assert.equal((await ok(env, two, { op: 'ok', name: '가', role: '사장' })).error, 'expired');
  env.TALK = 'off'; assert.equal((await ok(env, two, { op: 'open' })).s, 403);
});
await t('직원은 매장 확인을 대신 누를 수 없고, 확인 없이 끝내면 그 사실이 남음', async () => {
  const env = mk(), j = await shipped(env); for (const a of ['installed', 'trouble', 'ask']) assert.equal((await send(env, act(j, a, { text: 'x' }))).s, 400);
  const j2 = await shipped(env); assert.equal((await send(env, act(j2, 'done'))).job.thread.at(-1).text, '매장 확인 없이 완료'); assert.equal((await send(env, act(j, 'done', { text: '전화로 확인' }))).job.thread.at(-1).text, '매장 확인 없이 완료 · 전화로 확인');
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
// ── 두 단계 분류, 추가 작업, 장비 바꾸기 (2026-12-24) ──
const NEW = (kind, sub, o) => ({ op: 'create', rid: rid(), kind, sub, store: S, text: '', ...o });
await t('두 단계 분류: 정한 업무와 세부가 모두 있고, work 화면이 아는 구분으로 저장됨', async () => {
  assert.deepEqual(Object.values(C.BIG).map((b) => [b.name, ...Object.values(b.subs).map((x) => x[0])]), [['설치', '신규 상담·계약', '신규 오픈', '포스·프로그램 교체', 'VAN 교체'], ['장비 판매', '추가 구매', '고장과 상관없는 교체 구매'], ['AS'], ['소모품', '포스용지', '단말기용지', '라벨·프라이스텍'],
    ['VAN·가맹', '신규 가맹', '재신고·정보 변경', '이동단말기 개통·해지', '간편결제 신청'], ['종료(폐업·이탈)', '폐업', '계약 해지', '장비 철수'], ['재고조사'], ['매장 지원', '사용 교육', '매출 자료 요청'], ['견적·제안', '견적', '제안']]);
  const env = mk(), core = M(() => [], {}), want = { install: ['new', 'install'], sale: ['supplies', 'sale'], van: ['van', 'van'], close: ['churn', 'close'], support: [null, 'support'] };
  for (const [k, [cat, room]] of Object.entries(want)) for (const sub of Object.keys(C.BIG[k].subs)) {
    const j = (await send(env, NEW(k, sub, { equip: [{ name: '포스', qty: 1 }] }))).jobs[0]; assert.equal(C.kindOf(j), k); assert.equal(C.roomOf(j), room); assert.equal(C.subName(j), C.BIG[k].subs[sub][0]); if (cat) assert.equal(core.classifyJobCategory(j), cat, k + sub);
  }
  assert.equal((await send(env, NEW('install', ''))).error, 'need_sub'); assert.equal((await send(env, NEW('install', 'constructor'))).error, 'need_sub'); assert.equal((await send(env, NEW('sale', 'add'))).error, 'need_item'); assert.equal((await send(env, NEW('approval', ''))).error, 'need_kind');
  const c = (await send(env, NEW('close', 'shut'))).jobs[0]; assert.equal((await send(env, act(c, 'done'))).job.thread.at(-1).text, '완료');
});
await t('모든 업무에 할 일·장비·비용을 적을 수 있고, 선불은 입금 확인 뒤에 완료', async () => {
  const env = mk(), o = { equip: [{ name: '단말기', qty: 2 }], todo: ['remote', 'paper', 'x'], cost: 'prepaid', mode: 'prepaid', amount: '30,000' };
  for (const b of [NEW('van', 'change', o), AS(o), SUP(o), NEW('stock', '', o)]) {
    const j = (await send(env, b)).jobs[0]; assert.deepEqual([j.todo, j.equipment.length, C.costOf(j), j.amount], [['remote', 'paper'], 1, 'prepaid', 30000], b.kind); assert.match(j.thread[0].text, /단말기 2대/);
    assert.equal((await send(env, act(j, 'done', { outcome: 'free', text: 'x' }))).error, 'need_deposit'); await send(env, act(j, 'deposit')); assert.equal((await send(env, act(j, 'done', { outcome: 'free', text: 'x' }))).job.completed, true);
  }
});
await t('추가 작업은 내용이 있어야 하고 업무가 진행 중으로 남음', async () => {
  const env = mk(), j = (await send(env, AS())).jobs[0]; assert.equal((await send(env, act(j, 'more', { text: ' ' }))).error, 'need_text');
  const r = (await send(env, act(j, 'more', { text: '부품 오면 방문' }))).job; assert.deepEqual([r.completed, C.stageOf(r), r.thread.at(-1).text], [false, '추가 작업 필요', '추가 작업 · 부품 오면 방문']);
});
await t('등록 뒤 장비 바꾸기: 앞뒤가 기록에 남고, AS 도 보내는 방법을 고르면 출고와 설치 확인을 씀', async () => {
  const env = mk(), s = (await send(env, NEW('sale', 'add', { todo: ['ship'], sendBy: 'parcel', equip: [{ name: '가 프린터', qty: 1 }] }))).jobs[0];
  const r = (await send(env, act(s, 'equip', { equip: [{ name: '나 프린터', condition: 'new', qty: 2 }], text: '재고 없음' }))).job; assert.equal(r.thread.at(-1).text, '장비 바꿈 · 가 프린터 1대 → 신품 나 프린터 2대 · 재고 없음'); assert.equal(r.equipment[0].name, '나 프린터'); assert.equal((await send(env, act(s, 'equip', { equip: [] }))).error, 'need_item');
  const a = (await send(env, AS())).jobs[0]; assert.equal((await send(env, act(a, 'ship', { sendBy: 'direct', date: C.kstDay(Date.now()) }))).s, 400);
  assert.equal(C.canShip((await send(env, act(a, 'equip', { equip: [{ name: '포스', qty: 1 }], sendBy: 'direct' }))).job), true); await send(env, act(a, 'ship', { sendBy: 'direct', date: C.kstDay(Date.now()) }));
  for (const [j, over] of [[s, true], [a, false]]) { if (over) await send(env, act(j, 'ship', { sendBy: 'parcel', date: C.kstDay(Date.now()) })); const tk = (await send(env, { op: 'confirm', rid: rid(), jobId: j.id })).url.split('#')[1]; assert.equal((await ok(env, tk, { op: 'ok', name: '김하늘', role: '점장' })).s, 200); const d = JSON.parse(rowOf(env, j.id).data); assert.ok(d.installOkAt); assert.equal(C.isDone(d), over); }   // AS 는 결과를 골라야 끝난다
});
await t('견적: 보냄, 만료, 다시 보냄, 계약까지 한 업무로 이어지고 판매·출고 칸은 섞이지 않음', async () => {
  const env = mk(), day = (n) => C.kstDay(Date.now() + n * 864e5), at = (n) => Date.now() + n * 864e5; assert.equal((await send(env, NEW('quote', 'quote'))).error, 'need_text');
  let j = (await send(env, NEW('quote', 'quote', { text: '포스 두 대', equip: [{ name: '포스', qty: 2 }], todo: ['ship'], cost: 'prepaid', amount: '5', sendBy: 'parcel' }))).jobs[0];
  assert.deepEqual([C.stageOf(j), C.canShip(j), C.needsDeposit(j), j.todo, j.cost, C.roomOf(j)], ['접수', false, false, undefined, undefined, 'quote']); assert.equal((await send(env, act(j, 'done'))).error, 'need_outcome');
  for (const [o, e] of [[{ date: day(1) }, 'future_date'], [{ date: '' }, 'need_date'], [{ date: day(0), valid: day(-1) }, 'bad_valid']]) assert.equal((await send(env, act(j, 'sent', o))).error, e);
  j = (await send(env, act(j, 'sent', { date: day(0), amount: '1,200,000' }))).job; assert.deepEqual([C.stageOf(j), j.validUntil, j.quoteAmount, C.isDone(j)], ['보냄', day(15), 1200000, false]); assert.match(j.thread.at(-1).text, /견적 보냄 .*1,200,000원/);
  assert.equal(C.quoteOver(j, at(15)), false); assert.equal(C.quoteOver(j, at(16)), true);
  j = (await send(env, act(j, 'sent', { date: day(-20), valid: day(-1) }))).job; assert.deepEqual([C.stageOf(j), j.quoteAmount], ['만료', 1200000]); assert.match(j.thread.at(-1).text, /다시 보냄/);
  j = (await send(env, act(j, 'equip', { equip: [{ name: '포스', qty: 3 }], sendBy: 'parcel' }))).job; assert.equal(C.canShip(j), false);
  j = (await send(env, act(j, 'done', { outcome: 'won' }))).job; assert.deepEqual([C.stageOf(j), j.completed, C.quoteOver(j), j.thread.at(-1).text], ['계약함', true, false, '계약함']);
  const l = (await send(env, NEW('quote', 'offer', { text: '밴 교체 제안' }))).jobs[0]; assert.equal(C.stageOf((await send(env, act(l, 'done', { outcome: 'lost', text: '비쌈' }))).job), '계약 안 함'); assert.equal((await send(env, act((await send(env, AS())).jobs[0], 'sent', { date: day(0) }))).s, 400);
});
await t('견적서 화면으로 넘기는 내용: 매장, 요청 글, 장비만 주고 전화번호는 빼고, 주소를 적어야 단추가 나옴', async () => {
  const env = mk(), j = (await send(env, NEW('quote', 'quote', { text: '포스 두 대', contactPhone: '010-0000-0000', equip: [{ name: '포스', productId: 'p1', qty: 2 }] }))).jobs[0], a = (await send(env, AS())).jobs[0];
  assert.deepEqual((await get(env, '?quote=' + j.id)).draft, { jobId: j.id, sub: 'quote', storeId: j.storeId, storeName: j.storeName, text: '포스 두 대', quoteId: '', items: [{ productId: 'p1', name: '포스', qty: 2 }] }); assert.equal((await get(env, '?quote=' + a.id)).error, 'bad_request');
  assert.deepEqual((await get(env)).links, {}); assert.deepEqual((await get(mk({ TALK_QUOTE: '/m/quote/', TALK_OFFER: '//evil.example' }))).links, { quote: '/m/quote/' });
});

await t('견적서 화면에서 저장한 견적이 업무에 이어지고, 번호·금액·유효기간은 저장된 견적에서 읽는다', async () => {
  const env = mk({ TALK_QUOTE: '/talk/quote/' }), who = { nsUser: { email: 'a@example.com' } };
  const qpost = async (b) => (await quotesPost({ env, data: who, request: new Request('https://t.invalid/api/quotes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }) })).json();
  const j = (await send(env, NEW('quote', 'quote', { text: '포스 두 대', equip: [{ name: '포스', qty: 2 }] }))).jobs[0];
  const q = await qpost({ op: 'save', quote: { to: { name: S.name }, storeId: S.id, date: C.kstDay(Date.now()), valid: C.validFrom(C.kstDay(Date.now())), from: { name: '예시상사' }, staff: { name: '한바다' }, vat: '별도', items: [{ name: '포스', qty: 2, price: 100000 }] } });
  const link = (o) => send(env, { op: 'quoted', rid: rid(), jobId: j.id, quoteId: q.quote.id, ...o });
  const a = (await link({ amount: 1, quoteNo: '가짜' })).job;
  assert.deepEqual([a.quoteId, a.quoteNo, a.quoteAmount, a.quoteValid], [q.quote.id, q.quote.no, 220000, q.quote.valid]); assert.ok(!a.quoteSentAt && !C.isDone(a));
  assert.equal((await get(env, '?quote=' + j.id)).draft.quoteId, q.quote.id);
  assert.equal((await link()).job.thread.length, a.thread.length);   // 바뀐 것이 없으면 기록을 늘리지 않는다
  assert.equal((await link({ quoteId: 'q-none' })).s, 410);
  assert.notEqual((await send(env, act(j, 'quoted', { quoteId: 'x', amount: 9 }))).s, 200);   // 화면이 금액을 바로 적을 수 없다
  const sent = (await send(env, act(j, 'sent', { date: C.kstDay(Date.now()), valid: q.quote.valid, amount: '220000' }))).job; assert.ok(sent.quoteSentAt); assert.equal(sent.quoteId, q.quote.id);
  assert.equal((await send(env, act(j, 'done', { outcome: 'won' }))).job.quoteOutcome, 'won');
  assert.equal((await link()).s, 409);
  env.TALK_QUOTE = ''; assert.equal((await link()).s, 403);
});
await t('견적 글: "보냈습니다"는 끝난 것이 아니라 보냄으로, 계약했다는 글은 계약함으로 적음', async () => {
  const j = { id: 'x', big: 'quote', sub: 'quote', thread: [] }, now = Date.now(), first = (a, s) => C.reportSteps(j, C.readAi(JSON.stringify(a), [], s), s, now)[0];
  for (const a of [{ t: 'step', act: 'sent' }, { t: 'step', act: 'ship' }, { t: 'done', end: '' }]) assert.equal(first({ big: 'quote', ...a }, '노을마트 견적서 보냈습니다').action, 'sent');
  const w = first({ t: 'done', big: 'quote', end: 'won' }, '노을마트 견적 보낸 것 계약했습니다'); assert.deepEqual([w.action, w.outcome], ['done', 'won']); assert.match(C.aiPrompt([]), /quote\(견적·제안\): quote=견적, offer=제안/);
});
await t('재고조사: 상담, 일정, 조사, 인건비 정산, 수금 순서로 넘어감', async () => {
  const env = mk(); let j = (await send(env, NEW('stock', ''))).jobs[0]; const seen = [C.stageOf(j)]; assert.equal((await send(env, act(j, 'done'))).error, 'need_text');
  for (let i = 0; i < 4; i++) { j = (await send(env, act(j, 'stage'))).job; seen.push(C.stageOf(j)); } assert.deepEqual(seen, ['상담', '일정', '조사', '인건비 정산', '수금']); assert.equal((await send(env, act(j, 'stage'))).error, 'last_stage'); assert.equal((await send(env, act(j, 'done'))).job.completed, true);
});

// ── 등록 안 된 글, AI (답은 지어낸 것) ──
const AI = (answer, o) => { const seen = [], env = mk({ AI_DAILY_NEURONS: '3000', AI: { async run(_, q) { seen.push(q.messages.map((m) => m.content).join('\n')); return { choices: [{ message: { content: typeof answer === 'string' ? answer : JSON.stringify(answer) }, finish_reason: 'stop' }], usage: { neurons: 60 } }; } }, ...o }); return { env, seen }; };
const work = { t: 'work', big: 'supplies', sub: 'pos', store: '노을마트', items: ['pos'], equip: [], todo: ['ship', '__proto__'], cost: 'prepaid', urgent: '', staff: '오솔길' };
await t('등록 안 된 글: 등록하거나 업무 아님을 누를 때까지 세고, 다른 화면에도 바로 바뀜', async () => {
  const env = mk(); await get(env); const a = await send(env, say({ text: '노을마트 용지 3박스 보내 주세요' })), b = await send(env, say({ text: '점심 먹고 올게요' })); await send(env, say({ text: '네' })); await send(env, say({ text: '.' })); await send(env, say({ room: 'ideas', text: '글자가 작아요' }));
  const left = async () => (await get(env)).rooms.find((r) => r.id === 'all').left; assert.equal(await left(), 2); assert.deepEqual((await get(env, '?room=all&left=1')).msgs.map((m) => m.id), [a.id, b.id]);
  const last = (await get(env)).last, un = (await get(env, '', {}, 'b@example.com')).rooms[0].unread; assert.ok((await send(env, { op: 'mark', id: b.id, state: 'chat' }, 'b@example.com')).ok); const j = (await send(env, SUP({ msgId: a.id }))).jobs[0];
  const s = await get(env, '?after=' + last); assert.deepEqual(s.msgs.filter((m) => m.kind === 'mark').map((m) => JSON.parse(m.text)).map((k) => [k.id, k.state, k.jobId || '']), [[b.id, 'chat', ''], [a.id, 'job', j.id]]); assert.equal(s.left.all, undefined); assert.equal(await left(), 0);
  const v = (await get(env, '?room=all')); assert.ok(v.msgs.every((m) => m.kind !== 'mark')); assert.equal(v.msgs[0].mark.jobId, j.id); assert.ok(v.jobs.some((x) => x.id === j.id)); assert.equal((await get(env, '', {}, 'b@example.com')).rooms[0].unread, un);
  assert.equal((await send(env, { op: 'mark', id: a.id, state: 'chat' })).error, 'already'); assert.equal((await send(env, { op: 'mark', id: a.id, state: 'job' })).s, 400);
});
await t('AI: 전화번호는 보내지 않고, 아는 값만 받고, 등록은 확인 요청으로 한 번만', async () => {
  const { env, seen } = AI(work), m = await send(env, say({ text: '노을마트 용지 3박스 선불 010-0000-0000 비번 abcd1234' })), r = await send(env, { op: 'ai', id: m.id }); assert.ok(!/0000|abcd1234/.test(seen[0].split('방] ')[1])); assert.match(seen[0], /3박스/);
  assert.deepEqual(r.read, { t: 'work', kind: 'supplies', sub: 'pos', store: '노을마트', items: ['소모품/POS용지'], equip: [], todo: ['ship'], cost: 'prepaid', urgency: '', assignee: '오솔길' });
  const b = { op: 'create', ai: true, msgId: m.id, rid: 'aimsg000000000001', kind: 'supplies', sub: 'pos', store: S, text: r.text, items: [{ type: '소모품/POS용지', qty: '3' }], mode: 'prepaid', cost: 'prepaid', todo: ['ship'] };
  const rs = await Promise.all([send(env, b), send(env, b)]); assert.equal(count(env), 1); const j = rs[0].jobs[0]; assert.equal(j.supplyQty, 0, '수량은 사람이 적는다'); assert.deepEqual([C.needsCheck(j), C.missingOf(j)], [true, ['확인 요청', '수량 확인', '입금 확인']]);
  assert.equal((await send(env, { ...b, rid: rid() })).error, 'already'); assert.equal((await send(env, { op: 'ai', id: m.id })).error, 'already');
  assert.equal((await send(env, act(j, 'check', { kind: 'supplies', items: [{ type: '소모품/POS용지' }] }))).error, 'need_qty');
  const c = (await send(env, act(j, 'check', { kind: 'supplies', store: { id: 'S2', name: '푸른들' }, items: [{ type: '소모품/단말용지', qty: '3' }], mode: 'postpaid' }), 'b@example.com')).job;
  assert.deepEqual([c.storeId, c.type, c.supplyQty, c.supplyMode, c.checkedBy, C.needsCheck(c), c.unregistered], ['S2', '소모품/단말용지', 3, 'postpaid', '오솔길', false, false]); assert.equal((await send(env, act(j, 'check', { kind: 'supplies' }))).s, 400);
});
await t('AI: 매장과 종류를 모르면 비워 두고 등록, 확인하며 종류를 바꾸면 앞 칸이 지워지고 방도 바뀜', async () => {
  const env = mk(), m = await send(env, say({ text: '포스 하나 보내 주세요' })), b = { op: 'create', ai: true, msgId: m.id, rid: rid(), kind: 'sale', sub: '', store: { name: '' }, text: '포스 하나 보내 주세요', equip: [{ name: '포스' }], todo: ['ship'] };
  const j = (await send(env, b)).jobs[0]; assert.deepEqual(C.missingOf(j), ['매장 확인', '확인 요청', '세부 업무', '보내는 방법', '대수 확인']); assert.equal((await send(env, act(j, 'check', { kind: 'as', text: '포스가 꺼져요' }))).error, 'need_store');
  const c = (await send(env, act(j, 'check', { kind: 'as', store: S, text: '포스가 꺼져요', assignee: '오솔길' }))).job; assert.deepEqual([C.kindOf(c), c.lineCategory, c.sub, c.todo, C.whoOf(c), c.asRequest], ['as', 'pos_as', undefined, undefined, '오솔길', '포스가 꺼져요']); assert.equal(M(() => [], {}).classifyJobCategory(c), 'as'); assert.equal((await get(env, '?room=as')).msgs.length, 1);
  const n = await send(env, say({ text: '고마워요 잘 받았어요' })), k = (await send(env, { ...b, rid: rid(), msgId: n.id })).jobs[0], d = (await send(env, act(k, 'drop'))).job; assert.equal(C.isDone(d), true); assert.equal((await send(env, act(c, 'drop'))).s, 400);
});
await t('AI: 업무가 아니면 표시만 하고, 상한에 닿거나 답이 이상하면 글이 등록 안 됨으로 남음', async () => {
  for (const [ans, state] of [[{ t: 'chat' }, 'chat'], [{ t: 'change', store: '노을마트' }, 'change']]) { const { env } = AI(ans), m = await send(env, say({ text: '노을마트 두 개로 바꿔 주세요' })); await send(env, { op: 'ai', id: m.id }); const k = (await get(env, '?room=all')).msgs[0].mark; assert.equal(k.state, state); assert.equal(((await get(env)).rooms[0].left), state === 'change' ? 1 : 0); assert.equal(count(env), 0); }
  for (const [ans, o, why] of [['모르겠어요', {}, 'unclear'], [{ t: 'work', big: 'constructor' }, {}, 'unclear'], [work, { AI_DAILY_NEURONS: '10' }, 'site_limit'], [work, { AI: undefined }, 'off']]) { const { env } = AI(ans, o), m = await send(env, say({ text: '노을마트 용지 주세요' })), r = await send(env, { op: 'ai', id: m.id }); assert.deepEqual([r.ok, r.reason], [false, why]); assert.equal((await get(env)).rooms[0].left, 1); }
});
await t('AI 가 비용을 이상하게 답하면 글에 적힌 말로 정함', () => { const f = (cost, text) => C.readAi(JSON.stringify({ ...work, cost }), [], text).cost; assert.deepEqual([f('cost', '2박스 무상'), f('', '선불인지 후불인지'), f('postpaid', '무상'), f('cost', '')], ['support', '', 'postpaid', '']); });
await t('글에 적힌 매장 이름은 하나로 뚜렷할 때만 고름', async () => {
  const l = ['노을마트', '노을마트 별빛점', '(주)푸른들', '별마루', '별마루'].map((name, i) => ({ id: 'S' + i, name, aliases: i === 2 ? ['들마트'] : [] })), f = (q) => (C.sureStore(l, q) || {}).id;
  assert.deepEqual(['노을 마트', '별빛점', '푸른들', '들마트', '별마루', '노을', '없는집', ''].map(f), ['S0', 'S1', 'S2', 'S2', undefined, undefined, undefined, undefined]);
});
await t('지역이나 지점을 붙여 쓴 이름도 찾고, 닫은 매장은 빼고, 헷갈리면 비슷한 매장만 보여 줌', () => {
  const l = [['별빛국수(노을지점)(서울 노을동)', '서울시 하늘구'], ['별빛국수 2호점(인천 들동)', '인천시 바다구'], ['X별빛국수 2호점(인천 들동)', '인천시 바다구'], ['사용안함) 푸른들마트(서울 숲동)', '서울시 나무구'], ['푸른들마트(서울 숲동)', '서울시 나무구'], ['한솔식자재마트샘골점(원주 샘골읍)', '원주시 샘골읍'], ['한솔마트(동해 바람동)', '동해시'], ['X하늘마켓 물빛점(서울 물빛동)', '서울시 하늘구'], ['달맞이분식 물빛점(서울 물빛동)', '서울시 하늘구']].map(([name, address], i) => ({ id: 'S' + i, name, address })), f = (q) => (C.sureStore(l, q) || {}).id;
  assert.deepEqual(['별빛국수 노을점', '별빛국수2호점', '푸른들마트', '별빛국수', '샘골 한솔마트', '물빛점', '서울 별빛국수 노을점'].map(f), ['S0', 'S1', 'S4', undefined, undefined, undefined, 'S0']);
  const near = C.nearStores(l, '샘골 한솔마트').map((s) => s.id); assert.ok(near.includes('S5') && near.includes('S6')); assert.ok(!C.nearStores(l, '푸른들마트').some((s) => s.id === 'S3')); assert.deepEqual(C.nearStores(l, '없는집'), []);
});
await t('AI: 매장이 여러 곳인 글은 매장마다 업무 하나씩, 두 번 눌러도 그대로', async () => {
  const { env } = AI({ t: 'work', big: 'close', sub: 'remove', store: ['노을점', '들판점', '샘골점'], todo: ['pickup'] }), m = await send(env, say({ text: '노을점 들판점 샘골점 철수 요청' })), r = await send(env, { op: 'ai', id: m.id }); assert.equal(r.read.store, '노을점'); assert.deepEqual(r.read.stores, ['노을점', '들판점', '샘골점']);
  const b = { op: 'create', ai: true, msgId: m.id, rid: 'aimsg000000000009', kind: 'close', sub: r.read.sub, store: { name: '노을점' }, stores: [{ name: '노을점' }, S, { name: '샘골점' }], text: r.text, todo: r.read.todo }, a = await send(env, b); await send(env, b);
  assert.equal(count(env), 3); assert.deepEqual(a.jobs.map((j) => [j.storeName, j.storeId]), [['노을점', ''], [S.name, S.id], ['샘골점', '']]); assert.equal(new Set(a.jobs.map((j) => j.thread[0].threadId)).size, 3);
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
  assert.equal((await get(env, '?room=sale')).msgs.filter((m) => m.author === '김하늘 점장').length, 1);   // 방의 글은 그대로 하나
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
// ── 보고 글을 업무에 적기 ──
const said = async (ans, make, text, o = {}) => { const { env } = AI(ans), j = (await send(env, make)).jobs[0], m = await send(env, say({ text, ...o })), r = await send(env, { op: 'ai', id: m.id }); return { env, j, m, r, mark: async () => (await get(env, '?room=all')).msgs.find((x) => x.id === m.id).mark, rep: (e) => send(env, { op: 'report', id: m.id, jobId: j.id }, e) }; };
await t('AI 보고: 완료 글이면 업무가 끝나고, 쓴 사람으로 남고, 두 번 적히지 않음', async () => {
  const x = await said({ t: 'done', big: 'as', store: '노을마트' }, AS(), '노을마트 케이블 바꿔서 해결했어요 무상입니다'); assert.deepEqual([x.r.read.kind, x.r.read.outcome, (await x.mark()).state], ['as', 'free', 'pick']); assert.equal((await get(x.env)).rooms[0].left, 1);
  const rs = await Promise.all([x.rep('b@example.com'), x.rep('b@example.com')]); assert.deepEqual(rs.map((r) => r.s).sort(), [200, 409]); const j = JSON.parse(rowOf(x.env, x.j.id).data), e = j.thread.at(-1);
  assert.deepEqual([j.completed, j.status, j.completedBy, j.asOutcome, j.thread.length, e.author, e.ai], [true, '완료', '한바다', 'free', 2, '한바다', true]); assert.match(e.text, /케이블 바꿔서/); assert.equal((await x.mark()).state, 'end'); assert.equal((await get(x.env)).rooms[0].left, 0); assert.equal((await get(x.env, '?room=as')).msgs.length, 1);
  assert.equal((await send(x.env, { op: 'mark', id: x.m.id, state: 'chat' })).error, 'already'); assert.equal((await send(x.env, { op: 'ai', id: x.m.id })).error, 'already');
  const u = await send(x.env, { op: 'undo', id: x.m.id }); assert.deepEqual([u.job.completed, u.job.status, u.job.asOutcome, u.job.completedAt, C.isDone(u.job)], [false, x.j.status, undefined, undefined, false]); assert.equal(await x.mark(), undefined); assert.equal((await get(x.env)).rooms[0].left, 1); assert.equal((await send(x.env, { op: 'undo', id: x.m.id })).s, 410);
  await send(x.env, { op: 'ai', id: x.m.id }); assert.equal((await x.rep()).job.completed, true);
});
await t('AI 보고: 아직 끝낼 수 없으면 기록만 남기고 까닭을 알려 줌', async () => {
  const a = await said({ t: 'done', big: 'as', store: '' }, AS(), '노을마트 처리 완료했습니다'), r = await a.rep(); assert.deepEqual([r.job.completed, r.job.thread.at(-1).text], [false, '노을마트 처리 완료했습니다']); assert.match(r.left, /무상 AS/); const k = await a.mark(); assert.deepEqual([k.state, k.note], ['step', r.left]);
  const b = await said({ t: 'done', big: 'supplies', store: '' }, SUP({ mode: 'prepaid' }), '용지 보냈고 끝났습니다'); assert.match((await b.rep()).left, /입금/);
  const c = await said({ t: 'done', big: 'supplies', store: '', by: 'parcel' }, SUP(), '용지 택배로 보내고 완료'); const d = (await c.rep()).job; assert.deepEqual([d.completed, d.shipHow, d.shipDate], [true, '택배', C.kstDay(Date.now())]);
});
await t('AI 보고: 소모품은 보냈다는 글이면 끝남', async () => {
  const x = await said({ t: 'step', big: 'supplies', store: '', act: 'ship', by: 'parcel' }, SUP(), '용지 택배 발송했습니다'), j = (await x.rep()).job; assert.deepEqual([j.completed, j.shipHow, (await x.mark()).state], [true, '택배', 'end']);
});
await t('AI 보고: 입금·출고·담당·추가 작업은 그 단계로, 맞지 않으면 메모로', async () => {
  const D1 = { op: 'create', kind: 'sale', sub: 'add', store: S, equip: [{ name: '포스', qty: '1' }], sendBy: 'parcel', todo: ['ship'], cost: 'prepaid', mode: 'prepaid' };
  const step = async (a, make, f) => { const x = await said({ t: 'step', store: '', ...a }, make, '보고합니다'); return [f((await x.rep()).job), x]; };
  assert.equal((await step({ act: 'deposit' }, { ...D1, rid: rid() }, (j) => j.depositConfirmedBy))[0], '한바다'); assert.equal((await step({ act: 'ship' }, { ...D1, rid: rid() }, (j) => j.shipHow))[0], '택배'); assert.equal((await step({ act: 'more' }, AS(), C.stageOf))[0], '추가 작업 필요');
  assert.deepEqual((await step({ act: 'deposit' }, AS(), (j) => [j.thread.at(-1).text, j.depositConfirmedBy]))[0], ['보고합니다', undefined]); assert.deepEqual((await step({ act: 'constructor' }, AS(), (j) => [j.thread.at(-1).text, C.stageOf(j)]))[0], ['보고합니다', '처리 중']);
  const [w, x] = await step({ act: 'assign', staff: '오솔길' }, AS({ assignee: '윤슬' }), C.whoOf); assert.equal(w, '오솔길'); assert.equal(C.whoOf((await send(x.env, { op: 'undo', id: x.m.id })).job), '윤슬');
  const [, y] = await step({ act: 'ship' }, { ...D1, rid: rid() }, () => 0); await send(y.env, act(y.j, 'note', { text: '확인' })); await send(y.env, { op: 'confirm', rid: rid(), jobId: y.j.id, to: '' }); assert.equal((await send(y.env, { op: 'undo', id: y.m.id })).error, 'later');
});
await t('AI 보고: 업무가 하나로 뚜렷할 때만 스스로 고르고, 직원 요청으로 AI 표시를 흉내 낼 수 없음', async () => {
  const J = (id, kind, o) => ({ id, type: kind === 'as' ? 'AS 처리' : '소모품/POS용지', ...o }), f = (l, kind = '') => (C.sureJob(l, { kind }) || {}).id, a = J(1, 'as'), b = J(2, 'supplies'), d = J(3, 'as', { completed: true, status: '완료' });
  assert.deepEqual([f([a, b], 'as'), f([a, b]), f([a, d]), f([a, J(4, 'as')], 'as'), f([b], 'as'), f([d]), f([])], [1, undefined, 1, undefined, 2, undefined, undefined]);
  const env = mk(), j = (await send(env, AS())).jobs[0], r = await send(env, act(j, 'note', { text: '가', ai: true, msgId: 1, quiet: true })); assert.equal(r.job.thread.at(-1).ai, undefined); assert.equal((await get(env, '?room=as')).msgs.length, 2); assert.equal((await send(env, act(j, 'undo', { msgId: 1 }))).s, 400); assert.equal((await send(env, { op: 'report', id: 999, jobId: j.id })).s, 410);
});
await t('AI 등록은 다른 사람이 눌러도 글을 쓴 사람이 등록한 것으로 남음', async () => {
  const { env } = AI(work), m = await send(env, say({ text: '노을마트 용지 주세요' })), r = await send(env, SUP({ ai: true, msgId: m.id }), 'b@example.com'); assert.equal(r.jobs[0].createdBy, '한바다'); assert.equal((await get(env, '?room=supplies')).msgs[0].author, '한바다');
});
await t('대화방: 나누기 전 "장비·설치" 방의 글은 설치와 장비 판매로 옮겨지고, 읽은 곳과 알림 끔도 이어짐', async () => {
  const env = mk(), a = (await send(env, NEW('install', 'open'))).jobs[0], b = (await send(env, NEW('sale', 'add', { equip: [{ name: '포스', qty: 1 }] }))).jobs[0], raw = env.JOBS_DB.raw; await send(env, say({ room: 'sale', text: '옛 방에 쓴 글이에요' }));
  raw.exec("UPDATE talk_messages SET room = 'equip'; INSERT INTO talk_reads VALUES ('a@example.com', 'equip', 2); INSERT INTO talk_mute VALUES ('a@example.com', 'equip')");
  const e2 = { ...env, JOBS_DB: { prepare: env.JOBS_DB.prepare, batch: env.JOBS_DB.batch, raw } }, r = await get(e2);   // 서버가 새로 뜬 때
  assert.deepEqual((await get(e2, '?room=install')).msgs.map((m) => m.jobId), [a.id]); assert.deepEqual((await get(e2, '?room=sale')).msgs.map((m) => m.jobId), [b.id, '']);
  assert.deepEqual(r.rooms.filter((x) => x.mute).map((x) => x.id), ['install', 'sale']); assert.equal(raw.prepare("SELECT count(*) n FROM talk_messages WHERE room = 'equip'").get().n, 0);
  assert.deepEqual(raw.prepare('SELECT room, last_id n FROM talk_reads ORDER BY room').all().map((x) => [x.room, x.n]), [['install', 2], ['sale', 2]]);
});
await t('알림 없이 올리기는 테스트 메신저에서만', async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), b64 = (b) => Buffer.from(b).toString('base64url'), old = globalThis.fetch; let n = 0; globalThis.fetch = async () => { n++; return new Response('', { status: 201 }); };
  try {
    for (const [docs, want] of [['sample', 0], ['', 1]]) {
      const env = mk({ TALK_DOCS: docs }); await get(env); env.JOBS_DB.raw.prepare('INSERT INTO talk_push VALUES (?, ?, ?, ?, ?, 1)').run('https://fcm.googleapis.com/x', 'b@example.com', b64(await crypto.subtle.exportKey('raw', k.publicKey)), b64(crypto.getRandomValues(new Uint8Array(16))), 'x');
      n = 0; await send(env, say({ text: '노을마트 확인 부탁드려요', quiet: true })); await Promise.all(later.splice(0)); assert.equal(n, want); await send(env, say({ text: '노을마트 확인 부탁드려요' })); await Promise.all(later.splice(0)); assert.equal(n, want + 1);
    }
  } finally { globalThis.fetch = old; }
});
await t('매장 찾기: 지역을 앞에 붙인 이름도 하나로 뚜렷하면 찾고, 닫은 매장과 비슷한 이름은 고르지 않음', async () => {
  const l = [['가온마트 주식회사(물빛 고운동)', '하늘도 물빛시 1'], ['가온마트(바람 솔동)', '하늘도 바람시 2'], ['X가온마트(물빛 고운동)', '하늘도 물빛시 1'], ['(폐업)달빛마트(물빛 고운동)', '물빛시 3'], ['해님마트(물빛점)(바람 솔동)', '바람시 4'], ['가온마트플러스(강변 들동)', '강변시 5']].map(([name, address], i) => ({ id: String(i + 1), name, address })), f = (x) => (C.sureStore(l, x) || {}).id;
  assert.deepEqual(['물빛 가온마트', '물빛가온마트', '바람 가온마트', '물빛해님마트', '물빛 달빛마트', '강변 가온마트', '하늘도 가온마트', '물빛 솔동 가온마트', '가온마트'].map(f), ['1', '1', '2', '5', undefined, undefined, undefined, undefined, undefined]);
  assert.equal(C.closedStore({ name: 'xylo마트' }), false);
});
// ── 전자결재 (테스트 메신저) ──
const docs = async (env, body, email = 'a@example.com') => {
  const c = { env, waitUntil, data: { nsUser: { email } }, request: new Request('https://t.invalid/api/talk/docs', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) };
  const r = await (body ? docsPost : docsGet)(c); return { s: r.status, ...(await r.json()) };
};
const PAY = (o) => ({ op: 'new', rid: rid(), type: 'pay', fields: { method: '법인카드', amount: '1,254,000', date: '2026-12-28', account: '110-123-456789', body: '공구 구입' }, line: ['오솔길'], ...o }), dk = () => mk({ TALK_DOCS: 'sample' }), oneDoc = (r, id) => r.docs.find((d) => d.id === id);
await t('결재: 켜지 않으면 메뉴도 자료도 없음', async () => {
  const env = mk(); assert.equal((await get(env)).docs, undefined); assert.equal((await docs(env)).s, 403); assert.equal((await docs(env, PAY())).s, 403);
  assert.equal(env.JOBS_DB.raw.prepare(`SELECT count(*) n FROM sqlite_master WHERE name LIKE 'talk_doc%'`).get().n, 0);
});
await t('결재: 예시가 직원마다 한 번만, 다섯 종류 모두, 되돌려도 직접 올린 것은 그대로', async () => {
  const env = dk(), [h] = await Promise.all([get(env), get(env)]); assert.equal(h.docs, 3);
  const l = await docs(env); assert.equal(l.docs.length, 8); assert.deepEqual(new Set(l.docs.map((d) => d.type)), new Set(Object.keys(D.DOCS))); assert.deepEqual([...new Set(l.docs.map((d) => d.role))].sort(), ['cc', 'line', 'mine']);
  assert.ok(!JSON.stringify(l).includes('@')); assert.equal((await docs(env, null, 'b@example.com')).docs.length, 8);
  const mine = await docs(env, PAY()); for (const d of l.docs.filter((x) => x.turn)) await docs(env, { op: 'ok', rid: rid(), id: d.id });
  assert.equal((await docs(env)).turn, 0); const r = await docs(env, { op: 'reset', rid: rid() }); assert.deepEqual([r.turn, r.docs.length], [3, 9]); assert.ok(oneDoc(r, mine.id)); assert.equal((await docs(env, null, 'b@example.com')).docs.length, 9);
});
await t('결재: 올리기 → 승인, 남은 못 보고, 두 번 눌러도 한 번, 방에는 내용이 안 남음', async () => {
  const env = dk(), last = (await get(env)).last, b = PAY(), r = await docs(env, b), d = oneDoc(r, r.id); assert.deepEqual([d.title, d.fields.amount, d.fields.account, d.role, d.status], ['지출결의 · 공구 구입', 1254000, '110-123-456789', 'mine', 'wait']);
  assert.equal((await docs(env, b)).dup, true); assert.equal(oneDoc(await docs(env, null, 'c@example.com'), r.id), undefined);
  assert.equal((await docs(env, { op: 'ok', rid: rid(), id: r.id })).error, 'not_turn'); assert.equal((await docs(env, { op: 'ok', rid: rid(), id: r.id }, 'c@example.com')).s, 404); assert.equal((await docs(env, { op: 'recall', rid: rid(), id: r.id }, 'b@example.com')).error, 'not_mine');
  const n = await get(env, '?after=' + last, {}, 'b@example.com'); assert.equal(n.docs, 1); assert.ok(!JSON.stringify(n).includes('공구')); assert.deepEqual(Object.values(n.unread), []);
  const ok = { op: 'ok', rid: rid(), id: r.id, text: '확인' }, two = await Promise.all([docs(env, ok, 'b@example.com'), docs(env, ok, 'b@example.com')]); assert.ok(two.every((x) => x.s === 200));
  const e = oneDoc(await docs(env), r.id); assert.deepEqual([e.status, e.history.map((h) => h.act + (h.text || ''))], ['ok', ['올림', '승인확인']]); assert.equal((await docs(env, { op: 'recall', rid: rid(), id: r.id })).error, 'closed');
  assert.equal(count(env), 0);   // 업무로는 만들지 않는다
});
await t('결재: 순서대로 결재, 반려·회수 뒤 고쳐서 다시, 참조는 끝난 뒤에만', async () => {
  const env = dk(), c = 'c@example.com', B = 'b@example.com', r = await docs(env, PAY({ line: ['오솔길', '윤슬'] })), see = async (e) => oneDoc(await docs(env, null, e), r.id);
  assert.equal((await docs(env, { op: 'ok', rid: rid(), id: r.id }, c)).error, 'not_turn'); await docs(env, { op: 'ok', rid: rid(), id: r.id }, B); assert.deepEqual([(await see(B)).turn, (await see(c)).turn], [false, true]);
  await docs(env, { op: 'no', rid: rid(), id: r.id, text: '금액 확인' }, c); assert.equal((await see('a@example.com')).status, 'rej'); assert.equal((await docs(env, { ...PAY({ line: ['윤슬'] }), op: 'again', id: r.id }, B)).error, 'not_mine');
  await docs(env, { ...PAY({ line: ['윤슬'], cc: ['오솔길', '윤슬'] }), op: 'again', id: r.id }); assert.equal(await see(B), undefined); assert.equal((await see(c)).turn, true);
  await docs(env, { op: 'recall', rid: rid(), id: r.id }); assert.equal((await docs(env, { op: 'ok', rid: rid(), id: r.id }, c)).error, 'not_turn');
  await docs(env, { ...PAY({ line: ['윤슬'], cc: ['오솔길'] }), op: 'again', id: r.id }); await docs(env, { op: 'ok', rid: rid(), id: r.id }, c); assert.deepEqual([(await see(B)).role, (await see(B)).cc], ['cc', ['오솔길']]);
});
await t('결재: 빠지거나 틀린 칸은 알려 주고, 반차는 0.5일', async () => {
  const env = dk(), bad = async (o) => (await docs(env, PAY(o))).error, L = (f) => ({ type: 'leave', fields: { kind: '연차', from: '2026-12-28', to: '2026-12-29', days: '2', ...f } });
  assert.deepEqual([await bad({ type: 'constructor' }), await bad({ line: [] }), await bad({ line: ['한바다'] }), await bad({ line: ['없는이'] }), await bad({ type: 'gen', fields: { body: '가' } }), await bad({ fields: { method: '법인카드', amount: '0' } }), await bad(L({ to: '2026-12-01' })), await bad(L({ from: '2026-02-31' })), await bad(L({ days: '0.3' }))],
    ['need_type', 'need_line', 'need_line', 'bad_person', 'need_title', 'need_field', 'bad_field', 'bad_field', 'bad_field']);
  const r = await docs(env, PAY(L({ kind: '반차(오전)', to: '', days: '' }))), h = await docs(env, PAY(L({ kind: '반차(오전)', to: '2026-12-28', days: '3' }))); assert.equal(r.error, undefined); assert.equal(oneDoc(h, h.id).fields.days, 0.5);
  assert.equal(D.daysOf('연차', '2026-12-25', '2026-12-28'), 2); assert.equal(D.daysOf('연차', '2026-12-28', ''), '');
});
await t('결재 알림은 정해진 사람에게만', async () => {
  const env = dk(), ks = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, hit = [];
  for (const e of ['a', 'b', 'c']) await send(env, { op: 'sub', sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + e, keys: ks } }, e + '@example.com');
  await notify(env, 'on', { room: 'docs', from: 'a@example.com', only: ['b@example.com'], title: 't', body: 'b', tag: 'x', url: '/talk/' }, async (u) => { hit.push(u.split('/').pop()); return new Response(null, { status: 201 }); }); assert.deepEqual(hit, ['b']);
});
// ── 매장 등록 (사업자번호와 매장은 모두 지어낸 것) ──
const KEY = (c) => 'images/2026/12/' + c.repeat(32) + '.jpg', BIZ = ['1234567891', '9876543217'].map((b) => { for (let i = 0; i < 10; i++) if (T.bizOk(b.slice(0, 9) + i)) return b.slice(0, 9) + i; });
const sk = (answer = {}) => { const seen = []; return { seen, ...mk({ TALK_SITES: 'sample', AI_DAILY_NEURONS: '3000', AI: { async run(m, q) { seen.push(q); return { choices: [{ message: { content: JSON.stringify(typeof answer === 'function' ? answer(seen.length) : answer) } }], usage: { neurons: 120 } }; } }, ATTACHMENTS: { async put() {}, async get() { return { arrayBuffer: async () => new Uint8Array([255, 216, 255, 1]).buffer }; } } }) }; };
const sites = async (env, body, q = '', email = 'a@example.com') => { const r = await (body ? sitesPost : sitesGet)({ env, waitUntil, data: { nsUser: { email } }, request: new Request('https://t.invalid/api/talk/sites' + q, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }); return { s: r.status, ...(await r.json()) }; };
const CERT = { cert: true, biz_no: T.fmtBiz(BIZ[0]), biz_name: '노을유통', owner_name: '김하늘', address: '가상시 바람길 1', kind: '소매 / 식료품' };
const NEWS = (o) => ({ op: 'add', rid: rid(), biz_no: BIZ[0], biz_name: '노을유통', ...o });

await t('매장 등록: 사업자번호로 찾고, 없으면 등록하고, 지점은 지점명으로 나눈다', async () => {
  const env = sk(); assert.equal((await sites(mk(), { op: 'find', biz_no: BIZ[0] })).error, 'off');
  assert.equal((await sites(env, { op: 'find', biz_no: '1234567890' })).error, 'biz_no'); assert.deepEqual((await sites(env, { op: 'find', biz_no: T.fmtBiz(BIZ[0]) })).sites, []);
  const b = NEWS({ sign_name: '노을마트', branch_name: '별빛점', owner_phone: '010-0000-0001', aliases: '노을, 별빛노을' }), two = await Promise.all([sites(env, b), sites(env, b)]);
  assert.deepEqual([two[0].site.id, two[0].site.name, two[0].site.aliases, two[0].site.owner_phone], [two[1].site.id, '노을마트 별빛점', ['노을', '별빛노을'], '01000000001']);
  assert.equal((await sites(env, NEWS({ branch_name: '별빛점' }))).error, 'exists'); assert.equal((await sites(env, NEWS({ branch_name: '바람점' }))).s, 200); assert.equal((await sites(env, { op: 'find', biz_no: BIZ[0] })).sites.length, 2);
  for (const [o, e] of [[{ biz_no: '' }, 'biz_no'], [{ biz_name: ' ' }, 'biz_name'], [{ owner_phone: '02-000-0000' }, 'owner_phone'], [{ email: '메일' }, 'email']]) assert.equal((await sites(env, NEWS(o))).error, e);
  assert.equal((await sites(env, null)).sites[1].name, '노을마트 별빛점');
});
await t('매장 정보: 사람이 적은 값이 우선이고, 바뀐 기록과 남은 정보를 보여 준다', async () => {
  const env = sk(), s = (await sites(env, NEWS())).site; assert.deepEqual(s.lacks, ['대표자', '주소', '전화번호', '이메일', '사업자등록증', 'TID']);
  env.JOBS_DB.raw.prepare('INSERT INTO talk_site_vans VALUES (?, ?, ?, ?)').run('1600000001', BIZ[0], 'KOCES_개인', 'POS0000001');
  const r = await sites(env, { op: 'put', id: s.id, email: 'A@example.com', address: '가상시 1' }, '', 'b@example.com'); assert.deepEqual([r.site.email, r.site.vans[0].tid, r.site.lacks], ['a@example.com', '1600000001', ['대표자', '전화번호', '사업자등록증']]);
  assert.deepEqual([r.site.log.at(-1).by, r.site.log.at(-1).set.address], ['오솔길', ['', '가상시 1']]);
  const m = T.mergeSite({ address: '가상시 1', owner_name: '' }, { address: '가상시 2', owner_name: '김하늘' }, { auto: true, via: '등록증', by: 'x', now: 1 }); assert.deepEqual([m.site.address, m.site.owner_name, m.differ[0].now], ['가상시 1', '김하늘', '가상시 2']);
});
await t('대화방의 사업자등록증: 읽어서 등록하고, 다시 올리면 빈칸만 채운다', async () => {
  const env = sk((i) => (i < 3 ? CERT : { ...CERT, address: '다른시 2' })), say = async (k) => (await send(env, { op: 'say', rid: rid(), room: 'all', text: '사업자등록증', photos: [KEY(k)] })).id, a = await say('a'), b = await say('b');
  const r = await sites(env, { op: 'msg', id: a, key: KEY('a') }); assert.deepEqual([r.site.name, r.site.check, r.site.createdBy, r.site.cert], ['노을유통', true, '한바다', KEY('a')]);
  const q = env.seen[0].messages; assert.match(q[1].content[0].image_url.url, /^data:image\/jpeg;base64,\/9j\/AQ==$|^data:image\/jpeg;base64,/); assert.match(q[0].content, /생년월일/);
  await sites(env, { op: 'msg', id: a, key: KEY('a') }); assert.equal((await sites(env, null)).sites.length, 1);
  const d = await sites(env, { op: 'msg', id: b, key: KEY('b') }, '', 'b@example.com'); assert.deepEqual([d.site.address, d.differ[0].k, d.site.cert], ['가상시 바람길 1', 'address', KEY('a')]);
  const l = (await get(env, '?room=all')).msgs; assert.deepEqual(l.map((m) => [m.sites[0].name, m.sites[0].fresh]), [['노을유통', true], ['노을유통', false]]);
  assert.equal((await sites(env, { op: 'put', id: r.site.id })).site.check, undefined); assert.equal((await sites(env, { op: 'msg', id: a, key: KEY('c') })).error, 'bad_request');
});
await t('등록증을 덜 읽었으면 사람에게 맡기고, 주민번호는 버린다', async () => {
  const bad = sk({ ...CERT, biz_no: '123-45-00000' }), id = (await send(bad, { op: 'say', rid: rid(), room: 'all', text: '등록증', photos: [KEY('a')] })).id, r = await sites(bad, { op: 'msg', id, key: KEY('a') }); assert.ok(r.bad); assert.equal((await sites(bad, null)).sites.length, 0);
  assert.equal((await sites(sk({ cert: false }), { op: 'read', key: KEY('a') })).error, 'not_cert'); assert.equal((await sites(bad, { op: 'read', key: '../x' })).error, 'bad_request');
  assert.equal(T.readCert(JSON.stringify({ ...CERT, owner_name: '김하늘 000000-0000000' })).fields.owner_name, '김하늘'); assert.equal(T.readCert('음'), null);
  assert.deepEqual(['사업자등록증', '신규 매장 사업자 등록증입니다.', '사업자등록증 첨부, 포스 2대 설치 부탁'].map(T.onlyCert), [true, true, false]);
});
await t('LINE 글: 가리고 넣고, 직원 이름과 방을 맞추고, 두 번 넣지 않고, 알림 없이 AI 가 등록한다', async () => {
  const { env, seen } = AI(work, { TALK_DOCS: 'sample' }), now = Date.now(); await get(env);
  await env.JOBS_DB.prepare(`INSERT INTO talk_state (k, v) VALUES ('line_rooms', '{"R1":"장비출고"}')`).run();
  const it = (id, o) => ({ id, ts: now - 5000, room: 'R1', sender: '한바다', text: '노을마트 용지 3박스 010-1234-5678 비번 abcd1234', ...o });
  const items = [it('a', { ts: now - 9e6 }), it('b'), it('c', { ts: now - 4000, sender: '바깥회사 오솔길차장', text: '네', room: 'R9' }), it('d', { ts: now - 3000, sender: '모르는이', text: ' ' })];
  const pushed = later.length, r = await feedLine(env, items, { from: now - 6e4 }, now); assert.deepEqual([r.added, r.done.map((x) => x[1]), r.state.seen, r.state.wait], [2, ['ok', 'chat'], ['b', 'c', 'd'], []]);
  const m = (await get(env, '?room=sale')).msgs[0], c = (await get(env, '?room=all')).msgs[0]; assert.deepEqual([m.text, m.author, m.mine, m.line, m.at, m.mark.state], ['노을마트 용지 3박스 (전화번호 가림) 비번 [가림]', '한바다', true, true, now - 5000, 'job']); assert.deepEqual([c.author, c.mark.state], ['오솔길', 'chat']);
  const j = JSON.parse(rowOf(env, m.mark.jobId).data); assert.deepEqual([j.createdBy, j.supplyQty, C.needsCheck(j)], ['한바다', 0, true]); assert.ok(!/5678|abcd1234/.test(seen.join() + JSON.stringify(j))); assert.equal(later.length, pushed);
  const again = await feedLine(env, items, r.state, now); assert.deepEqual([again.added, again.done, count(env)], [0, [], 1]); const lost = await feedLine(env, items, { from: now - 6e4 }, now); assert.deepEqual([lost.added, lost.done, count(env)], [0, [], 1], '기록을 잃어도 두 번 들어가지 않는다');
  await env.JOBS_DB.prepare(`DELETE FROM talk_marks WHERE msg_id = ?1`).bind(c.id).run(); assert.deepEqual((await feedLine(env, items, { from: now - 6e4 }, now)).done, [[c.id, 'chat']], '넣기만 하고 끊긴 글은 이어 읽는다');
  const call = (key, body = { items, state: { from: now - 6e4 } }) => feedPost({ env, request: new Request('https://t.invalid/api/line-feed', { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: JSON.stringify(body) }) });
  assert.equal((await call('k'.repeat(40))).status, 403, '열쇠가 없으면 닫혀 있다'); await env.JOBS_DB.prepare(`INSERT INTO talk_state (k, v) VALUES ('line_key', ?1)`).bind(createHash('sha256').update('line:' + 'k'.repeat(40)).digest('hex')).run();
  assert.equal((await call('x'.repeat(40))).status, 403); const ok2 = await call('k'.repeat(40)); assert.deepEqual([ok2.status, (await ok2.json()).added], [200, 0]);
});
await t('LINE 글: 한도에 닿으면 기다렸다가 이어 읽고, 매장이 뚜렷한 완료 글은 그 업무를 끝낸다', async () => {
  const { env } = AI({ t: 'done', big: 'as', store: '노을마트', end: 'free' }, { AI_DAILY_NEURONS: '10' }), now = Date.now(), items = [{ id: 'x', ts: now, room: 'R', sender: '오솔길', text: '노을마트 프린터 교체함 무상' }];
  const put = env.STORES_KV.get; env.STORES_KV.get = async (k, o) => (k === 'stores' ? JSON.stringify([{ id: S.id, storeName: S.name }]) : put.call(env.STORES_KV, k, o));
  const j = (await send(env, AS())).jobs[0], r = await feedLine(env, items, { from: now - 1000 }, now); assert.deepEqual([r.stop, r.state.wait.length, r.state.wait[0][2]], ['site_limit', 1, 0]);
  env.AI_DAILY_NEURONS = '3000'; const b = await feedLine(env, items, r.state, now); assert.deepEqual([b.added, b.state.wait], [0, []]); const d = JSON.parse(rowOf(env, j.id).data); assert.ok(C.isDone(d)); assert.equal(d.completedBy, '오솔길');
});
await t('LINE 글: 등록한 적 없는 일의 진행 글은 새로 등록하고, 진행 중인 업무가 여럿이거나 매장이 없으면 사람이 고른다', async () => {
  for (const [kind, store, jobs, state] of [['sale', '노을마트', 0, 'job'], ['supplies', '모르는마트', 0, 'job'], ['van', '노을마트', 0, 'job'], ['sale', '', 0, 'pick'], ['as', '노을마트', 2, 'pick'], ['as', '노을마트', 1, 'step']]) {
    const { env } = AI({ t: 'step', big: kind, store, act: 'more' }), now = Date.now(), put = env.STORES_KV.get; env.STORES_KV.get = async (k, o) => (k === 'stores' ? JSON.stringify([{ id: S.id, storeName: S.name }]) : put.call(env.STORES_KV, k, o));
    for (let i = 0; i < jobs; i++) await send(env, AS()); const r = await feedLine(env, [{ id: 'x', ts: now, room: 'R', sender: '오솔길', text: store + ' 본체 1대 출고완료' }], { from: now - 1000 }, now);
    const m = (await get(env, '?room=all')).msgs.find((x) => x.line); assert.deepEqual([r.state.wait.length, m.mark && m.mark.state, count(env)], [0, state, jobs + (state === 'job' ? 1 : 0)], kind + store + jobs);
    if (state === 'job') { const j = JSON.parse(rowOf(env, m.mark.jobId).data); assert.deepEqual([C.kindOf(j), j.storeId, C.needsCheck(j)], [kind, store === S.name ? S.id : '', true]); }
  }
});
await t('LINE 글: 매장이 여러 곳인 완료 글은 매장마다 적고 함께 되돌리며, 승인 확인 부탁은 업무로 만들지 않는다', async () => {
  const S2 = { id: 'S-two', name: '들판마트' }, both = JSON.stringify([S, S2].map((x) => ({ id: x.id, storeName: x.name })));
  const { env } = AI({ t: 'done', big: 'as', store: [S.name, S2.name, '모르는마트'], end: 'free' }), now = Date.now(), put = env.STORES_KV.get; env.STORES_KV.get = async (k, o) => (k === 'stores' ? both : put.call(env.STORES_KV, k, o));
  const a = (await send(env, AS())).jobs[0], b = (await send(env, { ...AS(), rid: 'twostorejob0001', store: S2 })).jobs[0], done = () => [a, b].map((j) => C.isDone(JSON.parse(rowOf(env, j.id).data)));
  await feedLine(env, [{ id: 'x', ts: now, room: 'R', sender: '오솔길', text: S.name + '\n' + S2.name + '\n모르는마트\n처리 완료' }], { from: now - 1000 }, now);
  const m = (await get(env, '?room=all')).msgs.find((x) => x.line); assert.deepEqual(done(), [true, true]); assert.equal(m.mark.state, 'end'); assert.match(m.mark.note, /모르는마트/);
  await send(env, { op: 'undo', id: m.id }); assert.deepEqual(done(), [false, false]);
  const say1 = (text) => C.readAi('{"t":"work","big":"van","sub":"pay","store":"노을마트","equip":["우리카드"]}', [], text).t; assert.equal(say1('노을마트\n우리카드 52,000원\n승인확인바랍니다'), 'chat'); assert.equal(say1('노을마트 카카오페이 승인 확인 안 됨, 간편결제 신청해 주세요'), 'work');
});
await t('LINE 글 가리기: 전화·주민·계좌번호는 가리고 사업자번호·TID·수량은 남긴다', () => {
  for (const s of ['010-1234-5678', '01012345678', '010 1234 5678', '02-123-4567', '031)123-4567', '+82 10-1234-5678', '0505-1234-5678', '연락처:010.1234.5678']) assert.match(maskLine(s), /^(연락처:)?\(전화번호 가림\)$/, s);
  assert.equal(maskLine('국민은행 123456-04-123456'), '국민은행 (계좌번호 가림)'); assert.equal(maskLine('900101-1234567'), '(주민번호 가림)');
  for (const s of ['123-45-67890', '계좌 변경 123-45-67890', 'TID 1012345678', 'S/N AB0212345678', '26.12.29 용지 10박스 1,200,000원', 'AX3000M 2대']) assert.equal(maskLine(s), s);
  assert.deepEqual(['밴업무 공유', 'VAN방', 'A/S', '장비출고', '라벨지', '재고조사', '일정', ''].map(roomFor), ['van', 'van', 'as', 'sale', 'supplies', 'stock', 'all', 'all']);
});
await Promise.all(later);
console.log(`\n${n}개 통과`);
