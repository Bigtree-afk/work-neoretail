# 작업 D1 로컬 테스트

실데이터 없이 가짜 작업(약 2,400건)으로 `wrangler pages dev` 를 띄워 확인한다. 테스트용 사본은 저장소 **바깥**에 만든다.

1. 저장소를 바깥 폴더(`../jobs-test/site`)로 복사하고, 그 사본의 `wrangler.toml` 에서 `[[d1_databases]]` 주석을 풀어 아무 id(`00000000-0000-0000-0000-000000000001`)나 넣는다. `[ai]` 블록은 지운다. `.dev.vars` 에 `SYNC_SECRET=testsecret`.
2. `node scripts/jobs-d1/test/gen-data.mjs ../kvdump 2400` → `wrangler kv key put <키> --path ../kvdump/<키>.json --binding STORES_KV --local --persist-to ../state` (jobs, deleted_jobs, deleted_threads, deleted_thread_children), `wrangler d1 execute work-jobs --local --persist-to ../state --file scripts/jobs-d1/schema.sql`
3. KV 모드: `bash scripts/build-site.sh && wrangler pages dev --port 8788 --persist-to ../state --binding JOBS_BACKEND=kv` → `node conc.mjs http://127.0.0.1:8788 kv 20 ../kv-before.json`
4. 옮기기: KV 4개 키를 받아 `kv-to-d1.mjs` → `wrangler d1 execute ... --local --file`
5. D1 모드: `--binding JOBS_BACKEND=d1` 로 다시 띄우고 `compare.mjs`(옮기기 전후 응답 비교), `conc.mjs`, `semantics.mjs`
6. 되돌리기: D1 4개 표를 `--json` 으로 받아 `d1-to-kv.mjs` → KV 에 넣고 KV 모드로 띄워 `compare.mjs`
7. CPU: `node cpu.mjs <사본 경로> ../kvdump` — 저장 1번에 Worker 가 쓰는 계산 시간(KV 판 vs D1 판)

2026-12-22 결과: 서로 다른 작업 20건 동시 저장 → KV 판 18건 사라짐 / D1 판 100건 동시 저장 0건 사라짐,
의미 테스트 13/13 통과, 옮기기·되돌리기 전후 응답 작업 2,399건 글자 단위 동일, 저장 1번 CPU 약 21ms → 0.1ms (작업 1.6MB 기준).
