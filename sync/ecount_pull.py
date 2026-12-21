"""
이카운트 → work 데이터 가져오기 (읽기 전용) — 2026-12-21

이카운트에는 아무것도 쓰지 않는다. work 사이트의 기존 매장·작업 데이터도 건드리지 않는다.
가져온 데이터는 work 의 별도 저장소(/api/ecount-data)에만 올라가고, 화면은 /ecount.html.

사용법 (sync 폴더에서, run_ecount.bat 를 쓰면 로그가 ecount.log 에 남음)
  run_ecount.bat pull                     이카운트 API → out\\ 폴더에 저장 (work 에는 안 올림 = 미리보기)
  run_ecount.bat pull --only items        품목만 (items, stock, po 중 골라서, 쉼표로)
  run_ecount.bat sales 판매현황.xlsx       판매현황 엑셀 → out\\sales.json (매장별 납품 내역)
  run_ecount.bat customers 거래처.xlsx     거래처 엑셀 → out\\customers.json
  run_ecount.bat push --dry-run           out\\ 의 파일을 work 에 올려도 되는지만 확인 (저장 안 함)
  run_ecount.bat push                     out\\ 의 파일을 work 에 올림
  run_ecount.bat daily                    pull + push (작업 스케줄러용, 품목·재고·발주서만)

out\\ 폴더에는 미리보기용 CSV(엑셀로 열림)도 같이 생긴다:
  품목_분류미리보기.csv, 재고_창고별.csv, 납품내역_미리보기.csv

이카운트 실서버 호출 제한: 같은 조회는 10분에 1번. pull 을 연달아 두 번 하면 두 번째는 막힌다.
그래서 pull(가져오기)과 push(올리기)를 나눠 두었다 — pull 결과를 확인한 뒤 push 만 하면 된다.

환경변수 (sync\\.env)
  ECOUNT_COM_CODE, ECOUNT_USER_ID, ECOUNT_API_CERT_KEY   이카운트
  ECOUNT_SERVER   live(기본) 또는 test — 테스트 인증키는 test 서버에서만 됨
  ECOUNT_ZONE     (선택) 한 번 조회된 Zone 을 적어 두면 Zone 호출 생략
  SYNC_SECRET     work 사이트와 같은 값 (push 할 때만 필요)
  WORK_BASE_URL   (선택) 기본 https://work.neoretail.net
"""

from __future__ import annotations

import csv
import json
import os
import sys
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out'
KST = timezone(timedelta(hours=9))

# .env 로드
_env = HERE / '.env'
if _env.exists():
    try:
        from dotenv import load_dotenv  # type: ignore
        load_dotenv(_env)
    except ImportError:
        for line in _env.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                os.environ.setdefault(k.strip(), v.strip())

import ecount_model as M  # noqa: E402

KINDS_API = ('items', 'stock', 'po')
LAST_PULL_OK: list[str] = []
KINDS_ALL = ('items', 'stock', 'po', 'sales', 'customers')


def log(msg: str) -> None:
    print(f'[{datetime.now().strftime("%Y-%m-%d %H:%M:%S")}] {msg}', flush=True)


def now_kst() -> datetime:
    return datetime.now(KST)


def write_json(kind: str, payload: dict) -> Path:
    OUT.mkdir(exist_ok=True)
    p = OUT / f'{kind}.json'
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(p)
    return p


def write_csv(name: str, header: list[str], rows: list[list]) -> Path:
    OUT.mkdir(exist_ok=True)
    p = OUT / name
    with open(p, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    return p


def envelope(kind: str, rows: list, source: str, **extra) -> dict:
    return {'kind': kind, 'syncedAt': now_kst().isoformat(timespec='seconds'), 'source': source,
            'count': len(rows), **extra, 'rows': rows}


def load_out(kind: str) -> dict | None:
    p = OUT / f'{kind}.json'
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding='utf-8'))


# ── pull (이카운트 API → out\) ──────────────────────────

