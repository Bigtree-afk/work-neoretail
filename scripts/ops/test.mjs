// 새 매장 ↔ 관제 테스트 (이름은 모두 지어낸 것, 네트워크 안 씀).   node scripts/ops/test.mjs
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import * as sync from '../../functions/api/sync.js';
import * as ecount from '../../functions/api/stores-add-ecount.js';
import { pullNewStores } from '../../functions/_shared/ops-pull.js';
import { sendNewStores, toOps, validBiz } from '../../functions/_shared/ops-notify.js';

const A = '220-81-62517', B = '123-45-67891', C = '527-87-03653';
const calls = []; let reply = (items) => Response.json({ results: items.map((x) => ({ biz_no: x.biz_no, result: 'created' })) });
globalThis.fetch = async (url, init) => { const items = JSON.parse(init.body).items; calls.push({ url, auth: init.headers.authorization, items }); return reply(items); };
const d1 = () => {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql) => { let a = []; const s = { bind: (...x) => (a = x, s), run: async () => db.prepare(sql).run(...a), all: async () => ({ results: db.prepare(sql).all(...a) }) }; return s; };
  return { db, prepare, batch: async (l) => { for (const s of l) await s.run(); } };
};
const mk = (stores, extra = {}) => {
  const m = new Map([['stores', JSON.stringify(stores)], ['deleted_stores', JSON.stringify([{ id: 'dead' }])]]);
  return { m, OPS_SERVICE_KEY: 'nsk_work_test', OPS_URL: 'https://ops.test', JOBS_DB: d1(), STORES_KV: { async get(k, t) { const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); } }, ...extra };
};
const post = async (mod, env, stores) => {
  const wait = [];
  const r = await mod.onRequestPost({ env, data: { nsUser: { email: 'a@example.com' } }, waitUntil: (p) => wait.push(p), request: new Request('https://t.invalid/', { method: 'POST', body: JSON.stringify({ stores }) }) });
  await Promise.all(wait); assert.equal(r.status, 200); return r.json();
};
const left = (env) => { try { return env.JOBS_DB.db.prepare('SELECT * FROM ops_new_stores').all(); } catch { return []; } };
let n = 0; const ok = async (name, f) => { calls.length = 0; await f(); n++; console.log('ok  ' + name); };
const old = { id: 's1', name: '노을마트', biz: A };

