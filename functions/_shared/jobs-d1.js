/**
 * 🗄 작업(jobs) D1 저장소 (2026-12-22)
 *
 * 왜 바꾸나
 *   예전에는 작업 2,300여 건 전체가 KV 키 하나("jobs", 약 2.8MB)에 들어 있었다.
 *   저장할 때마다 서버가 그 덩어리 전체를 읽고(JSON.parse) → 합치고 → 다시 썼다(JSON.stringify + put).
 *     1) 무료 플랜 요청당 CPU 10ms 를 자주 넘어 503 (2026-12-21: 저장 363번 중 121번 실패)
 *     2) 두 사람이 거의 동시에 저장하면 둘 다 "옛 덩어리"를 읽고 각자 덮어써서
 *        먼저 저장한 쪽 변경이 조용히 사라짐 (둘 다 200 성공 응답)
 *
 * 이제 (JOBS_BACKEND="d1" 이고 JOBS_DB 바인딩이 있을 때만)
 *   - 작업 한 건 = D1 한 줄. 저장은 바뀐 작업 줄만 upsert (다른 작업은 건드리지 않음).
 *   - 같은 작업을 두 곳에서 동시에 고치면 예전과 같은 규칙(updatedAt 이 더 최신인 쪽)을
 *     SQL 한 문장 안에서 판정 → 중간에 끼어들 틈이 없다 (D1 은 쓰기를 한 줄로 세워 처리).
 *   - 삭제 기록(deleted_jobs / deleted_threads / deleted_thread_children)도 D1 표로 옮겨
 *     "INSERT … ON CONFLICT DO NOTHING" 으로 쌓는다 (동시 삭제도 안 사라짐).
 *   - GET 응답 JSON 모양·필드는 예전과 똑같다 → 화면(app-03/04, m-core) 코드는 그대로.
 *
 * 응답 모양 (예전 KV 와 동일)
 *   GET  → { jobs:[...], updatedAt, deleted:[...], deletedThreads:[...], deletedThreadChildren:[...], resyncToken }
 *   POST → { ok, count, added, replaced, kept, rejectedDeleted, newThreadTombs, newChildTombs, newJobTombs[, unchanged] }
 *
 * resync_token 은 그대로 KV 에 둔다 (admin-delete 가 bump).
 * 스키마: scripts/jobs-d1/schema.sql   옮기기/되돌리기: scripts/jobs-d1/README.md
 */

export function jobsUseD1(env) {
  return !!(env && env.JOBS_DB) && String((env && env.JOBS_BACKEND) || '').trim().toLowerCase() === 'd1';
}

/** 예전 jobs.js POST 의 mtime 규칙 그대로 (숫자 ms / 숫자 문자열 / ISO 모두 epoch ms 로) */
export function mtimeMs(j) {
  const v = (j && (j.updatedAt ?? j.lastEditedAt ?? j.createdAt));
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v) : 0;
  const s = String(v);
  if (/^\d+$/.test(s)) return Number(s);
  const p = Date.parse(s);
  return Number.isFinite(p) ? p : 0;
}

const enc = new TextEncoder();
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
};
// D1 은 문자열 하나(한 줄) 최대 2MB. 묶음 하나를 넉넉히 아래로.
const CHUNK_CHARS = 500_000;   // 최악(전부 한글 3byte)이어도 1.5MB
// GET 본문을 만들 때 작업을 몇 줄씩 묶어 받을지 (묶음 하나 = 문자열 하나, 2MB 미만이어야 함)
const GET_GROUP_ROWS = 200;
const CACHE_HOST = 'https://jobs-d1.work-neoretail.internal';

const _memo = { etag: '', bytes: null };
export function _resetJobsD1Memo() { _memo.etag = ''; _memo.bytes = null; }

function json(obj, status = 200, extra) {
  return new Response(JSON.stringify(obj), { status, headers: { ...JSON_HEADERS, ...(extra || {}) } });
}

async function shortHash(s) {
  const d = await crypto.subtle.digest('SHA-1', enc.encode(String(s || '')));
  const a = new Uint8Array(d);
  let h = '';
  for (let i = 0; i < 6; i++) h += a[i].toString(16).padStart(2, '0');
  return h;
}

