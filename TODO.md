# NeoRetail — 작업 계획 리스트

> 2026-12-23 에 master(`b1052c4`) 코드와 대조해 다시 정리함. 코드를 읽어 확인했고, A 는 병합·취소 함수와 서버 머지 코드를 가짜 매장으로 실행해 봤다. 운영 화면과 운영 데이터는 확인하지 않았다.
>
> `[x]` 완료 · `[ ]` + **일부** = 일부 완료(남은 일을 아래에 적음) · `[ ]` 미완료

## ✅ 완료된 작업

### 인프라 / 안정성
- [x] LINE 파싱 cron **3중 방어** — Cloudflare Worker(주) + GitHub Actions(보조) + endpoint 내 watchdog
- [x] 라인 알림 (giveup / many_errors / no_api_key / overflow / cron_stale)

### 매장 장비 DB (Plan B)
- [x] `store.equipment[]` 인스턴스 단위 + snapshot 모델 (`STORE_EQUIP_SCHEMA_VER=1`)
- [x] 헬퍼: `getStoreEquipment` / `addStoreEquipment` / `updateStoreEquipment` / `transferStoreEquipment` / `ingestJobEquipmentToStore` / `migrateJobEquipmentToStore` / `findCatalogByName`
- [x] 매장 상세 모달의 장비 패널 풀 재작성 (활성/이력 분리 + [편집] [상태변경] [+ 추가])
- [x] 작업 완료시 자동 적재 hook (`completeNewopen`)
- [x] **서버사이드 일괄 마이그레이션 endpoint** (`/api/migrate-store-equipment`)
  - `includeUncheckedPending` / `createMissingStores` / `fixShape` 옵션
- [x] 기존 데이터 전수 적재: **8개 매장 / 36 인스턴스**
- [x] 동기화 때 `equipment` 보존 — 지금은 `STORE_FIELD_POLICY` 의 `additive-by-id` 정책 (`app-01.js`, `sync.js`)

### UI 버그 수정
- [x] 대시보드 AS 미처리 → 풀폭 2열 카드 (모바일 1열)
- [x] 오늘 일정 클릭 시 중복 팝업 제거
- [x] 매장 상세에 ⚠ 카탈로그 끊김 표시

### Mockup 작성 (3개)
- [x] `preview/job-register-flow.html` — 5-step wizard
- [x] `preview/job-register-single.html` — 단일 페이지 PC 3-column + Mobile 폰프레임
- [x] `preview/store-detail-redesign.html` — 매장 상세 10-tab 재설계

---

## 🚧 진행 필요 작업

### 0. 매장 목록을 ops(관제)로 넘기기 — 미완료
- 방향(2026-12-23 사용자): 매장 목록 관리는 ops 로 넘긴다. ops 문서에도 매장 정보 원본은 관제로 정해져 있음(2026-12-18)
- 지금: work 코드에는 ops 와 이어진 곳이 없음. ops 에는 사업자번호로 매장을 찾고 잇는 API 가 있음
- [ ] 범위 결정 — 기본 정보(상호·사업자번호·주소·전화)는 ops 로, 담당자·메모·장비·작업은 어디에 둘지
- [ ] work 매장과 ops 매장 번호 잇기 (사업자번호가 없거나 지점이 여럿인 매장 처리 포함)
- [ ] work 가 ops 목록을 받아 쓰고, work 의 매장 등록·수정·병합은 끄기
- [ ] ops 쪽 매장 병합 기능 — 지금 ops 코드에는 없음

### A. 매장 병합 — 일부 완료, 0번으로 대체 예정

work 의 병합 코드를 고치기보다 0번에서 없애는 쪽을 권장. 아래는 알려진 문제 기록이고, 넘기기 전까지는 병합을 쓰지 않는 것이 안전하다.

- [ ] **일부** 병합 시 배열 데이터 흡수 (`app-08.js` `mergeStores`)
  - 됨: `equipment` / `contacts` / `memos` / `changeLog` / `aliases`
  - 남음: 매장 메모 `storeMemos[]` 는 옮기지 않음. 특이사항 `notes[]` 는 남는 매장에 이미 있으면 옮기지 않음
  - 남음: 빈 칸 채우기가 `address`·`phone` 만 보고, 화면이 실제로 쓰는 `addr`·`tel` 은 빠져 있음
