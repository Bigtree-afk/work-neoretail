# 작업(jobs) 저장을 KV → D1 으로 옮기기

작업 2,300여 건이 KV 키 하나(`jobs`, 약 2.8MB)에 통째로 들어 있어서 생기던 두 문제를 없앤다.

- **저장 실패(503)**: 저장할 때마다 서버가 2.8MB 를 풀고 다시 쓰느라 무료 플랜 CPU 한도(요청당 10ms)를 넘음.
- **동시 저장 덮임**: 두 사람이 거의 동시에 저장하면 둘 다 성공 응답을 받지만 한쪽 변경이 사라짐.

D1 에서는 작업 한 건이 한 줄이고, 저장은 바뀐 줄만 고친다. 같은 작업을 동시에 고치면 `updatedAt` 이 더 최신인 쪽이 남는다(예전과 같은 규칙).
화면이 받는 `/api/jobs` 응답 모양은 예전과 똑같아서 화면 코드는 바꾸지 않는다.

코드: `functions/_shared/jobs-d1.js` · 스키마: `schema.sql` · 옮기기: `kv-to-d1.mjs` · 되돌리기: `d1-to-kv.mjs`

## 스위치

| 상태 | 동작 |
|---|---|
| `JOBS_DB` 바인딩 없음 (지금) | 예전 KV 그대로 |
| 바인딩 있음 + `JOBS_BACKEND = "kv"` | 예전 KV 그대로 |
| 바인딩 있음 + `JOBS_BACKEND = "d1"` | D1 사용 |

D1 모드에서 `/api/jobs`(GET/POST), `/api/admin-delete`(작업 삭제), `/api/migrate-store-equipment`(작업 읽기)가 D1 을 쓴다.
`resync_token` 은 그대로 KV 에 있다. D1 모드에서는 KV 의 `jobs` / `deleted_jobs` / `deleted_threads` / `deleted_thread_children` 를 더 이상 읽거나 쓰지 않는다(지우지 않고 남겨 둠 = 되돌릴 때 비교용).

## 옮기는 순서 (직원이 저장하지 않는 저녁에)

아래 `NS=81fa2de1ce5147429aabd063c2e3dc67` (STORES_KV).

1. **D1 만들기** (한 번)
   ```
   npx wrangler d1 create work-jobs --location apac
   npx wrangler d1 execute work-jobs --remote --file scripts/jobs-d1/schema.sql
   ```
2. **1차 복사**
   ```
   mkdir -p ../_jobs_kv
   for k in jobs deleted_jobs deleted_threads deleted_thread_children; do
     npx wrangler kv key get $k --namespace-id $NS --remote > ../_jobs_kv/$k.json
   done
   node scripts/jobs-d1/kv-to-d1.mjs ../_jobs_kv ../_jobs_kv/migrate.sql
   npx wrangler d1 execute work-jobs --remote --file ../_jobs_kv/migrate.sql
   ```
   확인: `npx wrangler d1 execute work-jobs --remote --command "SELECT k, v FROM jobs_meta"` 의 `count` 가 스크립트가 출력한 `jobs` 수와 같아야 한다.
3. **전환**: `wrangler.toml` 의 `[[d1_databases]]` 주석을 풀고 `database_id` 를 1번 id 로 채운 뒤 `JOBS_BACKEND = "d1"` 로 바꿔 master 에 머지 → GitHub Actions 가 배포.
4. **2차 복사** (배포가 끝난 직후): 2번을 그대로 한 번 더. 1차 복사 뒤~전환 전에 KV 로 들어온 저장을 옮긴다.
   D1 쪽이 더 최신인 작업은 그대로 두고, D1 에서 지운 작업은 되살리지 않는다(여러 번 돌려도 안전).
5. **확인**
   - `/api/jobs` 의 작업 수 = `jobs_meta.count`
   - PC·모바일에서 작업 하나 저장 → 다른 기기에서 보임
   - Cloudflare 분석에서 `POST /api/jobs` 503 이 사라졌는지

작업 폴더(`../_jobs_kv` 등)는 **저장소 바깥**에 둔다. 실데이터가 들어 있고, 저장소 안에 두면 `wrangler pages deploy .` 로 수동 배포할 때 사이트에 그대로 공개된다. 끝나면 지운다.

## 되돌리기 (D1 → KV)

1. **D1 내용 받기**
   ```
   mkdir -p ../_jobs_d1 ../_jobs_back
   for t in jobs deleted_jobs deleted_threads deleted_thread_children; do
     npx wrangler d1 execute work-jobs --remote --json --command "SELECT data FROM $t ORDER BY rowid" > ../_jobs_d1/$t.rows.json
   done
   node scripts/jobs-d1/d1-to-kv.mjs ../_jobs_d1 ../_jobs_back
   for k in jobs deleted_jobs deleted_threads deleted_thread_children; do
     npx wrangler kv key put $k --path ../_jobs_back/$k.json --namespace-id $NS --remote
   done
   ```
2. `wrangler.toml` 의 `JOBS_BACKEND = "kv"` 로 바꿔 머지·배포.
3. **배포 직후 한 번 더 합치기**: 1번처럼 D1 을 다시 받고, 지금 KV 의 `jobs` 도 받아서 합친 뒤 넣는다.
   ```
   npx wrangler kv key get jobs --namespace-id $NS --remote > ../_jobs_d1/kv_now.json
   node scripts/jobs-d1/d1-to-kv.mjs ../_jobs_d1 ../_jobs_back ../_jobs_d1/kv_now.json
   npx wrangler kv key put jobs --path ../_jobs_back/jobs.json --namespace-id $NS --remote
   ```
   (같은 작업은 `updatedAt` 이 최신인 쪽, 한쪽에만 있는 작업은 포함)
4. D1 데이터베이스는 바로 지우지 말고 며칠 두었다가 정리.

## 무료 플랜 한도 (D1)

- 읽은 줄 하루 500만: 작업이 바뀐 뒤 처음 받는 GET 마다 작업 수(약 2,400줄)를 읽는다. 하루 저장 450번이면 약 110만 줄.
  바뀌지 않았으면 304(1줄). 같은 데이터센터 안에서는 Cache API 로 재사용.
- 쓴 줄 하루 10만: 저장 1번 = 작업 1줄 + 집계 줄 몇 개.
- 문자열 하나 2MB: 저장 묶음은 50만 자씩, GET 은 200줄씩 끊어 받는다.
