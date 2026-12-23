/**
 * 🔧 매장 설치 확인 (2026-12-23) — 화면 /ok/#<링크 번호>, 로그인 없음
 *
 *   POST /api/install-ok { t, op:'open' }                              → 무엇을 확인하는지
 *   POST /api/install-ok { t, op:'ok'|'trouble', name, role, text, photos } → 업무에 "언제 누가" 기록
 *   POST /api/install-ok?t=…  본문 image/jpeg                           → 사진 한 장 (링크마다 5장까지)
 *
 * 링크 번호(160비트 난수)를 아는 사람만 열 수 있고, 매장에는 정해진 칸만 돌려준다
 * (매장 이름, 장비 이름·수량, 출고 날짜와 방법, 담당 이름). 업무의 다른 내용·연락처·금액은 보내지 않는다.
 * 링크 미리보기 로봇이 열어도 확인되지 않게, 읽기도 POST 로만 하고 확인은 버튼을 눌러야 한다.
 */
import { maskSecrets } from '../_shared/line-text.js';
import { savePhoto } from '../_shared/photo-store.js';
import { actOnJob, ensure, failed, json, notify, parse, sha, talkMode } from '../_shared/talk.js';
import { ROLES, RegError, equipText, kstStamp } from '../../talk/job-rules.js';

const MAX = 5;
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

export async function onRequestPost(ctx) {
  const { request, env } = ctx, mode = talkMode(env);
  if (mode === 'off') return json({ error: 'off', message: '지금은 확인할 수 없어요. 담당 직원에게 연락해 주세요' }, 403);
  const db = env.JOBS_DB; await ensure(db);
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  const photo = type === 'image/jpeg', q = new URL(request.url).searchParams;
  let p = {};
  if (photo) p.t = q.get('t'); else {
    if (type !== 'application/json') return json({ error: 'bad_request' }, 415);
    const raw = await request.text(); p = (raw.length < 5000 && parse(raw)) || {};
  }
  if (!/^[0-9a-f]{40}$/.test(String(p.t || ''))) return json({ error: 'bad_link', message: '링크가 올바르지 않아요. 받은 문자의 링크를 다시 눌러 주세요' }, 404);
  const hash = await sha('ok:' + p.t);
  const c = await db.prepare(`SELECT c.*, j.data FROM talk_confirms c LEFT JOIN jobs j ON j.id = c.job_id WHERE c.hash = ?1`).bind(hash).first();
  const job = c && parse(c.data);
  if (!c || !job) return json({ error: 'bad_link', message: '새 링크로 바뀌었거나 없어진 링크예요. 담당 직원에게 다시 받아 주세요' }, 404);
  const view = (x) => ({ ok: true, store: job.storeName, items: equipText(job), shipDate: job.shipDate || '', how: job.shipHow || '', staff: c.asked_by, roles: ROLES, ...(x || {}) });
  if (c.done_at) return json(view({ doneAt: kstStamp(c.done_at), doneBy: c.done_by }));
  if (c.expires < Date.now()) return json({ error: 'expired', message: '확인 기간이 지났어요. 담당 직원에게 링크를 다시 받아 주세요' }, 410);

  if (photo) {
    const up = await db.prepare(`UPDATE talk_confirms SET photos = photos + 1 WHERE hash = ?1 AND photos < ?2 RETURNING photos`).bind(hash, MAX).all();
    if (!(up.results || []).length) return json({ error: 'too_many', message: '사진은 5장까지 올릴 수 있어요' }, 409);
    const r = await savePhoto(env, await request.arrayBuffer(), { uploadedBy: 'store', jobId: job.id });
    return r.key ? json({ ok: true, key: r.key }) : json({ error: r.error, message: '사진을 올리지 못했어요' }, 400);
  }
  if (p.op === 'open') return json(view());
  if (p.op !== 'ok' && p.op !== 'trouble') return json({ error: 'bad_request' }, 400);

  try {
    const name = clean(p.name, 20), role = ROLES.includes(p.role) ? p.role : '', said = maskSecrets(clean(p.text, 500));
    // 현장에서 직원 휴대폰을 건네 확인받은 때는 그 사실도 남긴다 (로그인된 브라우저로 열린 경우)
    const text = [ctx.data && ctx.data.nsUser ? '직원 휴대폰에서 누름' : '', said].filter(Boolean).join(' · ');
    if (!name) throw new RegError('need_name', '성함을 적어 주세요');
    if (!role) throw new RegError('need_role', '사장, 점장, 직원 중에 골라 주세요');
    if (p.op === 'trouble' && !said) throw new RegError('need_text', '어떤 문제인지 적어 주세요');
    const who = name + ' ' + role, now = Date.now(), ok = p.op === 'ok';
    // 요청 번호를 링크에서 만든다 → 두 번 눌러도 확인 기록은 하나. 문제 알림은 내용이 다르면 따로 남는다
    const rid = (ok ? 'ok' : 'no') + (await sha(hash + (ok ? '' : said))).slice(0, 30);
    const r = await actOnJob(db, { rid, jobId: job.id, action: ok ? 'installed' : 'trouble', text, photos: p.photos }, who, 'store:' + job.id,
      (j, d) => (ok ? [db.prepare(`UPDATE talk_confirms SET done_at = ?2, done_by = ?3, done_req = ?6 WHERE hash = ?1 AND EXISTS (SELECT 1 FROM jobs WHERE id = ?4 AND data = ?5)`).bind(hash, now, who, job.id, d, JSON.stringify({ rid, text, photos: p.photos }))] : []), now);   // 되살릴 때 쓰는 시각(done_at)과 같게
    if (!r.dup) ctx.waitUntil(notify(env, mode, { room: r.room, from: '', title: job.storeName + (ok ? ' · 설치 확인 완료' : ' · 설치 문제'), body: r.text, tag: 'job-' + job.id, url: '/talk/#job-' + job.id, must: [c.asked_email] }));
    return json(ok ? view({ doneAt: kstStamp(now), doneBy: who }) : view({ sent: true }));
  } catch (e) { return failed(e); }
}