async function makeEtag(version, resyncToken) {
  return '"d1-' + String(version) + '-' + (await shortHash(resyncToken)) + '"';
}

function getCache() {
  try { return (typeof caches !== 'undefined' && caches.default) ? caches.default : null; } catch (_) { return null; }
}

// ───────────────────────────── GET ─────────────────────────────

/**
 * GET /api/jobs (D1)
 *   1) jobs_meta.version(작업·삭제기록이 바뀔 때마다 트리거가 +1) + resync_token 으로 ETag
 *   2) If-None-Match 가 같으면 304 (D1 한 줄 + KV 한 번 읽기)
 *   3) 아니면 isolate 메모 → Cache API → D1 에서 본문 생성
 *      D1 이 SQL 안에서 JSON 을 이어 붙여 주므로 Worker 는 문자열을 잇기만 한다 (CPU 적음).
 */
export async function d1JobsGet(context) {
  const { request, env } = context;
  const db = env.JOBS_DB;
  const [metaRow, tokRaw] = await Promise.all([
    db.prepare(`SELECT v FROM jobs_meta WHERE k = 'version'`).first(),
    env.STORES_KV ? env.STORES_KV.get('resync_token') : Promise.resolve(null),
  ]);
  const resyncToken = tokRaw || '';
  const version = metaRow ? Number(metaRow.v) || 0 : 0;
  const etag0 = await makeEtag(version, resyncToken);
  const inm = request && request.headers && request.headers.get('If-None-Match');
  if (inm && inm === etag0) {
    return new Response(null, { status: 304, headers: { ...JSON_HEADERS, 'access-control-expose-headers': 'ETag', etag: etag0 } });
  }
  if (_memo.etag === etag0 && _memo.bytes) {
    return new Response(_memo.bytes, { status: 200, headers: { ...JSON_HEADERS, 'access-control-expose-headers': 'ETag', etag: etag0 } });
  }
  const cache = getCache();
  if (cache) {
    try {
      const hit = await cache.match(new Request(`${CACHE_HOST}/jobs/${etag0.slice(1, -1)}`));
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        _memo.etag = etag0; _memo.bytes = bytes;
        return new Response(bytes, { status: 200, headers: { ...JSON_HEADERS, 'access-control-expose-headers': 'ETag', etag: etag0 } });
      }
    } catch (_) {}
  }

  // 한 batch = 한 시점의 일관된 스냅샷 (version 도 같은 batch 에서 다시 읽어 ETag 에 쓴다)
  const res = await db.batch([
    db.prepare(`SELECT k, v, s FROM jobs_meta WHERE k IN ('version','updated')`),
    db.prepare(`SELECT rowid / ?1 AS b, json_group_array(json(data)) AS a FROM jobs GROUP BY b ORDER BY b`).bind(GET_GROUP_ROWS),
    db.prepare(`SELECT json_group_array(json(data)) AS a FROM (SELECT data FROM deleted_jobs ORDER BY rowid)`),
    db.prepare(`SELECT json_group_array(json(data)) AS a FROM (SELECT data FROM deleted_threads ORDER BY rowid)`),
    db.prepare(`SELECT json_group_array(json(data)) AS a FROM (SELECT data FROM deleted_thread_children ORDER BY rowid)`),
  ]);
  const meta = {};
  for (const r of (res[0].results || [])) meta[r.k] = r;
  const v2 = meta.version ? Number(meta.version.v) || 0 : 0;
  const updatedAt = (meta.updated && meta.updated.s) || '';
  const parts = [];
  for (const r of (res[1].results || [])) {
    const a = String(r.a || '[]');
    if (a.length > 2) parts.push(a.slice(1, -1));
  }
  const arr = (i) => String(((res[i].results || [])[0] || {}).a || '[]');
  const body = '{"jobs":[' + parts.join(',') + ']'
    + (updatedAt ? ',"updatedAt":' + JSON.stringify(updatedAt) : '')
    + ',"deleted":' + arr(2)
    + ',"deletedThreads":' + arr(3)
    + ',"deletedThreadChildren":' + arr(4)
    + ',"resyncToken":' + JSON.stringify(resyncToken)
    + '}';
  const bytes = enc.encode(body);
  const etag = await makeEtag(v2, resyncToken);
  _memo.etag = etag; _memo.bytes = bytes;
  if (cache) {
    const put = cache.put(new Request(`${CACHE_HOST}/jobs/${etag.slice(1, -1)}`), new Response(bytes, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    })).catch(() => {});
    try { if (typeof context.waitUntil === 'function') context.waitUntil(put); } catch (_) {}
  }
  return new Response(bytes, { status: 200, headers: { ...JSON_HEADERS, 'access-control-expose-headers': 'ETag', etag } });
}