await ok('새 매장만 한 번 알리고, 메모·담당자는 보내지 않는다', async () => {
  const env = mk([old]), neu = { id: 's2', name: '별빛마트', biz: B, ceo: '김하늘', tel: '02-000-0000', addr: '가상시 1', memo: '비밀', contacts: [{ phone: '1' }] };
  await post(sync, env, [neu, old]);
  assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://ops.test/v1/service/stores/notify'); assert.equal(calls[0].auth, 'Bearer nsk_work_test');
  assert.deepEqual(calls[0].items, [{ biz_no: '1234567891', biz_name: '별빛마트', owner_name: '김하늘', address: '가상시 1', store_phone: '02-000-0000', by: 'a@example.com' }]);
  assert.equal(left(env).length, 0);
  await post(sync, env, [neu, old]); assert.equal(calls.length, 1);
});
await ok('번호 없이 등록했다가 나중에 적으면 그때 알린다', async () => {
  const env = mk([old, { id: 's2', name: '별빛마트', biz: '' }]);
  await post(sync, env, [old, { id: 's2', name: '별빛마트', biz: B }]);
  assert.deepEqual(calls.map((c) => c.items.map((i) => i.biz_no)), [['1234567891']]);
});
await ok('번호가 없거나 틀린 매장, 지운 매장, 같은 번호의 지점은 알리지 않는다', async () => {
  await post(sync, mk([old]), [old, { id: 'x', name: '가', biz: '' }, { id: 'y', name: '나', biz: '1112233333' }, { id: 'dead', name: '다', biz: C }, { id: 'z', name: '노을마트 2호점', biz: A }]);
  assert.equal(calls.length, 0);
});
await ok('KV 를 비어 있게 읽으면 전체를 새 매장으로 보지 않는다', async () => { await post(sync, mk([]), [old]); assert.equal(calls.length, 0); });
await ok('관제가 멈추면 매장은 저장되고, 남겨 두었다가 다시 보낸다', async () => {
  const env = mk([old]), good = reply; reply = () => new Response('x', { status: 503 });
  await post(sync, env, [old, { id: 's2', name: '별빛마트', biz: B }]);
  assert.equal(JSON.parse(env.m.get('stores')).stores?.length ?? JSON.parse(env.m.get('stores')).length, 2);
  assert.equal(left(env)[0].tries, 1); assert.equal(left(env)[0].error, 'http 503');
  assert.equal(await sendNewStores(env), 0); assert.equal(calls.length, 1); // 1분 안에는 다시 안 보냄
  reply = () => { throw new Error('down'); }; await sendNewStores(env, Date.now() + 61000); assert.equal(left(env)[0].tries, 2);
  reply = good; assert.equal(await sendNewStores(env, Date.now() + 3600000), 1); assert.equal(left(env).length, 0);
});
await ok('관제가 틀렸다고 한 매장은 계속 보내지 않는다', async () => {
  const env = mk([old]), good = reply; reply = (i) => Response.json({ results: i.map(() => ({ result: 'invalid', field: 'name' })) });
  await post(sync, env, [old, { id: 's2', name: '별빛마트', biz: B }]); reply = good;
  assert.equal(await sendNewStores(env, Date.now() + 1e9), 0); assert.equal(left(env)[0].error, 'invalid name');
});
await ok('열쇠가 없으면 쌓아 두고, 넣으면 나간다', async () => {
  const env = mk([old], { OPS_SERVICE_KEY: '' });
  await post(sync, env, [old, { id: 's2', name: '별빛마트', biz: B }]); assert.equal(calls.length, 0); assert.equal(left(env).length, 1);
  env.OPS_SERVICE_KEY = 'k'; assert.equal(await sendNewStores(env), 1);
});
await ok('D1 이 없어도 매장 저장은 된다', async () => { await post(sync, mk([old], { JOBS_DB: undefined }), [old, { id: 's2', name: '별빛마트', biz: B }]); assert.equal(calls.length, 0); });
await ok('이카운트로 추가한 매장도 알린다', async () => {
  const r = await post(ecount, mk([old]), [{ code: '77', name: '별빛마트', biz: B, signageName: '별빛' }]);
  assert.equal(r.added, 1); assert.equal(calls[0].items[0].sign_name, '별빛'); assert.equal(calls[0].items[0].by, '이카운트');
});
// ── 관제 → work ──
const site = (id, biz_no, biz_name, x = {}) => ({ ops_site_id: id, biz_no: biz_no.replace(/\D/g, ''), biz_name, name: biz_name, trade_status: '거래중', enabled: true, updated_at: 100, ...x });
let sites = [], pulls = [], down = 0;
const pull = async (env, at) => {
  const keep = globalThis.fetch; pulls = [];
  globalThis.fetch = async (url, init) => {
    pulls.push(url); if (down) return new Response('x', { status: down });
    assert.equal(init.headers.authorization, 'Bearer nsk_work_test');
    const q = new URL(url).searchParams, since = +q.get('since'), after = q.get('after');
    const rows = sites.filter((x) => x.updated_at > since || (x.updated_at === since && x.ops_site_id > after)).sort((a, b) => a.updated_at - b.updated_at || (a.ops_site_id < b.ops_site_id ? -1 : 1));
    const items = rows.slice(0, 2), last = items.at(-1);
    return Response.json({ items, next: rows.length > 2 ? { since: last.updated_at, after: last.ops_site_id } : null });
  };
  try { return await pullNewStores(env, at); } finally { globalThis.fetch = keep; }
};
const names = (env) => JSON.parse(env.m.get('stores')).map((s) => s.name);
const T = Date.parse('2026-12-30T16:00:00Z'), MIN = 60000; // KST 12-31 01:00
const state = (env) => env.JOBS_DB.db.prepare('SELECT * FROM ops_pull_state').get();

