// 택배 확인 기능 테스트 — 지어낸 매장·메시지만 사용. node scripts/delivery/test.mjs
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import '../../app/delivery-match.js';
import { onRequestGet, onRequestPost, tailItems, parseAnswer } from '../../functions/api/delivery.js';
const M = globalThis.DeliveryMatch;
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const T0 = Date.parse('2026-12-22T04:30:00Z');   // 13:30 KST
const S = (id, name, addr) => ({ id, name, addr });
const stores = [S('A', '햇살마트(고양 가좌동)', '경기도 고양시 일산서구 가좌로'), S('B', '주식회사 달빛식자재마트 화곡점(서울 화곡동)', '서울 강서구 화곡로'), S('C', '달빛식자재마트(안산 고잔동)', '경기도 안산시 단원구 고잔로'),
  S('D', '구름정육점(제주 영평동)', '제주시 영평길'), S('E', '(폐업)햇살마트(서울 신림동)', '서울 관악구'), S('F', '중앙식자재 바다점(바다유통)(평택 비전동)', '경기도 평택시 비전동')];
const ship = (id, text, ts = T0) => ({ id, ts, sender: '직원가', text });
const job = (o) => ({ id: 'J' + Math.random(), type: '소모품/POS용지', status: '요청접수', supplyQty: 1, createdAt: T0 - 3 * 3600000, ...o });
const items = (text) => M.parseShipment(text).map((r) => [r.via, r.store, r.items.map((i) => i.kind + i.qty).join('+')]);

await t('업체별 목록 읽기', () => assert.deepEqual(items('-----2026.12.22 가나완료\n\n- 햇살마트 포스2, 무선1\n\n-----다라몰완료\n- 달빛 화곡 포스 3'),
  [['가나', '햇살마트', 'pos2+van1'], ['다라몰', '달빛 화곡', 'pos3']]));
await t('화살표·한 줄 여러 매장 읽기', () => assert.deepEqual(items('-----26.12.17\n다라몰 -> 햇살마트 포스1 / 구름정육점 포스2\n달빛 화곡 - > 포스 10(마바 출고)'),
  [['다라몰', '햇살마트', 'pos1'], ['다라몰', '구름정육점', 'pos2'], ['마바', '달빛 화곡', 'pos10']]));
await t('장비·AS·없음은 소모품에서 제외', () => { const r = M.parseShipment('-----2026.12.18 CJ택배\n- 구름아이티 AS 1BOX\n- 햇살마트 노란색바코드 20롤 1BOX\n- 달빛 단말기 1box 착불'); assert.deepEqual(r.map((x) => x.notPaper), [true, false, true]); assert.deepEqual(M.parseShipment('-----26.12.03 가나&다라몰 없음.'), []); });
await t('요청과 발송완료 구분', () => { assert.ok(M.isRequest('햇살마트 포스용지3박스 요청')); assert.ok(!M.isRequest('-----2026.12.22 가나완료\n- 햇살마트 포스용지 1박스')); });

