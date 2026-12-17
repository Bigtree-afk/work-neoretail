"""
이카운트 Open API → work.neoretail.net 매장 "없는 매장만 추가".

기존 매장은 절대 바꾸지 않는다. work 에 없는 거래처만 새 매장으로 추가한다.
(예전에는 거래처 전체를 /api/sync 로 보내 기존 매장의 상호·주소·메모·상태까지 덮어썼다.)

흐름:
  1) 이카운트 로그인 → 거래처(GetBasicCust) 조회
  2) GET /api/stores 로 work 매장의 거래처코드를 받아, 이미 있는 코드는 PC 에서 먼저 제외
  3) 남은 거래처만 POST /api/stores-add-ecount 로 보냄
     서버가 거래처코드·사업자번호·상호·삭제 기록으로 한 번 더 확인하고, 정말 없는 매장만 끝에 붙인다.
  남은 거래처가 0건이면 서버에 쓰지 않는다.

매일 KST 07:00 Windows 작업 스케줄러로 실행 (install_task.ps1).
수기 실행: `python sync_ecount.py` 또는 `run_sync.bat`.
미리보기:  `python sync_ecount.py --dry-run`  — 추가될 매장 목록만 보여주고 아무것도 저장하지 않음.

환경변수 (.env 또는 OS):
  ECOUNT_COM_CODE        회사 코드
  ECOUNT_USER_ID         API 사용자 ID
  ECOUNT_API_CERT_KEY    테스트/운영 인증키
  ECOUNT_ZONE            (선택) zone 코드 — 비우면 Zone API로 자동 조회
  WORK_BASE_URL          (선택) 기본 https://work.neoretail.net
                         예전 SYNC_URL(…/api/sync)만 있으면 그 앞부분을 씀
  SYNC_SECRET            work 사이트(Cloudflare)와 공유하는 시크릿
  SYNC_DRY_RUN           (선택) 1 이면 --dry-run 과 같음
"""

from __future__ import annotations
import os
import sys
import json
import traceback
from datetime import datetime
from pathlib import Path

# Windows cp949 콘솔에서도 UTF-8 출력
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

import requests

# .env 자동 로드 (python-dotenv 없으면 수동 파싱)
ENV_PATH = Path(__file__).with_name('.env')
if ENV_PATH.exists():
    try:
        from dotenv import load_dotenv  # type: ignore
        load_dotenv(ENV_PATH)
    except ImportError:
        for line in ENV_PATH.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            os.environ.setdefault(k.strip(), v.strip())


def env(key: str, *, required: bool = True, default: str = '') -> str:
    val = os.environ.get(key, default).strip()
    if required and not val:
        raise SystemExit(f'[ERR] 환경변수 {key} 누락 - sync/.env 또는 시스템 환경변수에 설정하세요.')
    return val


def log(msg: str) -> None:
    ts = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    try:
        print(f'[{ts}] {msg}', flush=True)
    except UnicodeEncodeError:
        # 콘솔 인코딩 호환 안 되는 문자는 ASCII로 강제
        print(f'[{ts}] {msg.encode("ascii", "replace").decode("ascii")}', flush=True)


def post_json(url: str, *, params=None, body=None, timeout=30) -> dict:
    """POST + JSON 응답 파싱. 실패 시 응답 본문까지 출력."""
    log(f'POST {url}')
    if params: log(f'  params={params}')
    if body: log(f'  body={json.dumps(body, ensure_ascii=False)[:300]}')
    res = requests.post(url, params=params, json=body, timeout=timeout)
    log(f'  -> HTTP {res.status_code}')
    txt = res.text
    if len(txt) > 500:
        log(f'  resp(앞500): {txt[:500]}...')
    else:
        log(f'  resp: {txt}')
    if res.status_code != 200:
        raise RuntimeError(f'HTTP {res.status_code}: {txt[:300]}')
    try:
        return res.json()
    except Exception:
        raise RuntimeError(f'JSON 파싱 실패: {txt[:300]}')


# ── 이카운트 API ──────────────────────────────────────

# 시도해 볼 Zone API 엔드포인트 (이카운트가 종종 경로를 바꿈)
ZONE_ENDPOINTS = [
    'https://oapi.ecounterp.com/OAPI/V2/Zone/ZoneInfo',
    'https://oapi.ecounterp.com/OAPI/V2/Zone/GetZoneInfo',
    'https://oapi.ecounterp.com/OAPI/V2/Zone',
    'https://oapi.ecountapi.com/OAPI/V2/Zone',
]


def get_zone(com_code: str) -> str:
    """회사 코드로 zone 조회. 여러 후보 엔드포인트 시도."""
    last_err = None
    for url in ZONE_ENDPOINTS:
        try:
            log(f'zone 조회 시도 -> {url}')
            data = post_json(url, body={'COM_CODE': com_code})
            zone = ((data.get('Data') or {}).get('ZONE')
                    or (data.get('Data') or {}).get('Zone')
                    or data.get('ZONE') or '')
            if zone:
                log(f'  -> zone={zone}')
                return str(zone)
            log(f'  zone 응답에 ZONE 키 없음. 데이터: {data}')
        except Exception as e:
            last_err = e
            log(f'  실패: {e}')
    raise RuntimeError(f'모든 Zone 엔드포인트 실패. last={last_err}')