await ok('관제에만 있는 매장만 여러 쪽에 걸쳐 가져오고, 있는 매장은 그대로 둔다', async () => {
  const env = mk([old, { id: 's9', name: '번호없는 마트', biz: '' }]);
  sites = [site('1', A, '노을마트 새이름'), site('2', B, '별빛마트', { owner_name: '김하늘', address: '가상시 1', sign_name: '별빛', updated_at: 200 }), site('3', C, '번호없는마트', { updated_at: 300 }), site('4', '1112233333', '틀린번호', { updated_at: 400 })];
  assert.equal(await pull(env, T), 1); assert.equal(pulls.length, 2);
  const s = JSON.parse(env.m.get('stores')); assert.deepEqual(s[0], old); assert.equal(s.length, 3);
  assert.deepEqual(s[2], { id: 'OPS-2', name: '별빛마트', ceo: '김하늘', tel: '', biz: B, addr: '가상시 1', van: '', tid: '', pos: '0', memo: '관제에서 가져옴', status: '거래중', createdAt: T, signageName: '별빛' });
  assert.equal(await pull(env, T + MIN), 0); assert.equal(pulls.length, 0); // 2분 안에는 안 묻는다
  assert.equal(await pull(env, T + 3 * MIN), 0); assert.match(pulls[0], /since=400&after=4$/); // 바뀐 것만
  assert.equal(calls.length, 0); // 관제로 되돌려 알리지 않는다
});
await ok('거래 중지·폐업은 빼고, 다시 거래하면 그때 가져온다 (등록일은 한국 날짜)', async () => {
  const env = mk([old]); sites = [site('2', B, '별빛마트', { trade_status: '거래 중지' }), site('3', C, '달빛마트', { trade_status: '폐업' })];
  assert.equal(await pull(env, T), 0);
  sites = [site('2', B, '별빛마트', { updated_at: 500 })]; assert.equal(await pull(env, T + 3 * MIN), 1);
  assert.equal(JSON.parse(env.m.get('stores'))[1].storeRegDate, '2026-12-31');
});
await ok('work 에서 지운 매장은 관제에서 고쳐도 되살아나지 않는다', async () => {
  const env = mk([old, { id: 's2', name: '별빛마트', biz: B }]); sites = [site('2', B, '별빛마트')];
  assert.equal(await pull(env, T), 0);
  env.m.set('stores', JSON.stringify([old])); sites = [site('2', B, '별빛마트', { updated_at: 900 })];
  assert.equal(await pull(env, T + 10 * MIN), 0); assert.deepEqual(names(env), ['노을마트']);
});
await ok('넣은 매장이 다른 저장에 덮여 사라지면 다시 넣고, 직원이 지웠으면 두지 않는다', async () => {
  const env = mk([old]); sites = [site('2', B, '별빛마트'), site('3', C, '달빛마트')];
  assert.equal(await pull(env, T), 2);
  env.m.set('stores', JSON.stringify([old])); env.m.set('deleted_stores', JSON.stringify([{ id: 'OPS-3' }]));
  assert.equal(await pull(env, T + 3 * MIN), 0);
  assert.equal(await pull(env, T + 6 * MIN), 1); assert.deepEqual(names(env), ['노을마트', '별빛마트']);
  assert.equal(await pull(env, T + 12 * MIN), 0); assert.equal(env.JOBS_DB.db.prepare('SELECT COUNT(*) n FROM ops_pulled WHERE store IS NOT NULL').get().n, 0);
});
await ok('관제가 멈추거나 KV 를 비어 있게 읽으면 아무것도 안 쓰고, 다음에 이어서 한다', async () => {
  const env = mk([]); sites = [site('2', B, '별빛마트')];
  assert.equal(await pull(env, T), 0); assert.equal(env.m.get('stores'), '[]'); assert.equal(state(env).error, 'stores empty'); assert.equal(state(env).since, 0);
  env.m.set('stores', JSON.stringify([old])); down = 503; assert.equal(await pull(env, T + 3 * MIN), 0); assert.equal(state(env).error, 'http 503'); down = 0;
  assert.equal(await pull(env, T + 6 * MIN), 1); assert.equal(state(env).error, null);
});
await ok('쓰기 직전에 끼어든 저장을 덮지 않는다', async () => {
  const env = mk([old]); sites = [site('2', B, '별빛마트')];
  const get = env.STORES_KV.get; let c = 0;
  env.STORES_KV.get = async (k, ty) => { if (k === 'stores' && ++c === 2) env.m.set('stores', JSON.stringify([old, { id: 'n', name: '끼어든마트', biz: '' }])); return get(k, ty); };
  assert.equal(await pull(env, T), 1); assert.deepEqual(names(env), ['노을마트', '끼어든마트', '별빛마트']);
});
await ok('열쇠가 없으면 묻지 않는다', async () => { assert.equal(await pull(mk([old], { OPS_SERVICE_KEY: '' }), T), 0); assert.equal(pulls.length, 0); });
assert.equal(validBiz('123-45-67890'), ''); assert.equal(toOps({ biz: B, name: '' }), null);
console.log(`\n${n}개 통과`);
