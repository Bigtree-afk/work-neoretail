"""
이카운트 데이터 정리 — 장비 카테고리 분류, 신품/중고 추정, 엑셀(판매현황·거래처) 읽기. 2026-12-21

카테고리·신품/중고는 품목명·규격·창고명의 단어로 "추정"한다. 이카운트 품목그룹(CLASS_CD) 이름은
API 로 받을 수 없어서 코드만 함께 보관한다. 규칙을 바꾸려면 아래 CATEGORY_RULES 를 고치면 된다
(위에서부터 먼저 맞는 것이 이긴다).
"""

from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path

# ── 장비 카테고리 ─────────────────────────────────────
# (카테고리, [포함 단어…])  — 대소문자 무시, 공백 무시. 순서 중요.
CATEGORY_RULES: list[tuple[str, list[str]]] = [
    ('프린터', ['프린터', '프린트', 'printer', '영수증출력']),
    # 우리 회사에서 "체크기"는 카드 체크기(카드단말기). 가격 체크기만 따로 뺀다.
    ('가격조회기·ESL', ['가격체크', '가격조회기', 'pricecheck', 'esl', '전자가격', '전자라벨', '전자선반']),
    ('소모품', ['용지', '감열지', '롤지', '라벨', '프라이스텍', '리본', '토너', '잉크', '소모품']),
    ('키오스크', ['키오스크', 'kiosk', '무인주문', '테이블오더', '태블릿오더']),
    ('카드단말기·VAN', ['체크기', '카드단말', '단말기', '카드리더', 'ic리더', 'msr', '동글', '서명패드', '멀티패드', 'signpad', '사인패드',
                     'nfc', '삼성페이', '페이리더', 'cat단말', '무선단말', '유선단말']),
    ('저울', ['저울', 'scale']),
    ('스캐너', ['스캐너', 'scanner', '바코드리더', '바코드기', '핸디', 'pda', '리더기']),
    ('POS', ['pos', '포스', '터치모니터']),
    ('모니터·PC', ['모니터', '본체', '컴퓨터', 'pc', '노트북', '태블릿', 'ssd', 'hdd', '메모리', 'ram', 'cpu']),
    ('주변기기', ['금전함', '돈통', '고객표시기', '고객용표시', 'cdp', '키보드', '마우스', '공유기', '허브', '스위치', 'ups',
               '케이블', '어댑터', '아답터', '충전기', '거치대', '브라켓', '랜카드', 'cctv', '카메라', '스피커', '호출벨']),
    ('가구', ['계산대', '카운터', '진열대', '선반', '책상', '의자', '랙선반', '서랍']),
    ('S/W·서비스', ['프로그램', '라이선스', '라이센스', 's/w', 'sw', '소프트웨어', '설치비', '유지보수', '출장', '공임', '세팅',
                  '임대료', '렌탈료', '수수료', '서비스']),
]
CATEGORY_ORDER = [c for c, _ in CATEGORY_RULES] + ['기타']

USED_WORDS = ['중고', '리퍼', 'refurb', '재생', '회수', '반품', '철수', 'used', '재사용']
FAULT_WORDS = ['불량', '고장', '수리', 'as창고', 'a/s', '폐기']
NEW_WORDS = ['신품', '새제품', '새상품', 'new']


def _norm(s) -> str:
    return re.sub(r'\s+', '', str(s or '')).lower()


def classify_category(name: str, spec: str = '', prod_type: str = '') -> str:
    if str(prod_type).strip() == '7':  # 무형상품
        return 'S/W·서비스'
    text = _norm(f'{name} {spec}')
    spaced = re.sub(r'\s+', ' ', f'{name} {spec}').lower()
    if not text:
        return '기타'
    for cat, words in CATEGORY_RULES:
        for w in words:
            w2 = _norm(w)
            if not w2:
                continue
            # 짧은 영문(pos, pc, sw, ram, cpu, nfc …)은 단어 경계로만 — 'position', 'spc' 같은 오탐 방지
            if re.fullmatch(r'[a-z/]{1,4}', w2):
                if re.search(rf'(?<![a-z]){re.escape(w2)}(?![a-z])', spaced):
                    return cat
            elif w2 in text:
                return cat
    return '기타'


def classify_condition(*texts: str) -> str:
    """'중고' | '불량·수리' | '신품' | '미확인'  — 품목명·창고명·적요 등의 단어로 추정."""
    t = _norm(' '.join(str(x or '') for x in texts))
    if not t:
        return '미확인'
    if any(_norm(w) in t for w in FAULT_WORDS):
        return '불량·수리'
    if any(_norm(w) in t for w in USED_WORDS):
        return '중고'
    if any(_norm(w) in t for w in NEW_WORDS):
        return '신품'
    return '미확인'


