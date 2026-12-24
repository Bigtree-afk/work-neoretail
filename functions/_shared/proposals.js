/**
 * 📑 밴 제안서 저장소 (2026-12-24) — 화면은 /proposal/, 받는 분 화면은 /p/, 칸과 규칙은 proposal/model.js
 *
 * D1 work-jobs 에 표 세 개. 제안서 하나 = 한 줄.
 *   proposals          직원이 고치는 원본
 *   proposal_links     링크를 만든 순간의 사본. 나중에 원본을 고쳐도 이미 보낸 조건은 바뀌지 않는다
 *   proposal_defaults  양식마다 관리자가 정한 기본값 (숫자와 문구를 공개 저장소에 적지 않기 위해 DB 에 둔다)
 */
export const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
export const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
// 140비트 난수. 소문자와 숫자만 — 링크 끝이 - 나 _ 이면 카톡·문자가 그 글자를 링크에서 빼 버릴 수 있다
const ABC = 'abcdefghjkmnpqrstuvwxyz023456789';
export const TOKEN = /^[a-hjkmnp-z02-9]{28}$/;
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(28))].map((b) => ABC[b & 31]).join('');
export async function readBody(request, max) {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return { res: json({ error: 'bad_request' }, 415) };   // 다른 사이트의 폼은 이 형식을 못 보낸다
  const raw = await request.text();
  if (raw.length > max) return { res: json({ error: 'too_big', message: '내용이 너무 길어요' }, 413) };
  const p = parse(raw);
  return p && typeof p === 'object' ? { p } : { res: json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400) };
}
const ready = new WeakSet();
export async function ensure(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS proposals (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, hidden INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proposal_links (token TEXT PRIMARY KEY, proposal_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL,
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL, expires INTEGER NOT NULL, off INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS proposal_links_of ON proposal_links (proposal_id, version)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proposal_defaults (type TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`),
  ]);
  ready.add(db);
}
/** 유효기간 마지막 날이 끝나는 시각 (한국 시간) */
export const endOfDay = (d) => Date.parse(d + 'T00:00:00+09:00') + 864e5;