def summarize_by(rows: list[dict], key: str) -> str:
    cnt: dict[str, int] = {}
    for r in rows:
        cnt[r.get(key) or '-'] = cnt.get(r.get(key) or '-', 0) + 1
    return ', '.join(f'{k} {v}' for k, v in sorted(cnt.items(), key=lambda x: -x[1]))


def cmd_pull(only: list[str], client=None) -> int:
    from ecount_api import client_from_env, EcountError, EcountLoginError
    c = client or client_from_env(log)
    failed = []
    try:
        c.login()  # 로그인이 안 되면 조회를 하나도 시도하지 않는다 (연속 오류 횟수 아끼기)
    except EcountLoginError as e:
        log(f'[ERR] {e}')
        LAST_PULL_OK[:] = []
        return 1
    except EcountError as e:
        log(f'[ERR] {e}')
        LAST_PULL_OK[:] = []
        return 1
    items_by_code: dict[str, dict] = {}
    prev = load_out('items')
    if prev:
        items_by_code = {r['code']: r for r in prev.get('rows', []) if r.get('code')}

    if 'items' in only:
        try:
            raw = c.products()
            rows = [M.map_product(r) for r in raw]
            rows = [r for r in rows if r.get('code')]
            rows.sort(key=lambda r: (M.CATEGORY_ORDER.index(r['cat']) if r['cat'] in M.CATEGORY_ORDER else 99, r.get('name', '')))
            items_by_code = {r['code']: r for r in rows}
            p = write_json('items', envelope('items', rows, 'ecount-oapi'))
            write_csv('품목_분류미리보기.csv',
                      ['카테고리(추정)', '신품/중고(추정)', '품목코드', '품목명', '규격', '단위', '품목구분', '그룹코드1', '그룹코드2',
                       '그룹코드3', '시리얼관리', '입고단가', '출고단가', '바코드'],
                      [[r.get('cat'), r.get('cond'), r.get('code'), r.get('name'), r.get('spec'), r.get('unit'),
                        r.get('prodType'), r.get('classCd'), r.get('classCd2'), r.get('classCd3'), r.get('serialType'),
                        r.get('inPrice'), r.get('outPrice'), r.get('barcode')] for r in rows])
            log(f'[OK] 품목 {len(rows)}건 → {p.name}  ({summarize_by(rows, "cat")})')
        except EcountError as e:
            failed.append('items')
            log(f'[ERR] {e}')

    if 'stock' in only:
        try:
            base = now_kst().strftime('%Y%m%d')
            raw = c.stock_by_location(base)
            rows = [M.map_stock(r, items_by_code) for r in raw]
            rows = [r for r in rows if r.get('code')]
            rows.sort(key=lambda r: (r.get('wh', ''), r.get('cat', ''), r.get('name', '')))
            whs = sorted({(r.get('whCd', ''), r.get('wh', ''), r.get('whType', ''), r.get('whCond', '')) for r in rows})
            p = write_json('stock', envelope('stock', rows, 'ecount-oapi', baseDate=base,
                                             warehouses=[{'code': a, 'name': b, 'type': t, 'cond': c2} for a, b, t, c2 in whs]))
            write_csv('재고_창고별.csv', ['창고', '창고 유형(추정)', '신품/중고(추정)', '카테고리(추정)', '품목코드', '품목명', '재고수량'],
                      [[r.get('wh'), r.get('whType'), r.get('whCond'), r.get('cat'), r.get('code'), r.get('name'), r.get('qty')]
                       for r in rows])
            log(f'[OK] 창고별 재고 {len(rows)}줄, 창고 {len(whs)}곳 → {p.name}')
            for a, b, t, c2 in whs:
                log(f'     창고 {a} {b} → {t} / {c2}')
        except EcountError as e:
            failed.append('stock')
            log(f'[ERR] {e}')

    if 'po' in only:
        try:
            end = now_kst().date()
            start = end - timedelta(days=28)  # 최대 30일 — 여유 있게 29일
            raw, total = c.purchase_orders(start.strftime('%Y%m%d'), end.strftime('%Y%m%d'))
            rows = [M.map_po(r) for r in raw]
            p = write_json('po', envelope('po', rows, 'ecount-oapi', dateFrom=start.isoformat(), dateTo=end.isoformat(),
                                          totalInEcount=total))
            more = f' (이카운트에는 {total}건 — 최근 100건만 받음)' if total > len(rows) else ''
            log(f'[OK] 발주서 {len(rows)}건 → {p.name}{more}')
        except EcountError as e:
            failed.append('po')
            log(f'[ERR] {e}')

    LAST_PULL_OK[:] = [k for k in only if k not in failed]
    if failed:
        log(f'실패: {", ".join(failed)} — 위 오류를 확인하세요. 호출 제한이면 10분 뒤 --only {",".join(failed)} 로 다시.')
        return 1
    log('pull 끝. out 폴더의 CSV 를 엑셀로 열어 확인한 뒤 "run_ecount.bat push" 로 올리세요.')
    return 0


