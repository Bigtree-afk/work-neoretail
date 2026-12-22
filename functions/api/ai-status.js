/**
 * GET /api/ai-status — 오늘 Qwen 사용량과 이 사이트 하루 상한 (로그인 필요: _middleware.js)
 *   → { enabled, model, day, limit, used, remaining, stopped, resetsAt, features:[{feature,calls,failed,neurons}] }
 */
import { qwenStatus } from '../_shared/qwen.js';

export async function onRequestGet({ env }) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  try {
    return new Response(JSON.stringify(await qwenStatus(env)), { headers });
  } catch (e) {
    console.warn('ai-status failed:', e && e.message);
    return new Response(JSON.stringify({ error: 'usage_unavailable' }), { status: 503, headers });
  }
}
