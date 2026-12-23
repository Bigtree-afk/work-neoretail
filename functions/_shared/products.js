/**
 * 📦 상품 목록 — work 화면과 메신저가 함께 쓰는 규칙 (2026-12-23)
 *
 * 저장: D1 work-jobs 의 products 표. 상품 하나 = 한 줄 (여러 명이 고쳐도 서로 덮어쓰지 않는다).
 * 사진: DB 에 넣지 않는다. neo files(R2 버킷 neo-files)의 products/ 아래에 두고, 표에는 파일 이름(key)만 적는다.
 * 원가·판매가는 넣지 않는다 (매장에 보이는 메신저에서도 쓰는 목록이라서).
 *
 * 상품 모양 (화면과 메신저가 받는 것)
 *   { id, code, name, spec, unit, category, maker, model, cond, hidden, memo,
 *     photo: null | { key, url, kind, page },   // kind: '공식' | '판매처' | '직접 찍음'
 *     photoTodo: bool,                          // 사진 주소는 찾았는데 아직 받아 오지 않음
 *     version, updatedAt }
 */

// [분류, 장비인가, [포함 단어…]] — 위에서부터 먼저 맞는 것이 이긴다. 순서가 중요하다.
// 우리 회사에서 "체크기"는 카드 체크기(카드단말기)다. 가격 체크기만 따로 뺀다.
export const CATEGORY_RULES = [
  ['가격조회기·ESL', true, ['가격체크', '가격조회', 'pricecheck', 'esl', '전자가격', '전자라벨', '전자선반']],
  ['프린터', true, ['프린터', '프린트', 'printer', '영수증출력']],
  ['용지·소모품', false, ['용지', '감열지', '롤지', '라벨지', '라벨', '프라이스텍', '리본', '토너', '잉크', '소모품']],
  ['키오스크', true, ['키오스크', 'kiosk', '무인주문', '테이블오더', '태블릿오더']],
  ['키보드 리더기', true, ['키보드리더']],
  ['핸디터미널', true, ['핸디터미널', '핸드터미널', '핸디거치대', 'pda', 'dt930', 'dt970']],
  ['무선단말기', true, ['무선단말', '이동단말', '휴대용단말', 'c602q', 'c600n', 'e600k', 'ct1000q', 'ct2000f', 'x990']],
  ['서명패드', true, ['서명패드', '사인패드', '싸인패드', 'signpad']],
  ['리더기·멀티패드', true, ['멀티패드', '카드리더', 'ic리더', 'msr', '동글', '303f', 'sc101', '토스프론트', '삼성페이', '페이리더', 'nfc']],
  ['카드단말기', true, ['카드단말', '체크기', '단말기', 'cat단말', '유선단말']],
  ['전자저울', true, ['저울', 'scale']],
  ['스캐너', true, ['스캐너', 'scanner', '바코드리더', '바코드기', '핸디', '리더기']],
  ['금전함', true, ['금전함', '돈통']],
  ['키보드', true, ['키보드', 'keyboard']],
  ['마우스', true, ['마우스', 'mouse']],
  ['멀티탭', true, ['멀티탭', '써지오']],
  ['POS', true, ['pos', '포스', '터치모니터', '계산대조립', '조립계산대']],
  ['모니터', true, ['모니터', 'monitor']],
  ['네트워크', true, ['공유기', '허브', '라우터', '랜카드', '랜박스', '스위치', '확장기', '서버랙', 'iptime']],
  ['PC', true, ['본체', '컴퓨터', 'pc', '노트북', '태블릿']],
  ['포스다이', true, ['포스다이', '키보드다이', '계산대', '카운터']],
  ['부품', true, ['ssd', 'hdd', '하드디스크', '메모리', 'ram', 'cpu', '그래픽카드', '파워서플라이', '고객표시기', '고객용표시', 'cdp', 'ups', '케이블', '어댑터', '아답터',
    '충전기', '배터리', '젠더', '거치대', '브라켓', '스탠드', 'cctv', '카메라', '스피커', '호출벨']],
  ['S/W·서비스', false, ['프로그램', '라이선스', '라이센스', 's/w', 'sw', '소프트웨어', '설치비', '유지보수', '출장', '공임', '세팅',
    '임대료', '렌탈료', '수수료', '서비스']],
];
export const ETC = '기타';
export const CATEGORIES = [...CATEGORY_RULES.map((r) => ({ name: r[0], equipment: r[1] })), { name: ETC, equipment: true }];
const CATEGORY_NAMES = new Set(CATEGORIES.map((c) => c.name));
export const isCategory = (s) => CATEGORY_NAMES.has(s);