const build = (messages, o = {}) => M.buildRows({ messages, stores, jobs: [], names: [], ...o });
await t('확실한 매장은 자동, 폐업 매장은 후보 아님', () => { const [r] = build([ship('m1', '-----12.22 가나완료\n- 햇살마트 포스1')]); assert.deepEqual([r.how, r.storeId, r.plan], ['sure', 'A', 'new']); assert.ok(!r.cands.some((c) => c.id === 'E')); });
await t('이름이 같은 매장 둘이면 고르지 않음, AI 답이 있으면 추천으로', () => {
  const m = [ship('m1', '-----12.22 가나완료\n- 달빛식자재 포스1')]; const [r] = build(m); assert.deepEqual([r.how, r.storeId, r.plan], ['none', '', 'pick']);
  const [q] = build(m, { picks: { [r.key]: 'C' } }); assert.deepEqual([q.how, q.storeId], ['ai', 'C']);
  assert.equal(build(m, { picks: { [r.key]: '없는매장' } })[0].how, 'none');
});
await t('등록된 작업이 있으면 그 작업을 완료, 이미 끝났으면 건너뜀', () => {
  const m = [ship('m1', '-----12.22 가나완료\n- 햇살마트 포스2')];
  const open = job({ id: 'J1', storeId: 'A', supplyQty: '2 박스' }); assert.deepEqual([build(m, { jobs: [open] })[0].plan, build(m, { jobs: [open] })[0].jobId], ['finish', 'J1']);
  assert.equal(build(m, { jobs: [job({ storeId: 'A', supplyQty: 2, status: '완료', shipDate: '2026-12-21' })] })[0].plan, 'already');
  assert.equal(build(m, { jobs: [job({ storeId: 'A', supplyQty: 2, status: '완료', shipDate: '2026-12-10', createdAt: T0 - 12 * 86400000 })] })[0].plan, 'new');
});
await t('같은 등록 한 건을 두 줄이 같이 쓰지 않음', () => { const r = build([ship('m1', '-----12.22 가나완료\n- 햇살마트 포스1\n-----다라몰완료\n- 햇살마트 포스1')], { jobs: [job({ id: 'J1', storeId: 'A' })] }); assert.deepEqual(r.map((x) => x.plan), ['finish', 'new']); });
await t('같은 목록을 고쳐 다시 올려도 한 번만', () => { const r = build([ship('m1', '-----12.22 가나완료\n- 햇살마트 포스1'), ship('m2', '-----12.22 가나완료\n- 햇살마트 포스1\n\n-----다라몰완료\n- 구름정육점 포스2', T0 + 60000)]); assert.deepEqual(r.map((x) => x.storeId), ['A', 'D']); });
await t('확인한 줄은 다시 안 나옴', () => { const m = [ship('m1', '-----12.22 가나완료\n- 햇살마트 포스1, 무선1')]; const r = build(m); assert.equal(r.length, 2); assert.equal(build(m, { handled: new Set([r[0].key]) }).length, 1); });
await t('확인된 이름을 사례로 고르고 후보에 넣음', () => { const [r] = build([ship('m1', '-----12.22 가나완료\n- 바다유통 비전 포스1')], { names: [{ written: '바다유통 비전점', storeId: 'F', storeName: '중앙식자재 바다점' }, { written: '전혀다른곳', storeId: 'A', storeName: '햇살' }] }); assert.deepEqual(r.examples.map((x) => x.storeId), ['F']); assert.ok(r.cands.some((c) => c.id === 'F')); });
await t('발송 안 된 요청 찾기', () => {
  const messages = [{ id: 'q1', ts: T0 - 86400000, sender: '나', text: '햇살마트 포스용지 요청' }, { id: 'q2', ts: T0 - 80000000, sender: '나', text: '구름정육점\n포스용지 요청' }, ship('m1', '-----12.22 가나완료\n- 햇살마트 포스1'), { id: 'q3', ts: T0 + 60000, sender: '나', text: '달빛 화곡 포스용지 요청' }];
  assert.deepEqual(M.openRequests({ messages, stores }, []).map((x) => x.text), ['구름정육점\n포스용지 요청']);
});

// ── 서버 ──
function d1() {
  const db = new DatabaseSync(':memory:');
  const st = (sql, args = []) => ({
    bind: (...x) => st(sql, x),   // 실제 D1 처럼 새 문장을 돌려준다
    _run() { const s = db.prepare(sql); if (/^\s*SELECT/i.test(sql)) return { results: s.all(...args), meta: { changes: 0 } }; const r = s.run(...args); return { results: [], meta: { changes: Number(r.changes) } }; },
    async run() { return this._run(); }, async all() { return this._run(); }, async first() { return this._run().results[0] || null; },
  });
  return { prepare: (sql) => st(sql), async batch(l) { return l.map((x) => x._run()); } };
}
const now = Date.now();
const queue = (list) => JSON.stringify({ items: list });
const env = (o = {}) => ({ AI_DAILY_NEURONS: '3000', JOBS_DB: d1(), STORES_KV: { async get(k, ty) { const v = { line_config: JSON.stringify({ roomMap: { R1: { name: '택배관리', type: 'delivery' }, R2: { name: 'A/S', type: 'as' } }, claudeApiKey: 'secret' }), line_raw_queue: queue([{ id: 'x1', ts: now - 1000, room: 'R1', sender: '가', text: '햇살마트 포스용지 요청' }, { id: 'x2', ts: now, room: 'R2', sender: '나', text: '다른 방' }, { id: 'x0', ts: now - 40 * 86400000, room: 'R1', text: '옛날' }]) }[k]; return ty === 'json' ? JSON.parse(v) : v; } }, AI: { n: 0, last: '', async run(_, p) { this.n++; this.last = p.messages[1].content; return { choices: [{ message: { content: o.answer || '1:2\n2:0' } }], usage: { neurons: 90 } }; } } });
const post = async (e, b, data = { nsUser: { email: 'a@b' } }) => (await onRequestPost({ env: e, data, request: new Request('http://x', { method: 'POST', body: JSON.stringify(b) }) })).json();
const mrow = (key) => ({ key, written: '달빛', cands: [{ id: 'B', name: '달빛 화곡', addr: '서울' }, { id: 'C', name: '달빛 고잔', addr: '안산' }], examples: [{ written: '안산달빛', storeName: '달빛 고잔' }] });