# ── 창고 구분 ─────────────────────────────────────────
# 창고는 "어디에 있는 재고인가"(유형)와 "신품/중고"(상태)를 따로 본다.
# 이름만으로 신품/중고를 알 수 없으면 '미확인' — 신품으로 짐작하지 않는다.
# 창고별로 정확히 정하려면 sync/warehouses.json (git 에 안 올라감) 에 적는다:
#   { "00003": { "type": "기사 보유", "cond": "미확인" }, "00010": { "type": "중고·회수", "cond": "중고" } }
WAREHOUSE_TYPE_RULES: list[tuple[str, list[str]]] = [
    ('중고·회수', ['중고', '회수', '반품', '리퍼', '철수', '재사용']),
    ('A/S·수리', ['a/s', 'as창고', '수리', '불량', '고장', '폐기']),
    ('VAN 장비', ['밴', 'van']),
    ('매장(설치)', ['가맹점', '매장', '현장', '설치']),
    ('본사·물류', ['본사', '물류', '사무실', '본점', '센터']),
]
_PLACE_WORDS = ['창고', '매장', '장비', '본사', '센터', '물류', '사무실', '지점', '점', '팀', '실', '부', 'a/s', 'van']


def _load_wh_overrides() -> dict:
    p = Path(__file__).resolve().parent / 'warehouses.json'
    if not p.exists():
        return {}
    try:
        import json
        d = json.loads(p.read_text(encoding='utf-8'))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


WH_OVERRIDES = _load_wh_overrides()


def warehouse_type(wh_name: str) -> str:
    t = _norm(wh_name)
    if not t:
        return '기타'
    for typ, words in WAREHOUSE_TYPE_RULES:
        if any(_norm(w) in t for w in words):
            return typ
    # 2~4글자 한글 이름만 있는 창고 = 설치기사 개인 보유 재고로 본다 (예: 김용연)
    if re.fullmatch(r'[가-힣]{2,4}', t) and not any(_norm(w) in t for w in _PLACE_WORDS):
        return '기사 보유'
    return '기타 창고'


def warehouse_condition(wh_name: str) -> str:
    """창고 이름에 신품/중고/불량 단어가 있을 때만 정하고, 아니면 '미확인'."""
    return classify_condition(wh_name)


def warehouse_info(wh_cd: str, wh_name: str) -> tuple[str, str]:
    o = WH_OVERRIDES.get(str(wh_cd or '').strip()) or {}
    typ = str(o.get('type') or '') or warehouse_type(wh_name)
    cond = str(o.get('cond') or '') or warehouse_condition(wh_name)
    return typ, cond


def num(v) -> float:
    if v is None or v == '':
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(',', '').strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def clean_num(v):
    """'3.0000000000' → 3, '1.5' → 1.5"""
    f = num(v)
    return int(f) if f == int(f) else round(f, 4)


# ── API 행 정리 ───────────────────────────────────────

def map_product(r: dict) -> dict:
    name = str(r.get('PROD_DES') or '').strip()
    spec = str(r.get('SIZE_DES') or '').strip()
    out = {
        'code': str(r.get('PROD_CD') or '').strip(),
        'name': name,
        'spec': spec,
        'unit': str(r.get('UNIT') or '').strip(),
        'prodType': str(r.get('PROD_TYPE') or '').strip(),
        'classCd': str(r.get('CLASS_CD') or '').strip(),
        'classCd2': str(r.get('CLASS_CD2') or '').strip(),
        'classCd3': str(r.get('CLASS_CD3') or '').strip(),
        'barcode': str(r.get('BAR_CODE') or '').strip(),
        'serialType': str(r.get('SERIAL_TYPE') or '').strip(),
        'balFlag': str(r.get('BAL_FLAG') or '').strip(),
        'inPrice': clean_num(r.get('IN_PRICE')),
        'outPrice': clean_num(r.get('OUT_PRICE')),
        'vendor': str(r.get('CUST') or '').strip(),
        'remarks': str(r.get('REMARKS') or '').strip(),
        'cat': classify_category(name, spec, r.get('PROD_TYPE') or ''),
        'cond': classify_condition(name, spec),
    }
    return {k: v for k, v in out.items() if v not in ('', None)}


def map_stock(r: dict, items_by_code: dict | None = None) -> dict:
    code = str(r.get('PROD_CD') or '').strip()
    name = str(r.get('PROD_DES') or '').strip()
    wh = str(r.get('WH_DES') or '').strip()
    item = (items_by_code or {}).get(code) or {}
    nm = name or item.get('name', '')
    wh_type, wh_cond = warehouse_info(r.get('WH_CD'), wh)
    return {
        'whCd': str(r.get('WH_CD') or '').strip(),
        'wh': wh,
        'code': code,
        'name': nm,
        'nameSpec': str(r.get('PROD_SIZE_DES') or '').strip(),
        'qty': clean_num(r.get('BAL_QTY')),
        'cat': item.get('cat') or classify_category(nm, item.get('spec', '')),
        'whType': wh_type,
        'whCond': wh_cond,
        'itemCond': classify_condition(nm, item.get('spec', '')),
    }