- [x] 작업 재라우팅 — `storeId`, 정규화 이름, `aliases` 매칭
- [x] 매장 상세 작업 이력 — `storeId` 우선, 이름·`aliases` 는 정규화 후 정확 일치 (`app-07.js`)
- [ ] **흡수된 매장이 동기화 뒤 다시 나타남** (새로 확인)
  - 병합은 이 기기의 목록에서만 매장을 빼고 삭제 기록을 남기지 않음. 서버(`sync.js`)는 받은 목록에 없는 매장을 보존하므로 다음 동기화 때 돌아옴
  - 고칠 때 병합 취소가 그 삭제 기록을 함께 풀어야 함
- [ ] **일부** 병합 취소(undo) (`undoStoreMerge`)
  - 됨: 흡수 매장 복원, 작업 되돌리기. 동기화 전이면 장비·별칭도 되돌아감
  - 남음: 위 문제로 흡수된 매장이 다시 나타난 뒤에는 "동일 ID 매장이 이미 존재"로 취소가 막힘
  - 남음: 동기화 뒤 취소하면 장비·담당자·별칭이 합치기 정책 때문에 남은 매장에 다시 붙음
  - 남음: 흡수한 `memos`·`changeLog`, 전화번호 없는 담당자가 남은 매장에 그대로 있음
  - 남음: 두 매장에 같은 전화번호 담당자가 있었으면 남은 매장의 원래 담당자까지 지워짐

### B. 사용자가 정리할 부분 (개발 보류)
- [ ] **일부** 카테고리별 고유 필드 확정
  - 됨: 5개 업무(신규·AS·VAN·소모품·재고조사)의 핵심/금지 필드는 `CLAUDE.md` 에 있음
  - 남음: 12개로 나눌지, 5개를 유지할지 결정
- [ ] 각 카테고리의 필수/선택 필드 결정
- [ ] 진행 단계(`status`) 흐름 카테고리별 표준 정의

### C. 업무 등록 화면 — 일부 완료 (단일 페이지 mockup 은 구현 안 됨)

지금은 PC 공용 모달(`newJobModal`), 소모품·VAN 전용 모달, 모바일 업무별 화면(`m/*`)으로 등록한다.
열린 PR #15 가 A/S·용지·라벨용 새 등록 창을 만들고 있어, 단일 페이지를 새로 만들기 전에 어느 쪽으로 갈지 먼저 정해야 한다.

- [ ] PC 3-column 레이아웃
- [ ] **일부** Mobile 수직 섹션 레이아웃 — 업무별 화면으로는 있음. 하나로 합친 화면은 없음
- [ ] **일부** 카테고리별 동적 필드 — 업무 종류별로 칸을 나눠 보여 줌. 12개 chip 은 없음 (B 결정 필요)
- [x] 매장 자동완성 — `store2` 대신 공용 검색 `_searchStores` 로 구현 (PC·모바일)
- [ ] **일부** 매장 선택 시 진행중 업무 노출 + 이어 쓰기
  - 됨: PC 신규·AS 는 진행중 업무 안내와 요청 추가 버튼, 모바일 AS 는 기존 업무에 자동으로 합침
  - 남음: 모바일 신규·VAN·소모품
- [ ] **일부** 거래처 담당 ↔ `store.contacts[]`
  - 됨: 폼 → 매장 누적(PC 저장 시), 매장 → 폼 선택 목록(PC 신규·AS)
  - 남음: 모바일 AS 선택 목록은 화면만 있고 항상 비어 있음. 모바일은 용량 때문에 `contacts` 를 빼고 저장함 (`m-core.js` `_leanStores`)
  - 남음: VAN·소모품·모바일 신규 폼의 선택 목록
- [ ] **일부** 우선순위·일정·당사담당 — 일정과 담당은 있음. 우선순위 입력칸은 없음
- [x] LINE 메시지 자동 작성 + 보내기 전 수정 (`_openLineForJob`, `_openLineSendComposer`)
- [x] LINE 그룹 자동 선택 — 업무별 기본 채팅방 `categoryRooms`

