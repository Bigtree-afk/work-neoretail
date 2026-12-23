/**
 * POST /api/auth/pair { code } — 휴대폰 앱 로그인 (2026-12-23)
 *
 * 아이폰은 홈 화면에 설치한 앱의 로그인을 사파리와 따로 보관하고, 앱 안에서는 구글 로그인 창이 막힐 수 있다.
 * 그래서 이미 로그인된 화면(설정 → 휴대폰 연결)에서 번호를 만들고, 앱에 그 번호를 적어 로그인한다.
 *   - 번호는 5분, 한 번만. 서버에는 번호 대신 SHA-256 만 남는다.
 *   - 틀린 번호는 접속한 곳(IP)마다 10분에 30번까지 (번호는 31^8 가지). 남이 틀려도 직원은 막히지 않는다.
 *     IP 도 그대로 두지 않고 SHA-256 만 남긴다.
 *   - 명단에서 빠진 직원은 번호가 있어도 못 들어온다. 메신저가 꺼져 있으면 동작하지 않는다.
 * /api/auth/* 는 로그인 전에 열려 있는 경로라 여기서 스스로 확인한다.
 */
import { isAllowed, loadWhitelist, sessionCookie, signSession, authConfigured, ADMIN_EMAILS } from '../../_shared/auth.js';
import { ensure, json, sha, talkMode } from '../../_shared/talk.js';

export async function onRequestPost({ request, env }) {
  const mode = talkMode(env);
  if (mode === 'off' || !(await authConfigured(env))) return json({ error: 'off', message: '업무 메신저가 꺼져 있어요' }, 403);
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const b = await request.json().catch(() => ({})), code = String((b && b.code) || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 12);
  const db = env.JOBS_DB, now = Date.now(), who = await sha('ip:' + (request.headers.get('cf-connecting-ip') || '')); await ensure(db);
  const bad = () => json({ error: 'bad_code', message: '번호가 맞지 않거나 5분이 지났어요. 새 번호를 만들어 주세요' }, 401);
  const n = await db.prepare(`SELECT count(*) AS n FROM talk_tries WHERE at > ?1 AND who = ?2`).bind(now - 600e3, who).first();
  if (Number(n.n) >= 30) return json({ error: 'too_many', message: '잠시 뒤에 다시 해 주세요' }, 429);
  // 지우면서 읽는다 → 같은 번호를 동시에 보내도 한 번만 된다
  const r = code.length === 8 ? await db.prepare(`DELETE FROM talk_pair WHERE hash = ?1 AND expires > ?2 RETURNING email`).bind(await sha('pair:' + code), now).all() : { results: [] };
  const email = ((r.results || [])[0] || {}).email;
  if (!email) {
    await db.batch([db.prepare(`DELETE FROM talk_tries WHERE at < ?1`).bind(now - 600e3), db.prepare(`INSERT INTO talk_tries (at, who) VALUES (?1, ?2)`).bind(now, who)]);
    return bad();
  }
  if (!isAllowed(await loadWhitelist(env), email) || (mode === 'admin' && !ADMIN_EMAILS.includes(email))) return bad();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await signSession(env, { email })) });
}