# ── 엑셀 → out\ ───────────────────────────────────────

def cmd_sales(path: str) -> int:
    rows_raw = M.read_sheet(Path(path))
    rows, info = M.parse_sales(rows_raw)
    if not rows:
        log('[ERR] 읽은 판매 줄이 0건입니다.')
        return 1
    rows.sort(key=lambda r: (r['date'], r.get('no', '')))
    p = write_json('sales', envelope('sales', rows, 'ecount-excel', file=Path(path).name,
                                     dateFrom=rows[0]['date'], dateTo=rows[-1]['date'], columns=info['columns']))
    write_csv('납품내역_미리보기.csv',
              ['일자', '전표No', '거래처코드', '거래처명', '품목코드', '품목명', '규격', '수량', '합계', '창고', '카테고리(추정)',
               '신품/중고(추정)', '시리얼', '적요'],
              [[r.get('date'), r.get('no'), r.get('custCode'), r.get('custName'), r.get('prodCode'), r.get('prodName'),
                r.get('spec'), r.get('qty'), r.get('total'), r.get('wh'), r.get('cat'), r.get('cond'), r.get('serial'),
                r.get('remark')] for r in rows])
    stores = {(r.get('custCode') or r.get('custName')) for r in rows}
    log(f'[OK] 판매 {len(rows)}줄 ({rows[0]["date"]} ~ {rows[-1]["date"]}), 거래처 {len(stores)}곳 → {p.name}')
    log(f'     머리글 {info["headerRow"]}번째 줄, 읽은 열: {info["columns"]}')
    if info['extraColumns']:
        log(f'     그 밖의 열(그대로 보관): {info["extraColumns"]}')
    log(f'     건너뜀: {info["skipped"]}')
    log(f'     카테고리: {summarize_by(rows, "cat")}')
    log(f'     신품/중고: {summarize_by(rows, "cond")}')
    return 0


def cmd_customers(path: str) -> int:
    rows_raw = M.read_sheet(Path(path))
    rows, info = M.parse_customers(rows_raw)
    if not rows:
        log('[ERR] 읽은 거래처가 0건입니다.')
        return 1
    p = write_json('customers', envelope('customers', rows, 'ecount-excel', file=Path(path).name, columns=info['columns']))
    log(f'[OK] 거래처 {len(rows)}곳 → {p.name}  (머리글 {info["headerRow"]}번째 줄, 열: {info["columns"]}, 건너뜀 {info["skipped"]})')
    log('     work 에 없는 매장을 새로 추가하려면: run_sync.bat --customers out\\customers.json --dry-run')
    return 0


# ── push (out\ → work) ────────────────────────────────

def base_url() -> str:
    b = os.environ.get('WORK_BASE_URL', '').strip()
    if not b:
        legacy = os.environ.get('SYNC_URL', '').strip()
        if legacy and '/api/' in legacy:
            b = legacy.split('/api/', 1)[0]
    return (b or 'https://work.neoretail.net').rstrip('/')