PO_FIELDS = {
    'ORD_NO': 'no', 'ORD_DATE': 'date', 'WH_CD': 'whCd', 'WH_DES': 'wh', 'CUST': 'custCode', 'CUST_DES': 'custName',
    'PROD_DES': 'prod', 'P_FLAG': 'state', 'IO_DATE': 'planDate', 'REF_DES': 'ref', 'EMP_CD': 'empCd',
    'WRITE_DT': 'writtenAt', 'UPDATE_DATE': 'updatedAt',
}


def map_po(r: dict) -> dict:
    out = {dst: str(r.get(src) or '').strip() for src, dst in PO_FIELDS.items()}
    out['state'] = {'1': '진행중', '9': '종결'}.get(out.get('state', ''), out.get('state', ''))
    return {k: v for k, v in out.items() if v}


# ── 엑셀 ─────────────────────────────────────────────

SALES_COLS = {
    'date': ['일자-no.', '일자-no', '일자', '판매일자', '전표일자', '출고일자'],
    'custCode': ['거래처코드'],
    'custName': ['거래처명', '거래처', '매장명'],
    'prodCode': ['품목코드'],
    'prodName': ['품목명[규격]', '품목명', '품명'],
    'spec': ['규격', '규격명'],
    'qty': ['수량'],
    'price': ['단가'],
    'supply': ['공급가액'],
    'vat': ['부가세'],
    'total': ['합계', '합계금액', '금액', '판매금액'],
    'wh': ['출하창고', '창고명', '창고', '출하창고명'],
    'serial': ['시리얼/로트no.', '시리얼/로트no', '시리얼/로트', '시리얼', '시리얼번호', 's/n'],
    'remark': ['적요', '비고', '적요1'],
    'emp': ['담당자', '담당자명'],
    'project': ['프로젝트', '프로젝트명'],
}

CUSTOMER_COLS = {
    'code': ['거래처코드', '코드'],
    'name': ['거래처명', '상호', '상호명'],
    'ceo': ['대표자명', '대표자', '대표'],
    'biz': ['사업자등록번호', '사업자번호', '사업자등록no.'],
    'tel': ['전화', '전화번호', '연락처', '대표전화'],
    'mobile': ['모바일', '휴대폰', '핸드폰'],
    'addr': ['주소1', '주소', '사업장주소'],
    'addr2': ['주소2', '상세주소'],
    'group': ['거래처그룹1', '거래처그룹', '그룹'],
    'email': ['email', '이메일', 'e-mail'],
    'useYn': ['사용구분', '사용여부'],
    'remark': ['적요', '비고', '메모'],
}


def _hkey(s) -> str:
    return re.sub(r'\s+', '', str(s or '')).lower()


def _find_header(rows: list[list], spec: dict, need: list[str]) -> tuple[int, dict]:
    """앞 20줄에서 머리글 줄 찾기 → (줄번호, {필드: 열번호})."""
    best = (-1, {})
    for i, row in enumerate(rows[:20]):
        keys = [_hkey(c) for c in row]
        m = {}
        for field, names in spec.items():
            for nm in names:
                k = _hkey(nm)
                if k in keys:
                    m[field] = keys.index(k)
                    break
        if all(f in m for f in need) and len(m) > len(best[1]):
            best = (i, m)
    return best


def read_sheet(path: Path) -> list[list]:
    """첫 시트를 2차원 리스트로. .xlsx/.xlsm 은 openpyxl, .csv 는 utf-8-sig/cp949."""
    p = Path(path)
    suf = p.suffix.lower()
    if suf in ('.xlsx', '.xlsm'):
        try:
            import openpyxl  # type: ignore
        except ImportError:
            raise SystemExit('[ERR] 엑셀을 읽으려면 openpyxl 이 필요합니다: run_ecount.bat 가 처음 실행될 때 설치됩니다.')
        wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
        ws = wb.worksheets[0]
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        wb.close()
        return rows
    if suf == '.csv':
        import csv
        for enc in ('utf-8-sig', 'cp949'):
            try:
                with open(p, encoding=enc, newline='') as f:
                    return [list(r) for r in csv.reader(f)]
            except UnicodeDecodeError:
                continue
        raise SystemExit(f'[ERR] CSV 인코딩을 알 수 없습니다: {p.name}')
    if suf == '.xls':
        raise SystemExit('[ERR] .xls(옛 엑셀) 형식은 못 읽습니다. 엑셀에서 열어 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)" 로 바꿔 주세요.')
    raise SystemExit(f'[ERR] 지원하지 않는 파일 형식: {p.name} (.xlsx 또는 .csv)')


