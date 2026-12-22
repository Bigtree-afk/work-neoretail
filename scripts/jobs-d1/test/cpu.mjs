// 저장 1번에 Worker 가 쓰는 CPU (D1/KV 대기 시간 제외, JS 계산만) — 예전 KV 판 vs D1 판
import { readFileSync } from 'node:fs';
const site = process.argv[2]; const dump = process.argv[3];
const { onRequestPost } = await import(site + '/functions/api/jobs.js');
const jobsTxt = readFileSync(dump + '/jobs.json', 'utf8');
const regs = Object.fromEntries(['deleted_jobs', 'deleted_threads', 'deleted_thread_children'].map(k => [k, readFileSync(dump + '/' + k + '.json', 'utf8')]));
const kvStore = { jobs: jobsTxt, ...regs };
const KV = { async get(k, t) { const v = kvStore[k]; if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { kvStore[k] = v; } };
const one = JSON.parse(jobsTxt).jobs[500];
const mkReq = (body) => new Request('http://x/api/jobs', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
// 가짜 D1: 쿼리는 바로 빈 결과 (D1 쪽 SQL 시간은 Worker CPU 가 아님)
const stmt = () => ({ bind() { return this; }, async all() { return { results: [] }; }, async first() { return { v: 2400 }; }, async run() { return {}; } });
const D1 = { prepare: stmt, async batch(s) { return s.map(() => ({ results: [{ id: one.id, version: 2 }] })); } };
async function measure(env, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const body = { jobs: [{ ...one, note: 'x' + i, updatedAt: new Date(Date.now() + i).toISOString() }] };
    const req = mkReq(body);
    const c0 = process.cpuUsage(); const r = await onRequestPost({ request: req, env }); const c = process.cpuUsage(c0);
    if (r.status !== 200) throw new Error('status ' + r.status + ' ' + await r.text());
    out.push((c.user + c.system) / 1000);
  }
  out.sort((a, b) => a - b);
  return { median: +out[Math.floor(n / 2)].toFixed(2), p90: +out[Math.floor(n * 0.9)].toFixed(2), min: +out[0].toFixed(2) };
}
const kv = await measure({ STORES_KV: KV, JOBS_BACKEND: 'kv' }, 15);
const d1 = await measure({ STORES_KV: KV, JOBS_BACKEND: 'd1', JOBS_DB: D1 }, 15);
console.log(JSON.stringify({ jobsBytes: jobsTxt.length, cpuMsPerSave: { kv, d1 } }));