def zone_base_urls(zone: str):
    """Zone-prefixed 후보 base URL 목록 (404 회피용 자동 fallback)."""
    z = zone or ''
    return [
        f'https://oapi{z}.ecounterp.com',
        f'https://oapi{z.lower()}.ecounterp.com',
        f'https://oapi{z}.ecount.com',
        f'https://oapi{z.lower()}.ecount.com',
        f'https://sboapi{z}.ecounterp.com',
        f'https://sboapi{z.lower()}.ecounterp.com',
        f'https://sboapi{z}.ecount.com',
        f'https://sboapi{z.lower()}.ecount.com',
    ]


def call_with_fallback(zone: str, path: str, *, params=None, body=None, timeout=30) -> dict:
    """Zone subdomain 후보를 순차 시도. 200 응답이 나오면 반환."""
    last = None
    for base in zone_base_urls(zone):
        url = base + path
        log(f'시도 -> {url}')
        try:
            res = requests.post(url, params=params, json=body, timeout=timeout)
        except Exception as e:
            last = f'connection error: {e}'
            log(f'  실패: {last}')
            continue
        log(f'  HTTP {res.status_code}')
        if res.status_code == 200:
            txt = res.text
            log(f'  resp(앞300): {txt[:300]}')
            try:
                return res.json()
            except Exception as e:
                last = f'json parse: {e}'
                continue
        last = f'HTTP {res.status_code}: {res.text[:200]}'
    raise RuntimeError(f'모든 zone 호스트 실패. last={last}')


def call_paths_with_fallback(zone: str, paths, *, params=None, body=None, timeout=30) -> dict:
    """여러 경로 후보 × 여러 호스트 후보 조합으로 시도."""
    last = None
    for path in paths:
        try:
            return call_with_fallback(zone, path, params=params, body=body, timeout=timeout)
        except RuntimeError as e:
            last = e
            log(f'  경로 {path} 전체 실패, 다음 경로로...')
            continue
    raise RuntimeError(f'모든 경로 실패. last={last}')


def login(zone: str, com_code: str, user_id: str, api_cert_key: str) -> str:
    log('OAPI 로그인...')
    body = {
        'COM_CODE': com_code,
        'USER_ID': user_id,
        'API_CERT_KEY': api_cert_key,
        'LAN_TYPE': 'ko-KR',
        'ZONE': zone,
    }
    data = call_paths_with_fallback(
        zone,
        ['/OAPI/V2/OAPILogin', '/OAPI/V2/OAPILogin/Login', '/OAPI/V2/Login'],
        body=body,
    )
    sid = ((data.get('Data') or {}).get('Datas') or {}).get('SESSION_ID') \
        or (data.get('Data') or {}).get('SESSION_ID') \
        or data.get('SESSION_ID')
    if not sid:
        raise RuntimeError(f'로그인 실패: SESSION_ID 없음. data={data}')
    log(f'  -> 세션 발급 완료 (sid={str(sid)[:8]}...)')
    return sid


def fetch_customers(zone: str, session_id: str) -> list[dict]:
    log('거래처(GetBasicCust) 조회...')
    payload = call_paths_with_fallback(
        zone,
        ['/OAPI/V2/AccountBasic/GetBasicCust', '/OAPI/V2/GetBasicCust', '/OAPI/V2/AccountBasic'],
        params={'SESSION_ID': session_id},
        body={'SEARCH_FLAG': '1'},
        timeout=120,
    )
    rows = ((payload.get('Data') or {}).get('Result')) or payload.get('Data') or []
    if isinstance(rows, dict):
        rows = rows.get('Result') or []
    log(f'  -> {len(rows)}건 수신')
    return rows


# ── 매핑 ──────────────────────────────────────────────

def pick(d: dict, *keys: str, default: str = '') -> str:
    for k in keys:
        v = d.get(k)
        if v not in (None, ''):
            return str(v).strip()
    return default


def map_to_store(c: dict) -> dict | None:
    """이카운트 거래처 → 추가 요청용 매장 정보. 거래처코드·사업자번호가 모두 없으면 None.

    저장되는 매장 객체(id·메모·상태·등록일 등)는 서버(/api/stores-add-ecount)가 만든다.
    """
    biz = pick(c, 'BUSINESS_NO', 'BIZ_NO', 'TAX_NO')
    biz_digits = ''.join(ch for ch in biz if ch.isdigit())
    code = pick(c, 'CUST_CD', 'CUST', 'CUST_CODE') or (biz_digits if len(biz_digits) == 10 else '')
    if not code:
        return None
    return {
        'code': code,
        'name': pick(c, 'CUST_DES', 'CUST_NAME', 'CUST_NM'),
        'ceo':  pick(c, 'BOSS_NAME', 'CEO_NAME', 'PRES_NAME'),
        'tel':  pick(c, 'TEL', 'PHONE', 'TEL_NUM'),
        'biz':  biz,
        'addr': pick(c, 'ADDR', 'ADDRESS', 'ADDR1'),
    }


