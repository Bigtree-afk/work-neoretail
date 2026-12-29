/**
 * 🤖 Qwen 공용 호출 + 하루 상한 (2026-12-22)
 *
 * 화면 기능은 env.AI 를 직접 부르지 말고 반드시 runQwen() 을 쓴다.
 *
 * 왜 상한이 필요한가
 *   Workers AI 무료분(하루 10,000 뉴런)은 Cloudflare 계정 하나를 모든 사이트가 같이 쓴다.
 *   그래서 이 사이트가 하루에 쓸 양을 AI_DAILY_NEURONS 로 정해 두고, 닿으면 AI 만 멈춘다.
 *   (사이트의 다른 기능은 그대로. 매일 00:00 UTC = 오전 9시 KST 에 다시 시작)
 *
 * 세는 방법
 *   1) 부르기 전에 "가장 많이 쓸 경우"를 먼저 잡아 둔다 (SQL 한 문장 → 동시에 눌러도 상한을 못 넘음)
 *   2) 끝나면 Cloudflare 가 응답에 적어 준 실제 뉴런으로 고친다
 *   3) 실제 사용량을 모르면(시간 초과 등) 잡아 둔 값을 그대로 둔다 — 적게 세는 일이 없도록
 *   사용량을 못 읽거나 못 적으면 AI 를 부르지 않는다.
 *
 * 끄는 법: wrangler.toml 의 AI_DAILY_NEURONS = "0"
 *
 * 같은 규칙이 van-neoretail 의 van-web/functions/_qwen.ts 에도 있다. 고칠 때 둘 다 고친다.
 */
export const QWEN_MODEL = '@cf/qwen/qwen3.8-27b';

// 2026-12-22 단가 ($0.45 / $3.20 per 1M 토큰, $0.011 per 1,000 뉴런) → 토큰당 뉴런
const NEURONS_PER_INPUT_TOKEN = 0.45 / 1e6 / (0.011 / 1000);
const NEURONS_PER_OUTPUT_TOKEN = 3.2 / 1e6 / (0.011 / 1000);
const MAX_INPUT_CHARS = 24000;
const IMAGE_TOKENS = 4500;      // 긴 변 2100px 사진 한 장의 넉넉한 최대치 (끝나면 실제 값으로 고친다)

const MESSAGES = {
  off: 'AI 기능이 꺼져 있습니다.',
  site_limit: '오늘 이 사이트의 AI 사용 한도를 다 썼습니다. 오전 9시에 다시 쓸 수 있습니다.',
  account_limit: '오늘 전체 AI 무료 사용량을 다 썼습니다. 오전 9시에 다시 쓸 수 있습니다.',
  busy: 'AI 서버가 붐빕니다. 잠시 뒤 다시 눌러 주세요.',
  timeout: 'AI 답이 늦어 멈췄습니다. 잠시 뒤 다시 눌러 주세요.',
  too_long: '한 번에 보낼 수 있는 내용보다 깁니다.',
  usage_unavailable: 'AI 사용량을 확인하지 못해 잠시 멈췄습니다.',
  error: 'AI 답을 받지 못했습니다.',
};
const fail = (reason, detail) => ({ ok: false, reason, message: MESSAGES[reason], ...(detail ? { detail } : {}) });

export const usageDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);   // UTC 날짜 = 무료분이 바뀌는 기준

