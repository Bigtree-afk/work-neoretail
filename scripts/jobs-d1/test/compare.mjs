import { readFileSync } from 'node:fs';
const [, , aP, bP] = process.argv;
const a = JSON.parse(readFileSync(aP, 'utf8')), b = JSON.parse(readFileSync(bP, 'utf8'));
const m = (x) => new Map(x.jobs.map(j => [j.id, JSON.stringify(j)]));
const A = m(a), B = m(b);
let same = 0, diff = [], onlyA = [], onlyB = [];
for (const [id, s] of A) { if (!B.has(id)) onlyA.push(id); else if (B.get(id) === s) same++; else diff.push(id); }
for (const id of B.keys()) if (!A.has(id)) onlyB.push(id);
const orderSame = a.jobs.map(j => j.id).join() === b.jobs.map(j => j.id).join();
const keys = (o) => Object.keys(o).join(',');
console.log(JSON.stringify({ countA: A.size, countB: B.size, identical: same, different: diff.length, diffSample: diff.slice(0, 3), onlyA: onlyA.slice(0, 5), onlyB: onlyB.slice(0, 5), orderSame,
  topKeysA: keys(a), topKeysB: keys(b),
  deletedSame: JSON.stringify(a.deleted) === JSON.stringify(b.deleted),
  threadsSame: JSON.stringify(a.deletedThreads) === JSON.stringify(b.deletedThreads),
  childrenSame: JSON.stringify(a.deletedThreadChildren) === JSON.stringify(b.deletedThreadChildren),
  tokenSame: a.resyncToken === b.resyncToken }));