def existing_codes(stores: list[dict]) -> set[str]:
    out = set()
    for s in stores or []:
        c = s.get('code')
        if c is not None and str(c).strip():
            out.add(str(c).strip())
    return out


def prefilter_new(candidates: list[dict], codes: set[str]) -> list[dict]:
    """work 에 같은 거래처코드가 이미 있는 거래처는 빼고, 요청 안 중복 코드도 한 번만."""
    seen = set()
    out = []
    for c in candidates:
        code = c['code']
        if code in codes or code in seen:
            continue
        seen.add(code)
        out.append(c)
    return out


# ── work 사이트 ───────────────────────────────────────

def base_url() -> str:
    b = env('WORK_BASE_URL', required=False)
    if not b:
        legacy = env('SYNC_URL', required=False)
        if legacy and '/api/' in legacy:
            b = legacy.split('/api/', 1)[0]
    return (b or 'https://work.neoretail.net').rstrip('/')


def fetch_work_stores(base: str, secret: str) -> list[dict]:
    log(f'work 매장 목록 조회 → {base}/api/stores')
    res = requests.get(
        f'{base}/api/stores',
        headers={'authorization': f'Bearer {secret}'},
        timeout=60,
    )
    if res.status_code != 200:
        raise RuntimeError(f'work /api/stores {res.status_code}: {res.text[:300]}')
    data = res.json()
    stores = data.get('stores') if isinstance(data, dict) else data
    if not isinstance(stores, list) or not stores:
        # 빈 목록이면 전부 "새 매장"으로 보일 수 있어 중단 (안전장치)
        raise RuntimeError('work 매장 목록이 비어 있어 중단합니다 (안전장치).')
    log(f'  -> work 매장 {len(stores)}곳')
    return stores


def add_missing(base: str, secret: str, stores: list[dict], dry_run: bool) -> dict:
    log(f'{"[미리보기] " if dry_run else ""}새 매장 후보 {len(stores)}건 → {base}/api/stores-add-ecount')
    res = requests.post(
        f'{base}/api/stores-add-ecount',
        headers={
            'authorization': f'Bearer {secret}',
            'content-type': 'application/json',
        },
        json={'stores': stores, 'dryRun': dry_run, 'source': 'ecount-oapi'},
        timeout=60,
    )
    if res.status_code != 200:
        raise RuntimeError(f'work /api/stores-add-ecount {res.status_code}: {res.text[:300]}')
    return res.json()


# ── 메인 ───────────────────────────────────────────────

def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    dry_run = '--dry-run' in argv or env('SYNC_DRY_RUN', required=False) in ('1', 'true', 'yes')

    com_code = env('ECOUNT_COM_CODE')
    user_id = env('ECOUNT_USER_ID')
    api_key = env('ECOUNT_API_CERT_KEY')
    zone_override = env('ECOUNT_ZONE', required=False)
    sync_secret = env('SYNC_SECRET')
    base = base_url()

    log('=' * 50)
    log(f'이카운트 → work 새 매장 추가 시작{" (미리보기, 저장 안 함)" if dry_run else ""}')

    zone = zone_override or get_zone(com_code)
    sid = login(zone, com_code, user_id, api_key)
    raw = fetch_customers(zone, sid)

    mapped = [map_to_store(c) for c in raw]
    candidates = [m for m in mapped if m]
    no_key = len(mapped) - len(candidates)
    if no_key:
        log(f'  거래처코드·사업자번호 둘 다 없는 거래처 {no_key}건은 건너뜀')

    # 빈 결과 보호
    if not candidates:
        log('[WARN] 거래처 0건 - 아무것도 하지 않음 (안전장치).')
        return 0

    work_stores = fetch_work_stores(base, sync_secret)
    new_ones = prefilter_new(candidates, existing_codes(work_stores))
    log(f'  이카운트 거래처 {len(candidates)}건 중 work 에 거래처코드가 없는 것 {len(new_ones)}건')

    if not new_ones:
        log('[OK] 새로 추가할 매장 없음.')
        return 0

    result = add_missing(base, sync_secret, new_ones, dry_run)
    names = ', '.join(f"{a.get('name')}({a.get('code')})" for a in result.get('addedList', [])[:50])
    verb = '추가될' if dry_run else '추가한'
    log(f'[OK] {verb} 매장 {result.get("added", 0)}곳: {names}')
    log(f'     건너뜀: {result.get("skipped")}')
    if result.get('idCollisions'):
        log(f'     id 가 겹쳐 다른 id 로 추가: {result.get("idCollisions")}')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:
        log(f'[ERR] 오류: {e}')
        traceback.print_exc()
        sys.exit(1)
