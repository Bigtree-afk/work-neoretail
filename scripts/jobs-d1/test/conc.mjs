// 동시 저장 테스트: 서로 다른 작업 N개를 동시에 저장 → 다시 읽어 몇 개가 남았는지
const [, , base, label, nStr, snapPath] = process.argv;
import { readFileSync, writeFileSync } from 'node:fs';
const H = { Authorization: 'Bearer testsecret', 'content-type': 'application/json' };
const N = Number(nStr || 20);
const get = async () => (await (await fetch(base + '/api/jobs', { headers: H })).json());
const before = await get();
if (snapPath) writeFileSync(snapPath, JSON.stringify(before));
const pool = before.jobs.filter(j => j.id).slice(100, 100 + N);
const stamp = Date.now();
const results = await Promise.all(pool.map((j, i) => {
  const mod = { ...j, concTest: `${label}-${i}`, updatedAt: new Date(stamp + i).toISOString() };
  return fetch(base + '/api/jobs', { method: 'POST', headers: H, body: JSON.stringify({ jobs: [mod] }) })
    .then(async r => ({ status: r.status, body: (await r.text()).slice(0, 200) }));
}));
const ok = results.filter(r => r.status === 200).length;
const after = await get();
const byId = new Map(after.jobs.map(j => [j.id, j]));
const kept = pool.filter((j, i) => byId.get(j.id)?.concTest === `${label}-${i}`).length;
console.log(JSON.stringify({ label, sent: N, http200: ok, changesPresentAfter: kept, lost: ok - kept, statuses: [...new Set(results.map(r => r.status))] }));