def _cell(row, idx):
    if idx is None or idx >= len(row):
        return ''
    v = row[idx]
    return '' if v is None else v


def _str(v) -> str:
    if isinstance(v, float) and v == int(v):
        v = int(v)
    return str(v).strip()


_DATE_RE = re.compile(r'(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:\s*-\s*(\d+))?')


def parse_ecount_date(v) -> tuple[str, str]:
    """'2026/12/01 -3', '2026-12-01-3', datetime → ('2026-12-01', '3')."""
    if isinstance(v, datetime):
        return v.strftime('%Y-%m-%d'), ''
    if isinstance(v, date):
        return v.isoformat(), ''
    s = str(v or '').strip()
    m = _DATE_RE.search(s)
    if not m:
        m8 = re.match(r'^(\d{4})(\d{2})(\d{2})(?:-(\d+))?$', s)
        if not m8:
            return '', ''
        y, mo, d, no = m8.groups()
    else:
        y, mo, d, no = m.groups()
    return f'{int(y):04d}-{int(mo):02d}-{int(d):02d}', (no or '')


def _is_total_row(texts: list[str]) -> bool:
    joined = ''.join(texts[:3])
    return any(w in joined for w in ('합계', '총계', '소계')) or joined.strip() in ('계',)


def parse_sales(rows: list[list]) -> tuple[list[dict], dict]:
    hi, cols = _find_header(rows, SALES_COLS, need=['date', 'qty'])
    if hi < 0 or not ('custName' in cols or 'custCode' in cols) or not ('prodName' in cols or 'prodCode' in cols):
        raise SystemExit('[ERR] 판매현황 머리글을 찾지 못했습니다. 필요한 열: 일자(일자-No.), 거래처명 또는 거래처코드, '
                         '품목명 또는 품목코드, 수량.')
    header = [_str(c) for c in rows[hi]]
    used = set(cols.values())
    extra_cols = [(i, h) for i, h in enumerate(header) if h and i not in used]
    out, skipped = [], {'noDate': 0, 'total': 0, 'blank': 0}
    for row in rows[hi + 1:]:
        texts = [_str(c) for c in row]
        if not any(texts):
            skipped['blank'] += 1
            continue
        if _is_total_row(texts):
            skipped['total'] += 1
            continue
        d, no = parse_ecount_date(_cell(row, cols.get('date')))
        if not d:
            skipped['noDate'] += 1
            continue
        r = {'date': d}
        if no:
            r['no'] = no
        for f in ('custCode', 'custName', 'prodCode', 'prodName', 'spec', 'wh', 'serial', 'remark', 'emp', 'project'):
            v = _str(_cell(row, cols.get(f)))
            if v:
                r[f] = v
        for f in ('qty', 'price', 'supply', 'vat', 'total'):
            if f in cols:
                r[f] = clean_num(_cell(row, cols.get(f)))
        ex = {h: _str(row[i]) for i, h in extra_cols if i < len(row) and _str(row[i])}
        if ex:
            r['extra'] = ex
        r['cat'] = classify_category(r.get('prodName', ''), r.get('spec', ''))
        r['cond'] = classify_condition(r.get('prodName', ''), r.get('spec', ''), r.get('wh', ''), r.get('remark', ''))
        out.append(r)
    info = {'headerRow': hi + 1, 'columns': {f: header[i] for f, i in cols.items()},
            'extraColumns': [h for _, h in extra_cols], 'skipped': skipped}
    return out, info


def parse_customers(rows: list[list]) -> tuple[list[dict], dict]:
    hi, cols = _find_header(rows, CUSTOMER_COLS, need=['name'])
    if hi < 0 or not ('code' in cols or 'biz' in cols):
        raise SystemExit('[ERR] 거래처 머리글을 찾지 못했습니다. 필요한 열: 거래처명, 거래처코드 또는 사업자등록번호.')
    header = [_str(c) for c in rows[hi]]
    out, skipped = [], {'blank': 0, 'noKey': 0}
    for row in rows[hi + 1:]:
        texts = [_str(c) for c in row]
        if not any(texts):
            skipped['blank'] += 1
            continue
        r = {f: _str(_cell(row, i)) for f, i in cols.items()}
        r = {k: v for k, v in r.items() if v}
        if not r.get('name') or not (r.get('code') or r.get('biz')):
            skipped['noKey'] += 1
            continue
        out.append(r)
    info = {'headerRow': hi + 1, 'columns': {f: header[i] for f, i in cols.items()}, 'skipped': skipped}
    return out, info
