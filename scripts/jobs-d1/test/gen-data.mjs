// 실제 작업과 비슷한 모양·크기의 가짜 데이터 (한글, 이모지, 따옴표, 줄바꿈, thread, 장비표)
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const N = Number(process.argv[3] || 2400);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const types = ['AS 처리','소모품/POS용지','장비출고','VAN/신규등록','신규가맹','택배','AS/POS'];
const txt = ['포스용지 2박스 발송 요청', '303F 중고 1개 출고완료 "확인"', '카드단말기 오류 — 재부팅 후 정상\n고객 통화 완료', '토스프론트 🍀 설치', "점주님 말씀: '내일 오전'", '키오스크 영수증 출력 안 됨 \\ 프린터 교체'];
const jobs = [];
for (let i = 0; i < N; i++) {
  const id = 'JOB-T' + i.toString(36).toUpperCase().padStart(5, '0');
  const created = Date.parse('2026-05-01T00:00:00Z') + i * 3600_000;
  const thread = [];
  const tn = Math.floor(rnd() * 4);
  for (let k = 0; k < tn; k++) thread.push({ threadId: `TR-${i}-${k}`, parentId: k ? `TR-${i}-0` : undefined, ts: '2026-06-01 10:0' + k, text: pick(txt), by: '한소현' });
  const j = {
    id, type: pick(types), storeName: '테스트마트 ' + (i % 300) + '호점', storeId: 'S' + (i % 300),
    status: rnd() < 0.9 ? '완료' : '진행중', createdAt: created, updatedAt: new Date(created + 60000).toISOString(),
    notes: pick(txt), thread, memos: [{ at: '2026-06-01 11:00', text: pick(txt) }],
    lineRaw: pick(txt).repeat(1 + Math.floor(rnd() * 16)), amount: Math.floor(rnd() * 100000), arPaid: rnd() < 0.5,
    equipment: rnd() < 0.05 ? [{ name: '일체형포스', condition: 'used', qty: 1, costPrice: 495000, salePrice: 1.5, options: { 옵션: '유통' } }] : [],
    nested: { a: [1, 2, { b: null }], c: '' },
  };
  if (i % 97 === 0) j.updatedAt = String(created + 5);           // 숫자 문자열 mtime
  if (i % 89 === 0) j.updatedAt = created + 9;                     // 숫자 mtime
  if (i % 83 === 0) delete j.updatedAt;                            // createdAt fallback
  jobs.push(j);
}
const deleted = [];
for (let i = 0; i < 30; i++) deleted.push({ id: 'JOB-DEL' + i, reason: 'test', deletedAt: '2026-11-01T00:00:00Z' });
deleted.push({ id: jobs[5].id, reason: 'deleted-but-still-in-kv', deletedAt: '2026-12-01T00:00:00Z' });
const dth = [{ threadId: 'TR-10-1', jobId: jobs[10].id, deletedAt: '2026-12-01T00:00:00Z', reason: 'client-tombstone' }];
const dch = [{ threadId: 'TR-20-0', jobId: jobs[20].id, deletedAt: '2026-12-01T00:00:00Z', reason: 'client-tombstone' }];
writeFileSync(out + '/jobs.json', JSON.stringify({ jobs, updatedAt: '2026-12-22T00:00:00.000Z' }));
writeFileSync(out + '/deleted_jobs.json', JSON.stringify(deleted));
writeFileSync(out + '/deleted_threads.json', JSON.stringify(dth));
writeFileSync(out + '/deleted_thread_children.json', JSON.stringify(dch));
console.log('jobs', N, 'bytes', JSON.stringify({ jobs }).length);
