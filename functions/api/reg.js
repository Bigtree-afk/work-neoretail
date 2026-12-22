/**
 * 📝 업무 등록 창 API (2026-12-23) — 화면은 /reg/, 규칙은 reg/reg-core.js
 *
 *   GET  /api/reg                       → { on, me, staff }            (꺼져 있으면 { on:false })
 *   GET  /api/reg?feed=1                → { jobs, version }  최근 A/S·용지·라벨 (바뀐 게 없으면 304)
 *   GET  /api/reg?storeId=…&name=…      → { jobs }           그 매장의 A/S·용지·라벨
 *   POST /api/reg { op:'create', … }    → { ok, jobs, dup }
 *   POST /api/reg { op:'act', jobId, …} → { ok, job, dup }
 *
 * 스위치: wrangler.toml REG_WINDOW = "on" 이고 작업 저장소가 D1 일 때만 동작한다 (아니면 읽기·쓰기 모두 안 함).
 * 저장 규칙
 *   - 같은 요청 번호(rid)는 몇 번을 보내도 한 번만 저장된다 (전파가 끊겨 다시 눌러도 두 건이 안 생김).
 *   - 이어 처리는 작업 한 줄을 읽어 version 이 그대로일 때만 고친다. 그사이 바뀌었으면 다시 읽어 붙인다.
 *   - 삭제된 업무·기록은 되살리지 않는다 (deleted_jobs / deleted_threads / deleted_thread_children).
 *   - 저장한 직원 이름은 화면이 보낸 값이 아니라 로그인 계정에서 정한다.
 * LINE·푸시·외부로 보내는 것은 없다.
 */
import { jobsUseD1, mtimeMs } from '../_shared/jobs-d1.js';
import { loadWhitelist } from '../_shared/auth.js';
import { RegError, applyAction, buildJobs, isRid, jobSort, kindOf, storeKey, threadIdOf } from '../../reg/reg-core.js';

const FEED_ROWS = 150;    // 최근에 들어온 작업 몇 줄에서 고를지 (전체를 읽지 않는다)
const STORE_ROWS = 60;
const MAX_BODY = 20_000;
const RETRY = 6;

const json = (obj, status = 200, extra) => new Response(status === 304 ? null : JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) },
});
export const regOn = (env) => String((env && env.REG_WINDOW) || '').trim().toLowerCase() === 'on' && jobsUseD1(env);
const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };

/** 로그인한 직원 이름과 직원 이름 목록 */
async function people(env, email) {
  const wl = await loadWhitelist(env);
  const users = Array.isArray(wl.data && wl.data.users) ? wl.data.users : [];
  const me = users.find((u) => u && String(u.email || '').trim().toLowerCase() === email);
  return {
    name: String((me && me.name) || '').trim() || email.split('@')[0],
    staff: [...new Set(users.map((u) => String((u && u.name) || '').trim()).filter(Boolean))],
  };
}

