#!/usr/bin/env node
/**
 * KV → D1 옮기기용 SQL 만들기 (2026-12-22)
 *
 *   node scripts/jobs-d1/kv-to-d1.mjs <KV 덤프 폴더> <출력 .sql>
 *
 * <KV 덤프 폴더> 에 아래 4개 파일 (wrangler kv key get ... > 파일):
 *   jobs.json  deleted_jobs.json  deleted_threads.json  deleted_thread_children.json
 *
 * 만들어지는 SQL 은 여러 번 실행해도 안전하다:
 *   - 작업: 같은 id 가 이미 D1 에 있으면 updatedAt 이 더 최신일 때만 바꿈 (D1 쪽이 최신이면 그대로)
 *   - 삭제 기록: 이미 있으면 그대로, 삭제 기록에 있는 작업 줄은 지움
 *   → 전환 직전에 한 번, 전환(배포) 직후에 한 번 더 돌리면 그 사이 KV 에 들어온 저장도 옮겨진다.
 * 서버 POST 와 같은 규칙으로 삭제된 작업은 빼고, thread 에서 삭제된 항목은 걸러서 넣는다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , dir, outPath] = process.argv;
if (!dir || !outPath) {
  console.error('사용: node scripts/jobs-d1/kv-to-d1.mjs <KV 덤프 폴더> <출력 .sql>');
  process.exit(2);
}

function readJson(name, fallback) {
  try {
    const raw = readFileSync(join(dir, name), 'utf8').replace(/^\uFEFF/, '').trim();
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return v == null ? fallback : v;
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error(`${name} 읽기 실패: ${e.message}`);
  }
}

// functions/_shared/jobs-d1.js 의 mtimeMs 와 같은 규칙
function mtimeMs(j) {
  const v = (j && (j.updatedAt ?? j.lastEditedAt ?? j.createdAt));
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v) : 0;
  const s = String(v);
  if (/^\d+$/.test(s)) return Number(s);
  const p = Date.parse(s);
  return Number.isFinite(p) ? p : 0;
}

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

const jobsRaw = readJson('jobs.json', { jobs: [] });
const jobs = Array.isArray(jobsRaw) ? jobsRaw : (Array.isArray(jobsRaw.jobs) ? jobsRaw.jobs : []);
const delJobs = readJson('deleted_jobs.json', []).filter(e => e && e.id);
const delTh = readJson('deleted_threads.json', []).filter(e => e && e.threadId);
const delCh = readJson('deleted_thread_children.json', []).filter(e => e && e.threadId);

const delIds = new Set(delJobs.map(e => String(e.id)));
const thIds = new Set(delTh.map(e => String(e.threadId)));
const chIds = new Set(delCh.map(e => String(e.threadId)));
const filterThread = (thread) => {
  if (!Array.isArray(thread)) return thread;
  return thread.filter(e => {
    if (!e) return false;
    if (e.threadId && thIds.has(String(e.threadId))) return false;
    if (e.parentId && chIds.has(String(e.parentId))) return false;
    return true;
  });
};

const out = [];
out.push('-- KV → D1 작업 옮기기 ' + new Date().toISOString());
// 삭제 기록 먼저 (그래야 아래 작업 INSERT 의 부활 차단이 바로 통함)
for (const e of delJobs) {
  out.push(`INSERT INTO deleted_jobs (id, deleted_at, data) VALUES (${q(e.id)}, ${q(e.deletedAt || '')}, json(${q(JSON.stringify(e))})) ON CONFLICT(id) DO NOTHING;`);
}
for (const e of delTh) {
  out.push(`INSERT INTO deleted_threads (thread_id, deleted_at, data) VALUES (${q(e.threadId)}, ${q(e.deletedAt || '')}, json(${q(JSON.stringify(e))})) ON CONFLICT(thread_id) DO NOTHING;`);
}
for (const e of delCh) {
  out.push(`INSERT INTO deleted_thread_children (thread_id, deleted_at, data) VALUES (${q(e.threadId)}, ${q(e.deletedAt || '')}, json(${q(JSON.stringify(e))})) ON CONFLICT(thread_id) DO NOTHING;`);
}

let n = 0, skippedDeleted = 0, skippedBad = 0;
const nowMs = Date.now();
// 같은 id 가 여러 번이면 마지막 것 (서버 POST 와 같음)
const last = new Map();
for (const j of jobs) {
  if (!j || typeof j !== 'object' || !j.id) { skippedBad++; continue; }
  if (delIds.has(String(j.id))) { skippedDeleted++; continue; }
  last.set(String(j.id), j);
}
for (const j of last.values()) {
  const f = Array.isArray(j.thread) ? { ...j, thread: filterThread(j.thread) } : j;
  const data = JSON.stringify(f);
  if (data.length > 90_000) throw new Error(`작업 ${j.id} 가 너무 큼 (${data.length}자) — D1 문장 100KB 한도`);
  out.push(
    `INSERT INTO jobs (id, data, mtime, version, saved_at) VALUES (${q(j.id)}, json(${q(data)}), ${mtimeMs(f)}, 1, ${nowMs}) ` +
    `ON CONFLICT(id) DO UPDATE SET data = excluded.data, mtime = excluded.mtime, version = jobs.version + 1, saved_at = excluded.saved_at ` +
    `WHERE jobs.mtime = 0 OR excluded.mtime > jobs.mtime;`);
  n++;
}
// 마지막에: 삭제 기록에 있는 작업 줄은 지움 (D1 으로 바꾼 뒤 지워진 작업이 두 번째 실행에서 되살아나지 않게)
out.push(`DELETE FROM jobs WHERE id IN (SELECT id FROM deleted_jobs);`);
writeFileSync(outPath, out.join('\n') + '\n', 'utf8');
console.log(JSON.stringify({
  jobs: n, skippedDeleted, skippedBad,
  deletedJobs: delJobs.length, deletedThreads: delTh.length, deletedThreadChildren: delCh.length,
  out: outPath,
}));