const squash = (s) => String(s || '').replace(/[\s_-]+/g, '').toLowerCase();
// 이름에 모델만 적힌 카드단말기 (업무 기록에 나온 것)
const CARD_MODELS = /(k501|k400|k301|scs?4200|sc50[01]|ks501|ks10[36]0c?|k2000|ktcp500)(?![0-9])/;
const PARTS = /케이블|어댑터|아답터|충전기|전원선|거치대|스탠드|브라켓|키스킨|덮개|커버/;

/** 이름과 규격의 단어로 분류를 정한다. 사람이 고친 분류는 이 함수가 덮지 않는다 (mergeImport). */
export function classify(name, spec = '') {
  const tight = squash(name + ' ' + spec), loose = (name + ' ' + spec).replace(/\s+/g, ' ').toLowerCase();
  if (!tight) return ETC;
  // "TS100 케이블", "K501 어댑터" 는 본체가 아니라 부품. 핸디 거치대는 핸디터미널과 함께 본다.
  if (/돈통|금전함/.test(tight)) return '금전함';       // 내피, 스프링, 케이블 같은 돈통 부품도 금전함에 둔다
  if (/랜케이블/.test(tight)) return '네트워크';
  if (/usb.{0,4}허브/.test(tight)) return '부품';     // USB 허브는 네트워크 장비가 아니다
  if (PARTS.test(tight) && !/핸디|핸드터미널|dt9[37]0/.test(tight)) return '부품';
  if (/(포스|키보드)다이/.test(tight)) return '포스다이';
  for (const [cat, , words] of CATEGORY_RULES) {
    for (const w of words) {
      // 짧은 영문(pos, pc, sw …)은 낱말일 때만 — 'position', 'spc' 같은 오탐 방지
      if (/^[a-z/]{1,4}$/.test(w)) {
        if (new RegExp('(?<![a-z])' + w.replace('/', '\\/') + '(?![a-z])').test(loose)) return cat;
      } else if (tight.includes(squash(w))) return cat;
    }
  }
  return CARD_MODELS.test(tight) ? (/k301/.test(tight) ? '서명패드' : '카드단말기') : ETC;
}

/** 이름에 적힌 말로만 정한다. 없으면 빈 값 — 신품으로 짐작하지 않는다. */
export function condOf(name, spec = '') {
  const t = squash(name + ' ' + spec);
  if (/불량|고장|수리|폐기/.test(t)) return '불량·수리';
  if (/중고|리퍼|재생|회수|반품/.test(t)) return '중고';
  if (/신품|새제품|새상품/.test(t)) return '신품';
  return '';
}

const cut = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
export const PHOTO_KINDS = ['공식', '판매처', '직접 찍음'];
export const CONDS = ['', '신품', '중고', '불량·수리'];