def cmd_push(only: list[str], dry_run: bool, http=None) -> int:
    import requests
    http = http or requests
    secret = os.environ.get('SYNC_SECRET', '').strip()
    if not secret:
        raise SystemExit('[ERR] SYNC_SECRET 누락 - sync/.env 에 work 사이트와 같은 값을 넣으세요.')
    base = base_url()
    sent, missing, failed = 0, [], []
    for kind in only:
        p = OUT / f'{kind}.json'
        if not p.exists():
            missing.append(kind)
            continue
        body = p.read_bytes()
        try:
            payload = json.loads(body.decode('utf-8'))
        except Exception as e:
            log(f'[ERR] {p.name} 를 읽을 수 없습니다: {e}')
            failed.append(kind)
            continue
        count = int(payload.get('count') or len(payload.get('rows') or []))
        if count == 0:
            log(f'[SKIP] {kind}: 0건이라 올리지 않습니다 (기존 데이터 보호).')
            continue
        params = {'kind': kind, 'count': count, 'source': payload.get('source', '')}
        if dry_run:
            params['dryRun'] = '1'
        res = http.post(f'{base}/api/ecount-data', params=params, data=body, timeout=120,
                        headers={'authorization': f'Bearer {secret}', 'content-type': 'application/json'})
        if res.status_code != 200:
            log(f'[ERR] {kind}: work 응답 HTTP {res.status_code} {res.text[:200]}')
            failed.append(kind)
            continue
        r = res.json()
        verb = '올릴 수 있음(저장 안 함)' if dry_run else '올림'
        log(f'[OK] {kind} {count}건 {round(len(body) / 1024)}KB {verb}')
        sent += 1
    if missing:
        log(f'out 폴더에 없는 종류: {", ".join(missing)} (먼저 pull / sales / customers 실행)')
    if failed:
        return 1
    if sent and not dry_run:
        log(f'확인: {base}/ecount.html')
    return 0


# ── 메인 ─────────────────────────────────────────────

def parse_only(argv: list[str], default: tuple[str, ...]) -> list[str]:
    if '--only' in argv:
        i = argv.index('--only')
        val = argv[i + 1] if i + 1 < len(argv) else ''
        kinds = [k.strip() for k in val.split(',') if k.strip()]
        bad = [k for k in kinds if k not in KINDS_ALL]
        if bad or not kinds:
            raise SystemExit(f'[ERR] --only 값은 {", ".join(KINDS_ALL)} 중에서: {val}')
        return kinds
    return list(default)


USAGE = __doc__


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if not argv or argv[0] in ('-h', '--help', 'help'):
        print(USAGE)
        return 0
    cmd, rest = argv[0], argv[1:]
    log('=' * 50)
    log(f'ecount_pull {" ".join(argv)}')
    if cmd == 'pull':
        only = parse_only(rest, KINDS_API)
        bad = [k for k in only if k not in KINDS_API]
        if bad:
            raise SystemExit(f'[ERR] pull 은 {", ".join(KINDS_API)} 만 됩니다 ({",".join(bad)} 는 엑셀로).')
        return cmd_pull(only)
    if cmd in ('sales', 'customers'):
        if not rest:
            raise SystemExit(f'[ERR] 파일을 지정하세요: run_ecount.bat {cmd} 파일.xlsx')
        return cmd_sales(rest[0]) if cmd == 'sales' else cmd_customers(rest[0])
    if cmd == 'push':
        default = tuple(k for k in KINDS_ALL if (OUT / f'{k}.json').exists())
        return cmd_push(parse_only(rest, default), '--dry-run' in rest)
    if cmd == 'daily':
        rc = cmd_pull(list(KINDS_API))
        ok_kinds = list(LAST_PULL_OK)  # 이번에 새로 받은 것만 올림 (실패한 종류의 옛 파일은 안 올림)
        rc2 = cmd_push(ok_kinds, False) if ok_kinds else 1
        return rc or rc2
    raise SystemExit(f'[ERR] 모르는 명령: {cmd}  (pull, sales, customers, push, daily)')


if __name__ == '__main__':
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:
        log(f'[ERR] {e}')
        traceback.print_exc()
        sys.exit(1)
