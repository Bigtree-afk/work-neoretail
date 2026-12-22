// Qwen 하루 상한 테스트 — 진짜 SQLite(node:sqlite) + 가짜 AI. 네트워크·실데이터 안 씀.
//   node scripts/qwen/test.mjs [모듈 경로]
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const mod = process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : new URL('../../functions/_shared/qwen.js', import.meta.url).href;
const { runQwen, qwenStatus } = await import(mod);
const DB = process.argv[3] || 'JOBS_DB';

function d1() {
  const db = new DatabaseSync(':memory:');
  return { prepare(sql) {
    let a = [];
    return {
      bind(...x) { a = x; return this; },
      async run() { await 0; const r = db.prepare(sql).run(...a); return { meta: { changes: Number(r.changes) } }; },
      async all() { await 0; return { results: db.prepare(sql).all(...a) }; },
    };
  } };
}
const okAI = (neurons = 100, ms = 5) => ({ n: 0, async run() { this.n++; await new Promise(r => setTimeout(r, ms)); return { choices: [{ message: { content: ' 답 ' }, finish_reason: 'stop' }], usage: { neurons } }; } });
const errAI = (msg) => ({ async run() { throw new Error(msg); } });
const E = (AI, limit = '1000') => ({ AI, [DB]: d1(), AI_DAILY_NEURONS: limit });
const call = (env, o = {}) => runQwen(env, { feature: 't', messages: [{ role: 'user', content: '가'.repeat(500) }], maxTokens: 400, ...o });
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await t('정상 호출 → 답과 실제 뉴런 기록', async () => {
  const env = E(okAI(83)); const r = await call(env);
  assert.deepEqual([r.ok, r.text, r.neurons], [true, '답', 83]);
  const s = await qwenStatus(env); assert.deepEqual([s.used, s.remaining, s.stopped, s.features[0].calls], [83, 917, false, 1]);
});
await t('상한에 닿으면 멈추고 AI 를 부르지 않음', async () => {
  const env = E(okAI(100)); let stopped;
  for (let i = 0; i < 30; i++) { const r = await call(env); if (!r.ok) { stopped = r; break; } }
  assert.equal(stopped.reason, 'site_limit'); const before = env.AI.n; await call(env); assert.equal(env.AI.n, before);
  assert.ok((await qwenStatus(env)).used <= 1000);
});
await t('50번 동시에 눌러도 상한을 넘지 않음', async () => {
  const env = E(okAI(140, 20)); const rs = await Promise.all(Array.from({ length: 50 }, () => call(env)));
  const ok = rs.filter(r => r.ok).length; assert.ok(ok > 0 && ok * 140 <= 1000, `ok=${ok}`); assert.equal(env.AI.n, ok);
});
await t('기능이 달라도 합계로 상한 적용', async () => {
  const env = E(okAI(450), '1000'); await call(env, { feature: 'a' }); await call(env, { feature: 'b' });
  assert.equal((await call(env, { feature: 'c' })).reason, 'site_limit');
});
await t('계정 무료분 소진(3036) → account_limit, 사용량 0', async () => {
  const env = E(errAI('3036: You have used up your daily free allocation of 10,000 neurons.')); assert.equal((await call(env)).reason, 'account_limit');
  const s = await qwenStatus(env); assert.deepEqual([s.used, s.features[0].failed], [0, 1]);
});
await t('혼잡(3040) → busy, 사용량 0', async () => { const env = E(errAI('3040: Capacity temporarily exceeded')); assert.equal((await call(env)).reason, 'busy'); assert.equal((await qwenStatus(env)).used, 0); });
await t('모르는 오류·시간 초과는 최대치로 셈', async () => {
  const a = E(errAI('boom')); assert.equal((await call(a)).reason, 'error'); assert.ok((await qwenStatus(a)).used > 100);
  const b = E(okAI(80, 200)); assert.equal((await call(b, { timeoutMs: 20 })).reason, 'timeout'); assert.ok((await qwenStatus(b)).used > 100);
});
await t('응답에 뉴런이 없으면 최대치로 셈', async () => { const env = E(okAI(undefined)); assert.ok((await call(env)).ok); assert.ok((await qwenStatus(env)).used >= 100); });
await t('상한 0·미설정·AI 없음 → 꺼짐', async () => {
  for (const env of [E(okAI(), '0'), E(okAI(), ''), { ...E(null) }]) { assert.equal((await call(env)).reason, 'off'); assert.equal((await qwenStatus(env)).enabled, false); }
});
await t('사용량 표를 못 쓰면 AI 를 부르지 않음', async () => {
  const env = E(okAI()); env[DB] = { prepare() { throw new Error('d1 down'); } }; assert.equal((await call(env)).reason, 'usage_unavailable'); assert.equal(env.AI.n, 0);
});
await t('너무 긴 입력은 보내지 않음', async () => { const env = E(okAI()); assert.equal((await call(env, { messages: [{ role: 'user', content: '가'.repeat(30000) }] })).reason, 'too_long'); assert.equal(env.AI.n, 0); });
await t('날짜가 바뀌면 다시 시작', async () => {
  const env = E(okAI(900)); await call(env); assert.equal((await call(env)).reason, 'site_limit');
  const real = Date.now; Date.now = () => real() + 86400000; try { assert.ok((await call(env)).ok); } finally { Date.now = real; }
});
console.log(`\n${n} passed`);
