const base = process.argv[2];
const H = { Authorization: 'Bearer testsecret', 'content-type': 'application/json' };
const get = async (h = {}) => { const r = await fetch(base + '/api/jobs', { headers: { ...H, ...h } }); return { status: r.status, etag: r.headers.get('etag'), body: r.status === 200 ? await r.json() : null }; };
const post = async (body) => { const r = await fetch(base + '/api/jobs', { method: 'POST', headers: H, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const results = [];
const check = (name, cond, info) => { results.push({ name, pass: !!cond, ...(cond ? {} : { info }) }); };
let g = await get();
const jobs = g.body.jobs; const byId = () => new Map(g.body.jobs.map(j => [j.id, j]));

// 1) 같은 작업을 10곳에서 동시에 (시각 섞어서) → 가장 최신 시각이 남아야
{
  const j = jobs[300]; const base0 = Date.now();
  const order = [3, 9, 0, 6, 1, 8, 2, 7, 4, 5];
  await Promise.all(order.map(i => post({ jobs: [{ ...j, who: 'w' + i, updatedAt: new Date(base0 + i * 1000).toISOString() }] })));
  g = await get(); const f = byId().get(j.id);
  check('same-job concurrent: newest wins', f.who === 'w9', f.who);
}
// 2) 옛 시각으로 보낸 저장은 무시(서버 최신 유지)
{
  const j = byId().get(jobs[301].id);
  const r = await post({ jobs: [{ ...j, stale: true, updatedAt: '2020-01-01T00:00:00Z' }] });
  g = await get(); check('stale update kept server', !byId().get(j.id).stale && r.body.kept === 1, r.body);
}
// 3) 같은 시각, 내용 다름 → 받은 쪽 채택 (예전 규칙)
{
  const j = byId().get(jobs[302].id);
  const r = await post({ jobs: [{ ...j, sameTime: 1 }] });
  g = await get(); check('equal mtime different content replaced', byId().get(j.id).sameTime === 1 && r.body.replaced === 1, r.body);
  const r2 = await post({ jobs: [{ ...byId().get(j.id) }] });
  check('identical resend unchanged', r2.body.unchanged === true && r2.body.kept === 1, r2.body);
}
// 4) 새 작업 추가 → added 1, count +1
{
  const before = g.body.jobs.length;
  const r = await post({ jobs: [{ id: 'JOB-NEW1', type: '신규', storeName: '새 매장', createdAt: Date.now(), updatedAt: Date.now() }] });
  g = await get(); check('new job added', r.body.added === 1 && r.body.count === before + 1 && g.body.jobs.length === before + 1 && g.body.jobs[g.body.jobs.length - 1].id === 'JOB-NEW1', r.body);
}
// 5) 작업 삭제 기록 → 사라지고, 다시 보내도 안 살아남
{
  const j = byId().get(jobs[303].id);
  const r = await post({ jobs: [], jobTombstones: [{ id: j.id, deletedAt: '2026-12-22T00:00:00Z', reason: 'test' }] });
  g = await get();
  const gone = !byId().has(j.id) && g.body.deleted.some(e => e.id === j.id && e.reason === 'test');
  const r2 = await post({ jobs: [{ ...j, updatedAt: new Date().toISOString() }] });
  g = await get();
  check('job tombstone deletes + blocks resurrection', gone && r.body.newJobTombs === 1 && r2.body.rejectedDeleted === 1 && !byId().has(j.id), { r: r.body, r2: r2.body });
}
// 6) thread 삭제 기록 → 저장된 작업에서도 빠지고, 옛 내용으로 다시 보내도 걸러짐
{
  const j = byId().get(g.body.jobs.find(x => Array.isArray(x.thread) && x.thread.length >= 2 && !x.thread[0].parentId).id);
  const tid = j.thread[1].threadId;
  const r = await post({ jobs: [], threadTombstones: [{ type: 'thread', threadId: tid, jobId: j.id }] });
  g = await get(); const cleaned = !byId().get(j.id).thread.some(e => e.threadId === tid);
  await post({ jobs: [{ ...j, updatedAt: new Date(Date.now() + 5000).toISOString() }] });   // 옛 thread 그대로 보냄
  g = await get(); const still = !byId().get(j.id).thread.some(e => e.threadId === tid);
  check('thread tombstone cleans stored + filters incoming', r.body.newThreadTombs === 1 && cleaned && still && g.body.deletedThreads.some(e => e.threadId === tid), r.body);
  // 자식 삭제(parentId)
  const root = j.thread[0].threadId;
  const kids = j.thread.filter(e => e.parentId === root).length;
  const r3 = await post({ jobs: [], threadTombstones: [{ type: 'thread-children', threadId: root, jobId: j.id }] });
  g = await get();
  check('thread-children tombstone removes children', r3.body.newChildTombs === 1 && !byId().get(j.id).thread.some(e => e.parentId === root), { kids, r3: r3.body });
}
// 7) ETag / 304
{
  const a = await get(); const b = await get({ 'If-None-Match': a.etag });
  await post({ jobs: [{ ...a.body.jobs[400], etagTest: 1, updatedAt: new Date(Date.now() + 9000).toISOString() }] });
  const c = await get({ 'If-None-Match': a.etag });
  check('etag 304 then 200 after change', b.status === 304 && c.status === 200 && c.etag !== a.etag, { b: b.status, c: c.status });
  g = c;
}
// 8) 한 요청에 같은 id 두 번 → 마지막 것
{
  const j = g.body.jobs[410]; const t = Date.now() + 20000;
  await post({ jobs: [{ ...j, dup: 'first', updatedAt: new Date(t).toISOString() }, { ...j, dup: 'second', updatedAt: new Date(t).toISOString() }] });
  g = await get(); check('duplicate id in one request: last wins', byId().get(j.id).dup === 'second', byId().get(j.id).dup);
}
// 9) 전체 다시 보내기(fullPush) → 바뀐 것 없음
{
  const t0 = Date.now(); const r = await post({ jobs: g.body.jobs }); const ms = Date.now() - t0;
  check('full push of everything = unchanged', r.status === 200 && r.body.unchanged === true && r.body.kept === g.body.jobs.length, { status: r.status, body: r.body, ms });
}
// 10) admin-delete (D1)
{
  const j = g.body.jobs[420];
  const r = await fetch(base + '/api/admin-delete', { method: 'POST', headers: H, body: JSON.stringify({ jobIds: [j.id], reason: 'admin-test' }) });
  const rb = await r.json(); g = await get();
  check('admin-delete removes from D1 + registry + token bump', rb.jobsRemoved === 1 && !byId().has(j.id) && g.body.deleted.some(e => e.id === j.id && e.reason === 'admin-test') && g.body.resyncToken !== 'tok-1', rb);
}
// 11) 장비 적재 도구 (읽기, dryRun)
{
  const r = await fetch(base + '/api/migrate-store-equipment', { method: 'POST', headers: H, body: JSON.stringify({ dryRun: true }) });
  const rb = await r.json();
  check('migrate-store-equipment reads D1 jobs', rb.ok && rb.summary.jobsScanned === g.body.jobs.length, rb.summary || rb);
}
console.log(JSON.stringify(results, null, 1));
console.log('PASS', results.filter(r => r.pass).length, '/', results.length);
