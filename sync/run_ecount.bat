@echo off
setlocal
set PYTHONIOENCODING=utf-8
set PYTHONUTF8=1
chcp 65001 > nul
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo [setup] Python venv 생성 중...
  python -m venv .venv
)
.venv\Scripts\python.exe -c "import openpyxl, requests" 2>nul || (
  echo [setup] 필요한 패키지 설치 중...
  .venv\Scripts\python.exe -m pip install --quiet --upgrade pip
  .venv\Scripts\python.exe -m pip install --quiet -r requirements.txt
)
.venv\Scripts\python.exe ecount_pull.py %* >> ecount.log 2>&1
set RC=%ERRORLEVEL%
echo === ecount.log 마지막 40줄 ===
powershell -NoProfile -Command "Get-Content ecount.log -Tail 40 -Encoding UTF8"
endlocal & exit /b %RC%
