"""
이카운트 Open API 클라이언트 (읽기 전용으로만 사용) — 2026-12-21

이카운트 공식 Open API 에서 "조회"는 4가지뿐이다 (2026-12 확인):
  - 품목 조회            /OAPI/V2/InventoryBasic/GetBasicProductsList            (10분에 1회)
  - 재고현황             /OAPI/V2/InventoryBalance/GetListInventoryBalanceStatus  (10분에 1회)
  - 창고별 재고현황       /OAPI/V2/InventoryBalance/GetListInventoryBalanceStatusByLocation (10분에 1회)
  - 발주서 조회           /OAPI/V2/Purchases/GetPurchasesOrderList                (10분에 1회, 최대 30일)
거래처(매장)·판매(납품)·출고 조회 API 는 없다 → 이카운트에서 엑셀로 내려받아 ecount_pull.py 로 올린다.
이 파일에는 이카운트에 쓰는(Save*) 호출을 넣지 않는다.

호스트
  Zone:  https://oapi.ecount.com/OAPI/V2/Zone   (테스트: https://sboapi.ecount.com/...)
  그 외: https://oapi{zone}.ecount.com          (테스트: https://sboapi{zone}.ecount.com), zone 은 소문자
SESSION_ID 는 URL 쿼리로만 보낸다 (본문에 넣으면 안 됨).

실서버 호출 제한: Zone·로그인·목록 조회 각각 10분에 1회. 넘으면 HTTP 412 (또는 302).
그래서 Zone 은 .env 의 ECOUNT_ZONE 로 고정할 수 있고, 로그인 세션은 sync/.ecount_session.json 에
잠깐 저장해 재사용한다 (인증키는 저장하지 않음).
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Callable

import requests

HERE = Path(__file__).resolve().parent
SESSION_FILE = HERE / '.ecount_session.json'
SESSION_REUSE_SEC = 20 * 60  # ERP 자동 로그아웃보다 짧게

PATH_ZONE = '/OAPI/V2/Zone'
PATH_LOGIN = '/OAPI/V2/OAPILogin'
PATH_PRODUCTS = '/OAPI/V2/InventoryBasic/GetBasicProductsList'
PATH_STOCK = '/OAPI/V2/InventoryBalance/GetListInventoryBalanceStatus'
PATH_STOCK_BY_LOC = '/OAPI/V2/InventoryBalance/GetListInventoryBalanceStatusByLocation'
PATH_PO = '/OAPI/V2/Purchases/GetPurchasesOrderList'


class EcountError(RuntimeError):
    pass


class EcountRateLimited(EcountError):
    pass


class EcountSessionError(EcountError):
    pass


class EcountLoginError(EcountError):
    """로그인 자체가 안 됨 (인증키·서버 설정 문제) → 나머지 조회도 시도하지 않는다."""
    pass


def _noop(msg: str) -> None:
    pass


class EcountClient:
    def __init__(self, com_code: str, user_id: str, api_key: str, *, zone: str = '',
                 server: str = 'live', log: Callable[[str], None] = _noop,
                 http=None, session_file: Path | None = SESSION_FILE, timeout: int = 120):
        if server not in ('live', 'test'):
            raise ValueError("server 는 'live' 또는 'test'")
        self.com_code = com_code
        self.user_id = user_id
        self._api_key = api_key
        self.zone = (zone or '').strip()
        self.server = server
        self.log = log
        self.http = http or requests
        self.session_file = session_file
        self.timeout = timeout
        self.session_id = ''

    # ── 호스트 ───────────────────────────────────────
    def _root_host(self) -> str:
        return 'https://sboapi.ecount.com' if self.server == 'test' else 'https://oapi.ecount.com'

    def _zone_host(self) -> str:
        z = self.zone.lower()
        return f'https://sboapi{z}.ecount.com' if self.server == 'test' else f'https://oapi{z}.ecount.com'

    # ── 저수준 호출 ──────────────────────────────────
    def _post(self, url: str, body: dict, *, what: str) -> dict:
        try:
            res = self.http.post(url, json=body, timeout=self.timeout, allow_redirects=False)
        except Exception as e:  # 네트워크
            raise EcountError(f'{what}: 연결 실패 ({e})')
        if res.status_code in (412, 302):
            raise EcountRateLimited(
                f'{what}: 이카운트 호출 제한에 걸렸습니다 (HTTP {res.status_code}). '
                f'실서버는 같은 조회를 10분에 1번만 허용합니다. 10분 뒤 다시 실행하세요.')
        if res.status_code == 404:
            raise EcountError(f'{what}: API 경로가 없습니다 (HTTP 404) — {url.split("?")[0]}')
        if res.status_code != 200:
            raise EcountError(f'{what}: HTTP {res.status_code} {res.text[:200]}')
        try:
            data = res.json()
        except Exception:
            raise EcountError(f'{what}: JSON 이 아닌 응답 {res.text[:200]}')
        status = str(data.get('Status', ''))
        if status != '200':
            err = data.get('Error') or {}
            msg = str(err.get('Message') or '') + (f" ({err.get('MessageDetail')})" if err.get('MessageDetail') else '')
            if any(k in msg for k in ('세션', 'SESSION', 'Session', '로그인')):
                raise EcountSessionError(f'{what}: {msg}')
            raise EcountError(f'{what}: 이카운트 오류 Status={status} Code={err.get("Code")} {msg}')
        return data

    # ── Zone / 로그인 ────────────────────────────────
    def ensure_zone(self) -> str:
        if self.zone:
            return self.zone
        self.log('Zone 조회...')
        data = self._post(self._root_host() + PATH_ZONE, {'COM_CODE': self.com_code}, what='Zone 조회')
        zone = str(((data.get('Data') or {}).get('ZONE')) or '').strip()
        if not zone:
            raise EcountError(f'Zone 응답에 ZONE 이 없습니다: {data}')
        self.zone = zone
        self.log(f'  -> ZONE={zone}  (다음부터 .env 에 ECOUNT_ZONE={zone} 를 넣으면 이 호출을 건너뜁니다)')
        return zone

    def _load_cached_session(self) -> str:
        if not self.session_file or not self.session_file.exists():
            return ''
        try:
            c = json.loads(self.session_file.read_text(encoding='utf-8'))
        except Exception:
            return ''
        if (c.get('com_code') == self.com_code and c.get('user_id') == self.user_id
                and c.get('server') == self.server and c.get('zone') == self.zone
                and time.time() - float(c.get('saved_at') or 0) < SESSION_REUSE_SEC):
            return str(c.get('session_id') or '')
        return ''

    def _save_session(self) -> None:
        if not self.session_file:
            return
        try:
            self.session_file.write_text(json.dumps({
                'com_code': self.com_code, 'user_id': self.user_id, 'server': self.server,
                'zone': self.zone, 'session_id': self.session_id, 'saved_at': time.time(),
            }), encoding='utf-8')
        except Exception:
            pass

    def _forget_session(self) -> None:
        self.session_id = ''
        try:
            if self.session_file and self.session_file.exists():
                self.session_file.unlink()
        except Exception:
            pass

    def login(self, *, force: bool = False) -> str:
        self.ensure_zone()
        if not force:
            cached = self._load_cached_session()
            if cached:
                self.session_id = cached
                self.log('로그인 세션 재사용 (20분 이내)')
                return cached
        self.log('이카운트 로그인...')
        data = self._post(self._zone_host() + PATH_LOGIN, {
            'COM_CODE': self.com_code,
            'USER_ID': self.user_id,
            'API_CERT_KEY': self._api_key,
            'LAN_TYPE': 'ko-KR',
            'ZONE': self.zone,
        }, what='로그인')
        d = data.get('Data') or {}
        sid = (d.get('Datas') or {}).get('SESSION_ID') or d.get('SESSION_ID')
        if not sid:
            code = str(d.get('Code') or '')
            msg = str(d.get('Message') or '')
            if '테스트' in msg and self.server == 'live':
                hint = '테스트용 인증키입니다 → sync\\.env 에 ECOUNT_SERVER=test 를 넣고 다시 실행하세요.'
            elif self.server == 'test':
                hint = '테스트 서버로 로그인하지 못했습니다. 실서버 인증키라면 ECOUNT_SERVER=live 로 바꾸세요.'
            else:
                hint = '회사코드·ID·인증키와 ECOUNT_SERVER(live/test)를 확인하세요.'
            raise EcountLoginError(f'로그인 실패 (Code={code}) {msg} — {hint}')
        self.session_id = str(sid)
        self._save_session()
        self.log('  -> 로그인 완료')
        return self.session_id

    # ── 조회 ────────────────────────────────────────
    def _query(self, path: str, body: dict, *, what: str) -> dict:
        if not self.session_id:
            self.login()
        url = f'{self._zone_host()}{path}?SESSION_ID={self.session_id}'
        try:
            data = self._post(url, body, what=what)
        except EcountSessionError:
            self.log('  세션이 끝나 다시 로그인합니다')
            self._forget_session()
            self.login(force=True)
            url = f'{self._zone_host()}{path}?SESSION_ID={self.session_id}'
            data = self._post(url, body, what=what)
        d = data.get('Data') or {}
        qi = d.get('QUANTITY_INFO')
        if qi:
            self.log(f'  허용량: {qi}')
        return d

    @staticmethod
    def _rows(d: dict) -> list[dict]:
        rows = d.get('Result')
        if isinstance(rows, dict):
            rows = rows.get('Result') or []
        return [r for r in (rows or []) if isinstance(r, dict)]

    def products(self) -> list[dict]:
        """품목 전체 (모든 품목구분)."""
        self.log('품목 조회...')
        d = self._query(PATH_PRODUCTS, {}, what='품목 조회')
        rows = self._rows(d)
        self.log(f'  -> 품목 {len(rows)}건')
        return rows

    def stock_by_location(self, base_date: str) -> list[dict]:
        """창고별 재고 (사용중단 품목·사용중단 창고 포함)."""
        self.log(f'창고별 재고 조회 (기준일 {base_date})...')
        d = self._query(PATH_STOCK_BY_LOC, {
            'BASE_DATE': base_date,
            'DEL_GUBUN': 'Y',
            'DEL_LOCATION_YN': 'Y',
        }, what='창고별 재고 조회')
        rows = self._rows(d)
        tc = d.get('TotalCnt')
        self.log(f'  -> {len(rows)}건' + (f' (TotalCnt={tc})' if tc not in (None, '') else ''))
        return rows

    def purchase_orders(self, date_from: str, date_to: str, page_size: int = 100) -> tuple[list[dict], int]:
        """발주서 (최대 30일, 1페이지 = 최대 100건. 10분 제한 때문에 한 번에 1페이지만)."""
        self.log(f'발주서 조회 {date_from}~{date_to}...')
        d = self._query(PATH_PO, {
            'PROD_CD': '',
            'CUST_CD': '',
            'ListParam': {  # 기간·페이지는 ListParam 안에 넣어야 한다 (밖에 두면 "데이터 입력에 오류")
                'PAGE_CURRENT': 1,
                'PAGE_SIZE': page_size,
                'BASE_DATE_FROM': date_from,
                'BASE_DATE_TO': date_to,
            },
        }, what='발주서 조회')
        rows = self._rows(d)
        try:
            total = int(float(d.get('TotalCnt') or len(rows)))
        except Exception:
            total = len(rows)
        self.log(f'  -> {len(rows)}건 / 전체 {total}건')
        return rows, total


def client_from_env(log: Callable[[str], None] = _noop) -> EcountClient:
    def need(k: str) -> str:
        v = os.environ.get(k, '').strip()
        if not v:
            raise SystemExit(f'[ERR] 환경변수 {k} 누락 - sync/.env 에 설정하세요.')
        return v
    server = (os.environ.get('ECOUNT_SERVER', 'live').strip().lower() or 'live')
    if server not in ('live', 'test'):
        raise SystemExit("[ERR] ECOUNT_SERVER 는 live 또는 test 만 됩니다.")
    return EcountClient(
        need('ECOUNT_COM_CODE'), need('ECOUNT_USER_ID'), need('ECOUNT_API_CERT_KEY'),
        zone=os.environ.get('ECOUNT_ZONE', '').strip(), server=server, log=log,
    )
