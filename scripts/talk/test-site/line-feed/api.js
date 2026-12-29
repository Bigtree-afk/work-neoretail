/**
 * POST /api/line-feed — LINE 글 받기. 테스트 사이트에만 있다 (build.mjs 가 functions/api/line-feed.js 로 옮긴다)
 * 로그인 대신 일꾼(worker.js)만 아는 열쇠를 본다. DB talk_state 의 line_key 에는 열쇠의 SHA-256 만 있고, 지우면 닫힌다.
 * { items, state } → { state, added, done, stop }. 한 번에 글 두 개만 읽으므로 state.wait 가 남으면 다시 부른다
 */
import { feedLine } from '../../../../functions/_shared/line-feed.js';
import { json, parse, sha } from '../../../../functions/_shared/talk.js';

export async function onRequestPost({ request, env }) {
  const key = (request.headers.get('authorization') || '').replace(/^Bearer /, ''), row = await env.JOBS_DB.prepare(`SELECT v FROM talk_state WHERE k = 'line_key'`).first();
  if (key.length < 32 || !row || row.v !== await sha('line:' + key)) return json({ error: 'forbidden' }, 403);
  const raw = await request.text(), p = raw.length < 500_000 && parse(raw);
  if (!p || !Array.isArray(p.items) || !p.state) return json({ error: 'bad_request' }, 400);
  try { return json(await feedLine(env, p.items, p.state)); } catch (e) { console.error('[line-feed]', e && e.message); return json({ error: 'failed' }, 500); }
}