// ───────────────────────────── POST ─────────────────────────────

/** JSON 문자열 조각들을 묶어 JSON 배열 문자열 여러 개로.
 *  D1 은 값 하나 최대 2MB. 글자 수 기준으로 자르되 한글(3byte)이어도 넘지 않게 maxChars 를 잡는다. */
function packJsonArrays(itemJsonStrings, maxChars) {
  const out = [];
  let cur = [], size = 2;
  for (const s of itemJsonStrings) {
    if (cur.length && size + s.length + 1 > maxChars) {
      out.push('[' + cur.join(',') + ']');
      cur = []; size = 2;
    }
    cur.push(s); size += s.length + 1;
  }
  if (cur.length) out.push('[' + cur.join(',') + ']');
  return out;
}

/**
 * POST /api/jobs (D1)
 *   body: { jobs:[...], jobTombstones?:[{id,deletedAt,reason}], threadTombstones?:[{type,threadId,jobId,deletedAt,reason}] }
 *   규칙은 예전 KV 판과 같다:
 *     - 삭제 기록에 있는 작업은 받지 않음(부활 차단)
 *     - 받은 작업의 thread 에서 삭제된 항목 제거
 *     - 같은 id 가 이미 있으면: 서버 쪽이 updatedAt 이 더 최신이면 유지, 아니면 교체
 *       (같은 시각인데 내용이 다르면 받은 쪽 채택, 서버 쪽 시각이 없으면 받은 쪽 채택)
 *     - 보내지 않은 작업은 그대로 (빠뜨렸다고 지우지 않음)
 */