export async function onRequestGet({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  if (!regOn(env)) return json({ on: false });
  const q = new URL(request.url).searchParams, db = env.JOBS_DB;

  if (q.get('feed')) {
    const m = await db.prepare(`SELECT v FROM jobs_meta WHERE k = 'version'`).first();
    const version = m ? Number(m.v) || 0 : 0, etag = '"reg-' + version + '"';
    if (request.headers.get('if-none-match') === etag) return json(null, 304, { etag });
    const r = await db.prepare(`SELECT data FROM jobs ORDER BY rowid DESC LIMIT ?1`).bind(FEED_ROWS).all();
    return json({ jobs: pick(r), version }, 200, { etag });
  }

  const storeId = String(q.get('storeId') || '').slice(0, 80), name = String(q.get('name') || '').slice(0, 100);
  if (storeId || name) {
    // 매장 id 가 같은 것 + id 없이 이름만 같은 옛 기록 (이름은 법인 표기를 남긴 식별 키로 비교)
    const r = await db.prepare(
      `SELECT data FROM jobs
        WHERE (?1 <> '' AND json_extract(data, '$.storeId') = ?1)
           OR (?2 <> '' AND COALESCE(json_extract(data, '$.storeId'), '') = ''
               AND lower(replace(COALESCE(json_extract(data, '$.storeName'), json_extract(data, '$.store'), ''), ' ', '')) = ?2)
        ORDER BY rowid DESC LIMIT ?3`).bind(storeId, storeKey(name), STORE_ROWS).all();
    return json({ jobs: pick(r) });
  }

  const p = await people(env, email);
  return json({ on: true, me: { email, name: p.name }, staff: p.staff });
}

const pick = (r) => (r.results || []).map((x) => parse(x.data)).filter((j) => j && j.id && kindOf(j)).sort(jobSort);

export async function onRequestPost({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  if (!regOn(env)) return json({ error: 'off', message: '등록 창이 꺼져 있어요' }, 403);
  // 다른 사이트가 폼으로 흉내 낸 요청은 이 형식을 보낼 수 없다
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too_big', message: '글이 너무 길어요' }, 413);
  const p = parse(raw);
  if (!p || typeof p !== 'object' || !isRid(p.rid)) return json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400);
  try {
    const who = (await people(env, email)).name;
    if (p.op === 'create') return await create(env.JOBS_DB, p, who);
    if (p.op === 'act') return await act(env.JOBS_DB, p, who);
    return json({ error: 'bad_request', message: '알 수 없는 요청이에요' }, 400);
  } catch (e) {
    if (e instanceof RegError) return json({ error: e.code, message: e.message }, e.status);
    console.error('[reg]', e && e.message);
    return json({ error: 'save_failed', message: '저장하지 못했어요. 다시 눌러 주세요' }, 500);
  }
}

async function create(db, p, who) {
  const now = Date.now(), jobs = buildJobs(p, who, now), ids = JSON.stringify(jobs.map((j) => j.id));
  // 묶음 하나로 저장 → 품목이 여러 개여도 전부 들어가거나 전부 안 들어간다
  const res = await db.batch([
    ...jobs.map((j) => db.prepare(
      `INSERT INTO jobs (id, data, mtime, version, saved_at)
         SELECT ?1, ?2, ?3, 1, ?3 WHERE NOT EXISTS (SELECT 1 FROM deleted_jobs WHERE id = ?1)
       ON CONFLICT(id) DO NOTHING RETURNING id`).bind(j.id, JSON.stringify(j), now)),
    db.prepare(`SELECT data FROM jobs WHERE id IN (SELECT value FROM json_each(?1))`).bind(ids),
  ]);
  const saved = (res[jobs.length].results || []).map((x) => parse(x.data)).filter(Boolean);
  if (!saved.length) return json({ error: 'deleted', message: '이미 삭제된 업무예요' }, 410);
  return json({ ok: true, jobs: saved, dup: !res.slice(0, jobs.length).some((r) => (r.results || []).length) });
}

async function act(db, p, who) {
  const id = String(p.jobId || '').slice(0, 120);
  if (!id) throw new RegError('bad_request', '업무를 다시 골라 주세요');
  for (let i = 0; i < RETRY; i++) {
    const [row, dead] = await db.batch([
      db.prepare(`SELECT data, version FROM jobs WHERE id = ?1`).bind(id),
      db.prepare(`SELECT thread_id FROM deleted_threads WHERE thread_id IN (?1, ?2)
                  UNION SELECT thread_id FROM deleted_thread_children WHERE thread_id = ?2`).bind(threadIdOf(p.rid), String(p.rootId || '')),
    ]);
    const cur = (row.results || [])[0], job = cur && parse(cur.data);
    if (!job) return json({ error: 'deleted', message: '삭제된 업무예요' }, 410);
    if ((dead.results || []).length) return json({ error: 'deleted', message: '삭제된 기록이에요' }, 410);
    const now = Date.now(), r = applyAction(job, p, who, now);
    if (!r.changed) return json({ ok: true, job, dup: true });
    // 저장된 시각보다 항상 뒤로 → 직원 PC 시계가 조금 빨라도 이 기록이 옛 것으로 밀리지 않는다
    r.job.updatedAt = Math.max(now, mtimeMs(job) + 1);
    const up = await db.prepare(
      `UPDATE jobs SET data = ?1, mtime = ?2, version = version + 1, saved_at = ?3 WHERE id = ?4 AND version = ?5 RETURNING version`)
      .bind(JSON.stringify(r.job), r.job.updatedAt, now, id, cur.version).all();
    if ((up.results || []).length) return json({ ok: true, job: r.job, dup: false });
    await new Promise((ok) => setTimeout(ok, 15 + Math.random() * 40 * (i + 1)));   // 다른 사람이 먼저 저장함 → 다시 읽는다
  }
  return json({ error: 'busy', message: '여러 명이 함께 저장하고 있어요. 다시 눌러 주세요' }, 503);
}