/** 밖에서 받아 올 사진 주소로 써도 되는가 (https 이고, 이름이 있는 바깥 사이트) */
export function safeWebUrl(v) {
  let u;
  try { u = new URL(String(v || '').trim()); } catch (_) { return ''; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return '';
  if (!/\.[a-z][a-z0-9-]*$/.test(h) || /(^|\.)(localhost|local|internal|invalid|test)$/.test(h)) return '';
  return u.href.length <= 1000 ? u.href : '';
}
/** 출처 링크로 보여 줄 주소 (http 도 허용, 그 밖의 종류는 버린다) */
export function pageUrl(v) {
  try { const u = new URL(String(v || '').trim()); return /^https?:$/.test(u.protocol) && u.href.length <= 1000 ? u.href : ''; } catch (_) { return ''; }
}

export const idOfCode = (code) => 'ec-' + code;

/** 들여온 한 줄 → 정리한 값. 품목코드나 품목명이 없으면 null */
export function cleanRow(r) {
  const code = cut(r && r.code, 60), name = cut(r && r.name, 200);
  if (!code || !name) return null;
  const category = cut(r.category, 40), kind = cut(r.kind, 20);
  return {
    code, name, spec: cut(r.spec, 200), unit: cut(r.unit, 20), maker: cut(r.maker, 60), model: cut(r.model, 60),
    category: isCategory(category) ? category : '',
    page: pageUrl(r.page), src: safeWebUrl(r.src), kind: PHOTO_KINDS.includes(kind) ? kind : '판매처',
  };
}

/**
 * 들여온 값을 지금 상품에 합친다. 이카운트가 주인인 것(이름·규격·단위)만 늘 새 값으로 바꾸고,
 * 사람이 정한 분류·숨김·메모와 이미 있는 사진은 그대로 둔다. 바뀐 게 없으면 null.
 */
export function mergeImport(cur, r) {
  const n = cur ? { ...cur } : { id: idOfCode(r.code), code: r.code, cond: '', hidden: false, memo: '', photo: null };
  n.name = r.name; n.spec = r.spec; n.unit = r.unit;
  if (r.maker) n.maker = r.maker;
  if (r.model) n.model = r.model;
  if (!n.byStaff || !n.byStaff.category) n.category = r.category || (cur && cur.category && !renamed(cur, r) ? cur.category : classify(r.name, r.spec));
  if (!n.byStaff || !n.byStaff.cond) n.cond = condOf(r.name, r.spec);
  if (r.src && !(cur && cur.photo)) n.cand = { src: r.src, page: r.page, kind: r.kind };
  return cur && JSON.stringify(cur) === JSON.stringify(n) ? null : n;
}
const renamed = (cur, r) => cur.name !== r.name || (cur.spec || '') !== r.spec;

/** 직원이 고친 값 */
export function applyPatch(cur, p) {
  const n = { ...cur, byStaff: { ...(cur.byStaff || {}) } };
  if ('category' in p) {
    if (!isCategory(p.category)) return { error: '분류를 목록에서 골라 주세요' };
    if (p.category !== cur.category) { n.category = p.category; n.byStaff.category = true; }
  }
  if ('cond' in p) {
    if (!CONDS.includes(p.cond)) return { error: '상태를 목록에서 골라 주세요' };
    if (p.cond !== (cur.cond || '')) { n.cond = p.cond; n.byStaff.cond = true; }
  }
  if ('maker' in p) n.maker = cut(p.maker, 60);
  if ('model' in p) n.model = cut(p.model, 60);
  if ('memo' in p) n.memo = cut(p.memo, 300);
  if ('hidden' in p) n.hidden = p.hidden === true;
  return { item: n };
}

export const photoUrl = (key) => '/api/product-image?key=' + encodeURIComponent(key);

/** 표 한 줄 → 화면과 메신저가 받는 모양 */
export function toPublic(row) {
  let d; try { d = JSON.parse(row.data); } catch (_) { return null; }
  if (!d || !d.id) return null;
  return {
    id: d.id, code: d.code || '', name: d.name || '', spec: d.spec || '', unit: d.unit || '',
    category: isCategory(d.category) ? d.category : ETC, maker: d.maker || '', model: d.model || '',
    cond: d.cond || '', hidden: !!d.hidden, memo: d.memo || '',
    photo: d.photo && d.photo.key ? { key: d.photo.key, url: photoUrl(d.photo.key), kind: d.photo.kind || '', page: d.photo.page || '' } : null,
    photoTodo: !(d.photo && d.photo.key) && !!(d.cand && d.cand.src),
    version: Number(row.version) || 1, updatedAt: Number(row.updated_at) || 0,
  };
}

const ready = new WeakSet();
export async function ensureProducts(db) {
  if (ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT '')`).run();
  ready.add(db);
}

/** 한 상품을 읽어 고친다. 그사이 다른 사람이 고쳤으면 최신 값에 다시 붙인다. */
export async function updateProduct(db, id, email, fn) {
  for (let i = 0; i < 5; i++) {
    const row = await db.prepare(`SELECT data, version FROM products WHERE id = ?1`).bind(id).first();
    if (!row) return { status: 404, error: 'not_found', message: '상품을 찾지 못했어요. 새로고침해 주세요' };
    const r = fn(JSON.parse(row.data));
    if (r.error) return { status: 400, error: 'bad_request', message: r.error };
    const saved = await db.prepare(
      `UPDATE products SET data = ?1, version = version + 1, updated_at = ?2, updated_by = ?3
        WHERE id = ?4 AND version = ?5 RETURNING data, version, updated_at`)
      .bind(JSON.stringify(r.item), Date.now(), email, id, row.version).first();
    if (saved) return { status: 200, item: toPublic(saved) };
  }
  return { status: 409, error: 'busy', message: '다른 사람이 함께 고치고 있어요. 잠시 뒤 다시 눌러 주세요' };
}