### D. LINE 메시지 발송 — 발송은 완료, 루프 차단은 일부
- [x] `/api/line-send` endpoint 와 PC·모바일 발송 창
- [ ] **일부** 발송 전 해시 KV 저장 (TTL 10분)
  - 됨: `se_<hash>` 키로 저장. 값은 `'1'`
  - 남음: `{jobId, sentAt, by}` 는 저장하지 않음
  - 남음: 파일 링크를 붙여 보내면 실제 글과 해시를 만든 글이 달라 나중에 맞지 않음
- [ ] `line-webhook.js` 수신 시 해시 비교 → `processedStatus='self_echo'`
  - 먼저 확인: 우리가 보낸 글이 webhook 으로 실제로 돌아오는지 시험 방에서 한 번 보내 볼 것. LINE 문서의 webhook 발생 조건은 사용자 행동 위주이고 봇 자신의 글은 언급이 없음. 돌아오지 않으면 이 항목과 아래 항목은 필요 없음
- [ ] `line-parse-cron.js` 에서 `self_echo` skip
- [ ] **일부** 작업 상세 **발송 이력**
  - 됨: 발송 성공 시 작업의 `lineHistory[]` 에 기록. 재고조사는 목록에 발송 표시
  - 남음: 신규·AS·VAN·소모품 상세에 이력이 보이지 않음
  - 남음: 고쳐서 보낸 글이 아니라 처음 채워진 글이 기록됨 (재고조사 제외)
  - 남음: 모바일 AS 의 발송 횟수는 저장하는 곳이 없는 `lineSent`/`lineLog` 를 읽어 항상 0

### E. 매장 상세 모달 재설계 — 일부 완료
- [x] 탭 구조 — 10-tab 대신 `preview/store-detail-final.html` 의 8-tab 으로 구현 (진행 중 / 매장정보 / 신규 / AS / VAN / 업무기록 / 소모품 / 메모)
  - 라벨·출고·택배는 소모품, 설치장비는 매장정보 탭에 들어감. 상담 탭은 없음
- [ ] 탭 lazy 렌더링 + URL hash 상태 보존 — 지금은 열 때 모든 탭을 그리고 항상 첫 탭에서 시작
- [ ] 탭별 필터 (카테고리 / 완료여부 / 년도) — AS 전체보기 버튼만 있음
- [ ] **일부** 진행 업무 탭 — 모든 카테고리 통합은 됨. 진행률 bar 는 없음

### F. 자산 관리 강화 (Plan B 후속) — 미완료
- [ ] stub 매장 정보 보완 UI — `autoCreated` 는 서버 표시와 진단 API 건수만 있고 화면이 없음
- [ ] 매장 장비 이전 UI — `transferStoreEquipment` 함수는 있으나 부르는 화면이 없음
- [ ] 장비 인스턴스 검색 (전체 매장 대상) — 장비 화면의 검색은 재고 품목용

### G. 거래처 담당 통합 — PC 완료, 모바일 남음
- [x] `store.contacts[]` 스키마 (이름·직책·전화·이메일·대표. `linkedFrom` 대신 `sourceJobId`)
- [x] 작업 등록 폼 → 매장 DB 자동 누적 (`ingestJobContactsToStore`)
- [x] PC 매장 상세 담당자 추가·수정·삭제·대표 지정
- [ ] 모바일 매장 상세의 담당자 화면 — `contacts` 를 모바일에서 어떻게 받아 올지 먼저 정해야 함. 지금은 모바일에서 등록한 담당자는 PC 화면이 열릴 때 매장에 합쳐짐

### H. 카테고리 v2 마이그레이션 (장기) — 미완료, 코드 없음
- [ ] `categoryV2` 추가 필드 도입 (구 `lineCategory` 유지)
- [ ] CATEGORY_MIGRATION_MAP 매핑 테이블
- [ ] 점진적 배치 마이그레이션 (cron)
- [ ] 관리자 v1/v2 토글 UI

---

## 🎯 권장 순서

```
1. 매장 목록을 ops 로 넘기기 — 범위 결정부터        ← 병합 문제도 여기서 해결 (0, A)
2. LINE 발송 이력 표시, 자기 글 수신 여부 시험      ← 작은 작업 (D)
3. 결정: 업무 분류와 등록 화면 방향 (PR #15 와 함께) ← 사용자 (B, C)
4. 장비 이전 화면, 매장 담당자·상세 화면           ← 1번 범위가 정해진 뒤 (F, G, E)
5. 카테고리 v2 (장기)                               (H)
```
