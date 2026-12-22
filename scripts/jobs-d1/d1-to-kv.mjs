#!/usr/bin/env node
/**
 * D1 → KV 되돌리기용 파일 만들기 (2026-12-22)
 *
 *   node scripts/jobs-d1/d1-to-kv.mjs <D1 조회 결과 폴더> <출력 폴더> [지금 KV jobs.json]
 *
 * 세 번째 인자(지금 KV 의 jobs 값을 받은 파일)를 주면 합쳐서 만든다:
 *   같은 id 는 updatedAt 이 더 최신인 쪽, 한쪽에만 있는 작업은 그대로 포함, D1 삭제 기록에 있는 작업은 뺌.
 *   → KV 로 되돌리는 배포 직후 한 번 더 돌려, 그 사이 D1 에 들어온 저장도 KV 로 가져온다.
 *
 * <D1 조회 결과 폴더> 에 wrangler d1 execute ... --json 결과 4개:
 *   jobs.rows.json                    SELECT data FROM jobs ORDER BY rowid
 *   deleted_jobs.rows.json            SELECT data FROM deleted_jobs ORDER BY rowid
 *   deleted_threads.rows.json         SELECT data FROM deleted_threads ORDER BY rowid
 *   deleted_thread_children.rows.json SELECT data FROM deleted_thread_children ORDER BY rowid
 *
 * <출력 폴더> 에 KV 에 그대로 넣을 4개 파일을 만든다 (예전 KV 모양):
 *   jobs.json = {"jobs":[...],"updatedAt":"..."}   deleted_jobs.json   deleted_threads.json   deleted_thread_children.json
 * 넣기: npx wrangler kv key put jobs --path <출력 폴더>/jobs.json --namespace-id 81fa2de1ce5147429aabd063c2e3dc67 --remote
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [, , inDir, outDir, kvNowPath] = process.argv;
if (!inDir || !outDir) {
  console.error('사용: node scripts/jobs-d1/d1-to-kv.mjs <D1 조회 결과 폴더> <출력 폴더>');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

function rows(name) {
  const raw = JSON.parse(readFileSync(join(inDir, name), 'utf8').replace(/^\uFEFF/, ''));
  // wrangler --json: [{ results:[...], success, meta }]  /  API: { result:[{ results }] }
  const blocks = Array.isArray(raw) ? raw : (Array.isArray(raw.result) ? raw.result : [raw]);
  const out = [];
  for (const b of blocks) {
    if (b && b.success === false) throw new Error(`${name}: 조회 실패 ${JSON.stringify(b.error || b)}`);
    for (const r of (b.results || [])) out.push(JSON.parse(r.data));
  }
  return out;
}

const jobs = rows('jobs.rows.json');
const ids = new Set();
for (const j of jobs) {
  if (!j || !j.id) throw new Error('id 없는 작업 줄 발견');
  if (ids.has(String(j.id))) throw new Error(`중복 id ${j.id}`);
  ids.add(String(j.id));
}
function mtimeMs(j) {
  const v = (j && (j.updatedAt ?? j.lastEditedAt ?? j.createdAt));
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v) : 0;
  const s = String(v);
  if (/^\d+$/.test(s)) return Number(s);
  const p = Date.parse(s);
  return Number.isFinite(p) ? p : 0;
}
let outJobs = jobs, mergedFromKv = 0;
if (kvNowPath) {
  const kvNow = JSON.parse(readFileSync(kvNowPath, 'utf8').replace(/^\uFEFF/, ''));
  const kvJobs = Array.isArray(kvNow) ? kvNow : (kvNow.jobs || []);
  const delIds = new Set(rows('deleted_jobs.rows.json').map(e => String(e.id)));
  const byId = new Map(jobs.map(j => [String(j.id), j]));
  for (const k of kvJobs) {
    if (!k || !k.id || delIds.has(String(k.id))) continue;
    const d = byId.get(String(k.id));
    if (!d || mtimeMs(k) > mtimeMs(d)) { byId.set(String(k.id), k); mergedFromKv++; }
  }
  outJobs = [...byId.values()];
}
writeFileSync(join(outDir, 'jobs.json'), JSON.stringify({ jobs: outJobs, updatedAt: new Date().toISOString() }));
const counts = { jobs: outJobs.length, fromD1: jobs.length, mergedFromKv };
for (const k of ['deleted_jobs', 'deleted_threads', 'deleted_thread_children']) {
  const list = rows(`${k}.rows.json`);
  writeFileSync(join(outDir, `${k}.json`), JSON.stringify(list));
  counts[k] = list.length;
}
console.log(JSON.stringify(counts));
