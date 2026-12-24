/**
 * 📄 고객이 받는 견적서 링크 (2026-12-24) — 화면 /q/#<링크 번호>, 로그인 없음
 *
 *   POST { t }            → { doc, until }   만들 때 떠 둔 고객용 내용만
 *   POST { t, photo: i }  → i 번째 줄의 사진 (내보내도 되는 사진만 담겨 있다)
 *
 * 링크 번호(160비트 난수)를 아는 사람은 누구나 연다. 직원이 끊거나 유효기간이 지나면 아무도 못 연다.
 * 링크 번호는 # 뒤와 요청 본문에만 있어 서버 기록과 다른 사이트에 남지 않는다.
 */
import { ensureQuotes, json, parse, photoResponse } from '../_shared/quotes.js';

export async function onRequestPost({ request, env }) {
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound' }, 500);
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await request.text(), p = (raw.length < 500 && parse(raw)) || {};
  const bad = () => json({ error: 'bad_link', message: '열 수 없는 링크예요. 견적서를 보낸 담당자에게 새 링크를 받아 주세요' }, 404);
  if (!/^[0-9a-f]{40}$/.test(String(p.t || ''))) return bad();
  await ensureQuotes(db);
  const r = await db.prepare(`SELECT pub, pub_photos, until FROM quotes WHERE token = ?1 AND removed = 0`).bind(p.t).first();
  const doc = r && parse(r.pub);
  if (!doc) return bad();
  if (r.until < Date.now()) return json({ error: 'expired', message: '견적 유효기간이 지났어요. 담당자에게 새 견적을 받아 주세요' }, 410);
  if (p.photo !== undefined) return photoResponse(env, (parse(r.pub_photos) || [])[Number(p.photo)]);
  return json({ doc, until: r.until });
}