await t('GET: 택배방 최근 메시지만, 비밀 설정은 안 나감', async () => { const r = await onRequestGet({ env: env() }); const txt = await r.text(); assert.deepEqual(JSON.parse(txt).messages.map((m) => m.id), ['x1']); assert.ok(!/secret/.test(txt)); });
await t('match: 답을 매장으로 바꾸고 저장, 사례가 질문에 들어감', async () => { const e = env(); const d = await post(e, { action: 'match', rows: [mrow('k1'), mrow('k2')] }); assert.deepEqual(d.picks, { k1: 'C', k2: '' }); assert.match(e.AI.last, /전에 확인한 이름: "안산달빛"=달빛 고잔/); assert.deepEqual((await (await onRequestGet({ env: e })).json()).picks, { k1: 'C', k2: '' }); });
await t('match: 후보 밖 번호·엉뚱한 답은 무시', () => assert.deepEqual(parseAnswer('1:9\n7:1\n고른 매장은 없습니다', [mrow('k')]), { k: '' }));
await t('match: 하루 상한에 닿으면 AI 만 멈춤, 확인은 계속 됨', async () => { const e = env(); e.AI_DAILY_NEURONS = '10'; const d = await post(e, { action: 'match', rows: [mrow('k')] }); assert.deepEqual([d.ok, d.reason, e.AI.n], [false, 'site_limit', 0]); assert.deepEqual((await post(e, { action: 'confirm', by: '가', rows: [{ key: 'k', written: '달빛', storeId: 'C', storeName: '달빛 고잔' }] })).accepted, ['k']); });
await t('confirm: 먼저 누른 한 명만, 확인한 이름은 사례로 쌓임', async () => { const e = env(); const b = { action: 'confirm', by: '가', rows: [{ key: 'k', written: '안산 달빛', storeId: 'C', storeName: '달빛 고잔' }] }; const [x, y] = await Promise.all([post(e, b), post(e, { ...b, by: '나' })]); assert.deepEqual([x.accepted.length + y.accepted.length, x.taken.length + y.taken.length], [1, 1]); const g = await (await onRequestGet({ env: e })).json(); assert.deepEqual(g.names, [{ written: '안산 달빛', storeId: 'C', storeName: '달빛 고잔' }]); assert.deepEqual(g.handled, ['k']); });
await t('confirm: 뺀 줄은 사례로 쌓지 않음, 매장 없는 완료는 거절', async () => { const e = env(); assert.deepEqual((await post(e, { action: 'confirm', rows: [{ key: 's', written: '메모', result: 'skip' }] })).accepted, ['s']); assert.equal((await post(e, { action: 'confirm', rows: [{ key: 'z', written: '메모' }] })).ok, false); assert.equal((await (await onRequestGet({ env: e })).json()).names.length, 0); });
await t('큐가 커도 뒤쪽만 읽고 결과는 같음', () => { const list = Array.from({ length: 6000 }, (_, i) => ({ id: 'i' + i, ts: i, room: 'R1', text: '가나다 "따옴표" ,{"id":" ' + 'ㄱ'.repeat(60) })); const got = tailItems(queue(list)); assert.ok(got.length > 1000 && got.length < 6000); assert.deepEqual(got.at(-1), list.at(-1)); assert.deepEqual(got[0], list[6000 - got.length]); });
console.log(`\n${n} passed`);
