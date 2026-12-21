# 매일 KST 07:00 이카운트 품목·창고별 재고·발주서 → work 자동 가져오기 (Windows 작업 스케줄러)
# 관리자 권한 PowerShell 에서: .\install_task.ps1
# 이카운트에는 아무것도 쓰지 않습니다 (읽기 전용). work 의 매장·작업 데이터도 바꾸지 않습니다.

$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
$bat  = Join-Path $here 'run_ecount.bat'

# 예전 작업(EcountDailySync: 거래처 API 로 매장 추가)은 이카운트에 거래처 조회 API 가 없어 동작하지 않으므로 지움.
if (Get-ScheduledTask -TaskName 'EcountDailySync' -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName 'EcountDailySync' -Confirm:$false
  Write-Host '[정리] 예전 EcountDailySync 작업을 지웠습니다.'
}

$action  = New-ScheduledTaskAction -Execute $bat -Argument 'daily' -WorkingDirectory $here
$trigger = New-ScheduledTaskTrigger -Daily -At 07:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries

Register-ScheduledTask `
  -TaskName 'EcountDailyPull' `
  -Description '매일 07:00 이카운트 품목·창고별 재고·발주서를 work 로 가져옴 (읽기 전용)' `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Force

Write-Host '[OK] EcountDailyPull 작업이 등록되었습니다. 매일 07:00 자동 실행.'
Write-Host '수동 실행: Get-ScheduledTask EcountDailyPull | Start-ScheduledTask'