export function dailyLimit(env) {
  const n = Number(env && env.AI_DAILY_NEURONS);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const _ready = new WeakSet();
async function ensureTable(db) {
  if (_ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS ai_usage (
    day TEXT NOT NULL, feature TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, neurons REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (day, feature))`).run();
  _ready.add(db);
}

/** 자리 잡기 — 오늘 합계 + 이번 최대치가 상한 이하일 때만 한 줄이 바뀐다 */
async function reserve(db, day, feature, est, limit) {
  const r = await db.prepare(
    `INSERT INTO ai_usage (day, feature, calls, neurons)
     SELECT ?1, ?2, 1, ?3
      WHERE (SELECT COALESCE(SUM(neurons), 0) FROM ai_usage WHERE day = ?1) + ?3 <= ?4
     ON CONFLICT (day, feature) DO UPDATE SET calls = calls + 1, neurons = neurons + excluded.neurons`
  ).bind(day, feature, est, limit).run();
  return !!(r && r.meta && r.meta.changes > 0);
}

/** 잡아 둔 값을 실제 값으로 바꾸기 */
async function settle(db, day, feature, est, actual, failed) {
  try {
    await db.prepare(
      `UPDATE ai_usage SET neurons = MAX(0, neurons + ?3), failed = failed + ?4 WHERE day = ?1 AND feature = ?2`
    ).bind(day, feature, actual - est, failed ? 1 : 0).run();
  } catch (e) { console.warn('ai_usage settle failed:', e && e.message); }   // 못 고치면 많이 센 채로 둠
}

function classify(e) {
  const s = String((e && e.message) || e || '');
  if (/\b3036\b|daily free allocation/i.test(s)) return 'account_limit';
  if (/\b3040\b|capacity temporarily/i.test(s)) return 'busy';
  return 'error';
}

/**
 * @param env      AI(Workers AI), JOBS_DB(D1), AI_DAILY_NEURONS 필요
 * @param feature  기능 이름 (사용량을 기능별로 셈) 예: 'store-history'
 * @param messages [{ role, content }]  content 는 글, 또는 글과 사진(data: 주소)을 섞은 목록
 * @returns { ok:true, text, neurons } | { ok:false, reason, message }   — 예외를 던지지 않는다
 */
export async function runQwen(env, { feature, messages, maxTokens = 400, temperature = 0.2, timeoutMs = 40000 }) {
  const limit = dailyLimit(env);
  if (!env || !env.AI || !env.JOBS_DB || !limit) return fail('off');

  // 사진은 content 를 [{ type:'text' }, { type:'image_url' }] 로 보낸다. 사진 자체의 길이는 글자로 세지 않는다
  const parts = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]));
  const chars = parts.reduce((n, x) => n + (x.type === 'text' ? String(x.text || '').length : 0), 0), images = parts.filter((x) => x.type === 'image_url').length;
  if (chars > MAX_INPUT_CHARS) return fail('too_long');

  const db = env.JOBS_DB;
  const day = usageDay();
  // 한글은 1글자가 1토큰보다 적게 잡힌다(실측 약 0.65) → 1글자 = 1토큰 + 틀 100토큰이면 넉넉
  const est = (chars + 100 + images * IMAGE_TOKENS) * NEURONS_PER_INPUT_TOKEN + maxTokens * NEURONS_PER_OUTPUT_TOKEN;
  try {
    await ensureTable(db);
    if (!(await reserve(db, day, feature, est, limit))) return fail('site_limit');
  } catch (e) {
    console.warn('ai_usage reserve failed:', e && e.message);
    return fail('usage_unavailable');
  }

  let timer;
  try {
    const res = await Promise.race([
      env.AI.run(QWEN_MODEL, {
        messages,
        max_completion_tokens: maxTokens,
        temperature,
        // 생각 과정을 끈다: 실측에서 켜면 답을 쓰기도 전에 306뉴런, 끄면 83~103뉴런에 답까지 끝남
        chat_template_kwargs: { enable_thinking: false },
      }),
      new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { qwenTimeout: true })), timeoutMs); }),
    ]);
    const used = Number(res && res.usage && res.usage.neurons);
    const actual = Number.isFinite(used) && used > 0 ? used : est;
    const choice = res && res.choices && res.choices[0];
    const text = String((choice && choice.message && choice.message.content) || (res && res.response) || '').trim();
    await settle(db, day, feature, est, actual, !text);
    if (!text) return fail('error', 'empty');
    return { ok: true, text, neurons: actual, truncated: choice ? choice.finish_reason === 'length' : false };
  } catch (e) {
    if (e && e.qwenTimeout) {                       // 서버 쪽에서는 계속 돌았을 수 있음 → 최대치로 셈
      await settle(db, day, feature, est, est, true);
      return fail('timeout');
    }
    const reason = classify(e);
    // 한도·혼잡 거절은 계산 전에 돌아온 것이라 0, 그 밖의 오류는 썼는지 알 수 없어 최대치로 셈
    await settle(db, day, feature, est, reason === 'error' ? est : 0, true);
    if (reason === 'error') console.warn('qwen failed:', String((e && e.message) || e).slice(0, 300));
    return fail(reason);
  } finally { clearTimeout(timer); }
}

/** 오늘 사용량 (GET /api/ai-status) */
export async function qwenStatus(env) {
  const limit = dailyLimit(env);
  const day = usageDay();
  const out = {
    enabled: !!(env && env.AI && env.JOBS_DB && limit),
    model: QWEN_MODEL, day, limit, used: 0, remaining: limit, stopped: false,
    resetsAt: new Date(Date.parse(day) + 86400000).toISOString(),
    features: [],
  };
  if (!out.enabled) return out;
  await ensureTable(env.JOBS_DB);
  const { results } = await env.JOBS_DB.prepare(
    `SELECT feature, calls, failed, neurons FROM ai_usage WHERE day = ? ORDER BY neurons DESC`
  ).bind(day).all();
  out.features = results || [];
  out.used = Math.round(out.features.reduce((n, f) => n + f.neurons, 0));
  out.remaining = Math.max(0, limit - out.used);
  out.stopped = out.remaining === 0;
  return out;
}
