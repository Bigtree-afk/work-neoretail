# 이카운트 → work 새 매장 추가

이카운트 거래처 중 **work 에 없는 매장만** 새로 추가합니다. 기존 매장(상호·주소·메모·상태·담당자 등)은 바꾸지 않습니다.

## 사무실 PC 설정 (처음 한 번)

1. Python 3.10 이상 설치 (설치 화면에서 "Add python.exe to PATH" 체크).
2. 이 `sync` 폴더에 `.env` 파일을 만들고 아래를 채웁니다. (`.env` 는 git 에 올리지 않습니다.)

   ```
   ECOUNT_COM_CODE=회사코드
   ECOUNT_USER_ID=API사용자ID
   ECOUNT_API_CERT_KEY=이카운트 Open API 인증키
   SYNC_SECRET=work 사이트(Cloudflare Pages) 의 SYNC_SECRET 과 같은 값
   # 선택: ECOUNT_ZONE=존코드 (비우면 자동 조회)
   ```

3. 미리보기 — 아무것도 저장하지 않고 추가될 매장만 `sync.log` 에 적습니다.

   ```
   run_sync.bat --dry-run
   ```

4. 목록이 맞으면 관리자 PowerShell 에서 `.\install_task.ps1` → 매일 07:00 자동 실행.
   지금 바로 한 번: `Get-ScheduledTask EcountDailySync | Start-ScheduledTask`

## 판단 기준

이카운트 거래처가 아래 중 하나라도 맞으면 "이미 있음"으로 보고 추가하지 않습니다.
- 같은 거래처코드의 매장이 있음
- 거래처코드 없이 등록된 매장과 사업자번호가 같음
- 거래처코드 없이 등록된 매장과 상호가 같음 (공백·대소문자 무시)
- 그 매장을 work 에서 삭제한 기록(deleted_stores)이 있음

사업자번호만 같고 기존 매장들이 모두 다른 거래처코드를 가지면 직영점·지점으로 보고 추가합니다.
새 매장의 메모는 `이카운트 자동 추가`, 매장 등록일은 추가한 날(KST)입니다.
마지막 추가 결과는 KV 키 `ecount_add_log` 에 남습니다.