export async function d1JobsPost(env, body) {
  const db = env.JOBS_DB;
  const jobs = Array.isArray(body && body.jobs) ? body.jobs : [];
  if (jobs.length > 10000) return json({ error: 'too_many', count: jobs.length }, 413);
  const nowIso = new Date().toISOString();

  // ── 1) 삭제 기록 받기 + 받은 작업과 관련된 삭제 기록만 조회 (한 batch)
  const jobTombs = (Array.isArray(body && body.jobTombstones) ? body.jobTombstones : [])
    .filter(t => t && t.id)
    .map(t => ({ id: String(t.id), deletedAt: t.deletedAt || nowIso, reason: t.reason || 'client-tombstone' }));
  const thTombs = [], chTombs = [];
  for (const t of (Array.isArray(body && body.threadTombstones) ? body.threadTombstones : [])) {
    if (!t || !t.threadId) continue;
    const e = { threadId: String(t.threadId), jobId: t.jobId || null, deletedAt: t.deletedAt || nowIso, reason: t.reason || 'client-tombstone' };
    (t.type === 'thread-children' ? chTombs : thTombs).push(e);
  }
  const incomingIds = [], threadIds = new Set(), parentIds = new Set();
  for (const j of jobs) {
    if (!j || typeof j !== 'object' || !j.id) continue;
    incomingIds.push(String(j.id));
    if (Array.isArray(j.thread)) {
      for (const e of j.thread) {
        if (!e) continue;
        if (e.threadId) threadIds.add(String(e.threadId));
        if (e.parentId) parentIds.add(String(e.parentId));
      }
    }
  }

  const stmts1 = [];
  const idx = {};
  if (jobTombs.length) {
    idx.jobTombs = stmts1.length;
    stmts1.push(db.prepare(
      `INSERT INTO deleted_jobs (id, deleted_at, data)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.deletedAt'), json(value) FROM json_each(?1) WHERE true
       ON CONFLICT(id) DO NOTHING RETURNING id`).bind(JSON.stringify(jobTombs)));
    idx.jobDel = stmts1.length;
    stmts1.push(db.prepare(
      `DELETE FROM jobs WHERE id IN (SELECT json_extract(value, '$.id') FROM json_each(?1))`).bind(JSON.stringify(jobTombs)));
  }
  if (thTombs.length) {
    idx.thTombs = stmts1.length;
    stmts1.push(db.prepare(
      `INSERT INTO deleted_threads (thread_id, deleted_at, data)
         SELECT json_extract(value, '$.threadId'), json_extract(value, '$.deletedAt'), json(value) FROM json_each(?1) WHERE true
       ON CONFLICT(thread_id) DO NOTHING RETURNING thread_id, json_extract(data, '$.jobId') AS job_id`).bind(JSON.stringify(thTombs)));
  }
  if (chTombs.length) {
    idx.chTombs = stmts1.length;
    stmts1.push(db.prepare(
      `INSERT INTO deleted_thread_children (thread_id, deleted_at, data)
         SELECT json_extract(value, '$.threadId'), json_extract(value, '$.deletedAt'), json(value) FROM json_each(?1) WHERE true
       ON CONFLICT(thread_id) DO NOTHING RETURNING thread_id, json_extract(data, '$.jobId') AS job_id`).bind(JSON.stringify(chTombs)));
  }
  if (incomingIds.length) {
    idx.delIds = stmts1.length;
    stmts1.push(db.prepare(
      `SELECT id FROM deleted_jobs WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(incomingIds)));
  }
  if (threadIds.size) {
    idx.delTh = stmts1.length;
    stmts1.push(db.prepare(
      `SELECT thread_id FROM deleted_threads WHERE thread_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify([...threadIds])));
  }
  if (parentIds.size) {
    idx.delCh = stmts1.length;
    stmts1.push(db.prepare(
      `SELECT thread_id FROM deleted_thread_children WHERE thread_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify([...parentIds])));
  }
  const r1 = stmts1.length ? await db.batch(stmts1) : [];
  const rows = (k) => (idx[k] == null ? [] : (r1[idx[k]].results || []));

  const newJobTombs = rows('jobTombs').length;
  const newThRows = rows('thTombs');
  const newChRows = rows('chTombs');
  const deletedIds = new Set(rows('delIds').map(r => String(r.id)));
  const delTh = new Set(rows('delTh').map(r => String(r.thread_id)));
  const delCh = new Set(rows('delCh').map(r => String(r.thread_id)));
  for (const t of jobTombs) deletedIds.add(t.id);
  const filterThread = (thread, th, ch) => {
    if (!Array.isArray(thread)) return thread;
    return thread.filter(e => {
      if (!e) return false;
      if (e.threadId && th.has(String(e.threadId))) return false;
      if (e.parentId && ch.has(String(e.parentId))) return false;
      return true;
    });
  };

  // ── 2) 받은 작업 정리 (부활 차단 + thread 정리) → 줄 단위 upsert
  // 같은 id 가 여러 번 오면 마지막 것 (예전 Map 동작과 같음)
  let rejected = 0;
  const last = new Map();
  for (const j of jobs) {
    if (!j || typeof j !== 'object' || !j.id) { rejected++; continue; }
    const id = String(j.id);
    if (deletedIds.has(id)) { rejected++; continue; }
    last.set(id, j);
  }
  const items = [...last.values()];
  const itemStrings = items.map(j => {
    const f = Array.isArray(j.thread) ? { ...j, thread: filterThread(j.thread, delTh, delCh) } : j;
    return '{"m":' + mtimeMs(f) + ',"j":' + JSON.stringify(f) + '}';
  });

  let added = 0, replaced = 0;
  const saved = new Set();
  if (itemStrings.length) {
    const nowMs = Date.now();
    const chunks = packJsonArrays(itemStrings, CHUNK_CHARS);
    const upserts = chunks.map(c => db.prepare(
      `INSERT INTO jobs (id, data, mtime, version, saved_at)
         SELECT json_extract(value, '$.j.id'), json_extract(value, '$.j'), json_extract(value, '$.m'), 1, ?2
           FROM json_each(?1)
          WHERE NOT EXISTS (SELECT 1 FROM deleted_jobs dj WHERE dj.id = json_extract(value, '$.j.id'))
       ON CONFLICT(id) DO UPDATE SET
         data = excluded.data, mtime = excluded.mtime, version = jobs.version + 1, saved_at = excluded.saved_at
       WHERE jobs.mtime = 0
          OR excluded.mtime > jobs.mtime
          OR (excluded.mtime = jobs.mtime AND excluded.data <> jobs.data)
       RETURNING id, version`).bind(c, nowMs));
    const r2 = await db.batch(upserts);
    for (const r of r2) {
      for (const row of (r.results || [])) {
        saved.add(String(row.id));
        if (Number(row.version) === 1) added++; else replaced++;
      }
    }
  }
  const kept = items.length - saved.size;

  // ── 3) 새 thread 삭제 기록이 가리키는 기존 작업 줄도 정리 (이번에 받은 작업 제외)
  //       예전엔 모든 저장이 전체를 다시 쓰며 정리했다. 화면은 GET 의 deletedThreads 로도 걸러 낸다.
  const touchIds = new Set();
  for (const r of newThRows.concat(newChRows)) if (r.job_id) touchIds.add(String(r.job_id));
  for (const id of items.map(j => String(j.id))) touchIds.delete(id);
  if (touchIds.size) {
    const thSet = new Set(newThRows.map(r => String(r.thread_id)));
    const chSet = new Set(newChRows.map(r => String(r.thread_id)));
    const cur = await db.prepare(`SELECT id, data, version FROM jobs WHERE id IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify([...touchIds])).all();
    const ups = [];
    for (const row of (cur.results || [])) {
      let j; try { j = JSON.parse(row.data); } catch (_) { continue; }
      if (!Array.isArray(j.thread)) continue;
      const ft = filterThread(j.thread, thSet, chSet);
      if (ft.length === j.thread.length) continue;
      ups.push(db.prepare(`UPDATE jobs SET data = json(?1), version = version + 1 WHERE id = ?2 AND version = ?3`)
        .bind(JSON.stringify({ ...j, thread: ft }), row.id, row.version));
    }
    if (ups.length) { try { await db.batch(ups); } catch (_) {} }
  }

  const cnt = await db.prepare(`SELECT v FROM jobs_meta WHERE k = 'count'`).first();
  const out = {
    ok: true, count: cnt ? Number(cnt.v) || 0 : 0, added, replaced, kept,
    rejectedDeleted: rejected,
    newThreadTombs: newThRows.length, newChildTombs: newChRows.length, newJobTombs,
  };
  if (!added && !replaced && !newJobTombs && !newThRows.length && !newChRows.length) out.unchanged = true;
  return json(out, 200);
}

// ─────────────────────── 다른 서버 기능에서 쓰는 도우미 ───────────────────────

/** 모든 작업 배열 (migrate-store-equipment 등 읽기 전용 관리 도구용) */
export async function d1LoadAllJobs(env) {
  const db = env.JOBS_DB;
  const r = await db.prepare(`SELECT rowid / ?1 AS b, json_group_array(json(data)) AS a FROM jobs GROUP BY b ORDER BY b`)
    .bind(GET_GROUP_ROWS).all();
  const out = [];
  for (const row of (r.results || [])) {
    try { for (const j of JSON.parse(row.a || '[]')) out.push(j); } catch (_) {}
  }
  return out;
}

/**
 * admin-delete 의 작업 삭제 (D1)
 *   - 작업 줄 삭제 + deleted_jobs 기록 (이미 있으면 그대로)
 *   - 90일 넘은 삭제 기록 정리 (예전 appendTombstones 와 같은 보존 규칙)
 *   반환: 실제로 지운 작업 수
 */
export async function d1AdminDeleteJobs(env, ids, reason, nowIso, cutoffIso) {
  const db = env.JOBS_DB;
  const list = [...new Set((ids || []).map(String).filter(Boolean))];
  if (!list.length) return 0;
  const tombs = list.map(id => ({ id, deletedAt: nowIso, reason }));
  const r = await db.batch([
    db.prepare(`DELETE FROM jobs WHERE id IN (SELECT value FROM json_each(?1)) RETURNING id`).bind(JSON.stringify(list)),
    db.prepare(`DELETE FROM deleted_jobs WHERE deleted_at <= ?1`).bind(cutoffIso),
    db.prepare(
      `INSERT INTO deleted_jobs (id, deleted_at, data)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.deletedAt'), json(value) FROM json_each(?1) WHERE true
       ON CONFLICT(id) DO NOTHING`).bind(JSON.stringify(tombs)),
  ]);
  return (r[0].results || []).length;
}
