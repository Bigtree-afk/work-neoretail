// LINE 글 가리기·답장 연결 테스트 — 가짜 KV·가짜 AI. 네트워크·실데이터 안 씀. (공개 저장소: 지어낸 값만 쓴다)
//   node scripts/line/test.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { maskSecrets, quotedOf, MASK } from '../../functions/_shared/line-text.js';
import { onRequestPost as webhook } from '../../functions/api/line-webhook.js';
import { onRequestPost as cron } from '../../functions/api/line-parse-cron.js';

let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const kv = (o) => ({ o, async get(k, type) { const v = o[k]; return v == null ? null : type === 'json' ? structuredClone(v) : String(v); },
  async put(k, v) { try { o[k] = JSON.parse(v); } catch { o[k] = v; } }, async delete(k) { delete o[k]; } });

await t('비밀번호를 가린다', () => {
  assert.equal(maskSecrets('팩스 비밀번호변경\nID : demo\nPW : abcd1234!!'), `팩스 비밀번호변경\nID : demo\nPW : ${MASK}`);
  assert.equal(maskSecrets('데모 사이트 비번 변경 -> 9876'), `데모 사이트 비번 변경 -> ${MASK}`);
  assert.equal(maskSecrets('데모 사이트\nzz11223344!!\n비밀번호 변경'), `데모 사이트\n${MASK}\n비밀번호 변경`);
  assert.equal(maskSecrets('demo / qwer1234!'), `demo / ${MASK}`);
});
await t('업무 내용은 그대로 둔다', () => {
  for (const s of ['데모마트 포스용지 2박스 요청', '무선단말기 C602Q 1대, SC101 중고 2개 출고완료', '010-0000-0000 사장님 통화요망',
    '우리카드 51000원 / 현영 1,000원 승인확인바랍니다~', 'https://example.com/a1b2c3?x=1!', 'demo123@example.com 으로 매출자료 부탁', '26.12.22 KMC-C602Q / CA00000000 수리완료', '비밀번호를 모른다고 합니다'])
    assert.equal(maskSecrets(s), s);
  assert.equal(maskSecrets('TID: 1000000000 / S/N : POS0000000 / PW : 5555'), `TID: 1000000000 / S/N : POS0000000 / PW : ${MASK}`);
  assert.equal(maskSecrets(null), '');
});
await t('답장 대상은 큐에 있을 때만 찾고 원문도 가린다', () => {
  const by = new Map([['11', { ts: 5, sender: '가', text: '데모마트\nPW : abcd1234' }]]);
  assert.deepEqual(quotedOf({ quotedMsgId: '11' }, by), { msgId: '11', ts: 5, sender: '가', text: `데모마트 / PW : ${MASK}` });
  assert.equal(quotedOf({ quotedMsgId: '99' }, by), null); assert.equal(quotedOf({}, by), null);
});

const post = (env, events) => { const body = JSON.stringify({ events });
  return webhook({ env, request: new Request('https://x/', { method: 'POST', body, headers: { 'x-line-signature': createHmac('sha256', 's').update(body).digest('base64') } }) }); };
const ev = (id, ts, text, quoted) => ({ type: 'message', timestamp: ts, webhookEventId: 'e' + id, source: { type: 'group', groupId: 'G', userId: 'U' }, message: { type: 'text', id, text, ...(quoted ? { quotedMessageId: quoted } : {}) } });
const T = Date.parse('2026-12-22T01:00:00Z');
const env = { STORES_KV: kv({ line_config: { channelSecret: 's', parseSecret: 'p', claudeApiKey: 'k', roomMap: { G: { name: 'A/S', type: 'as' } } },
  line_profile_cache: { U: '직원' }, stores: { stores: [{ id: 'S1', name: '데모마트', addr: '서울 가상동' }] } }) };

await t('webhook: 답장 번호를 저장하고 비밀번호는 저장하지 않는다', async () => {
  assert.equal((await post(env, [ev('100', T, '가상동 데모마트 프린터 불량')])).status, 200);
  await post(env, [ev('101', T + 6e4, '교체완료함', '100'), ev('102', T + 12e4, '비밀번호 변경\nPW : abcd1234!!')]);
  const q = env.STORES_KV.o.line_raw_queue.items;
  assert.equal(q[1].quotedMsgId, '100'); assert.ok(!('quotedMsgId' in q[0]));
  assert.ok(!JSON.stringify(env.STORES_KV.o).includes('abcd1234'));
});
await t('cron: AI 에 답장 원문을 알려 주고, 대기 항목·기록에 남긴다. 예전 글의 비밀번호도 안 넘긴다', async () => {
  env.STORES_KV.o.line_raw_queue.items.push({ id: 'old', ts: T + 18e4, room: 'G', sender: '직원', text: '비번 : zxcv9876!', raw: { msgId: '103' } });
  let prompt = ''; const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { assert.match(String(u), /anthropic/); prompt = JSON.parse(o.body).messages[0].content;
    return Response.json({ content: [{ type: 'text', text: JSON.stringify({ items: [
      { type: 'pos_as', status: '접수', sender: '직원', time: '10:00', store: '가상동 데모마트', request: '프린터 불량', parsed: '프린터 불량', original: '가상동 데모마트 프린터 불량' },
      { type: 'pos_as', status: '완료', sender: '직원', time: '10:01', store: '가상동 데모마트', request: '교체 완료', parsed: '교체 완료', original: '교체완료함' }] }) }] }); };
  try {
    const r = await (await cron({ env, request: new Request('https://x/', { method: 'POST', body: '{"force":true}', headers: { authorization: 'Bearer p' } }) })).json();
    assert.equal(r.pendingAdded, 2); assert.deepEqual(r.errors, []);
  } finally { globalThis.fetch = real; }
  assert.match(prompt, /교체완료함\n {2}↩답장대상: 가상동 데모마트 프린터 불량/); assert.ok(!prompt.includes('zxcv9876'));
  const [a, b] = env.STORES_KV.o.line_pending.items;
  assert.equal(a.lineMsgId, '100'); assert.ok(!('lineReplyToId' in a));
  assert.deepEqual([b.lineMsgId, b.lineReplyToId, b.lineReplyTo, b.storeId], ['101', '100', '직원: 가상동 데모마트 프린터 불량', 'S1']);
  const log = Object.entries(env.STORES_KV.o).find(([k]) => k.startsWith('line_parse_log:'))[1].items;
  assert.equal(log.find(l => l.text === '교체완료함').replyTo.text, '가상동 데모마트 프린터 불량'); assert.ok(!JSON.stringify(log).includes('zxcv9876'));
});
console.log(`\n${n}개 통과`);
