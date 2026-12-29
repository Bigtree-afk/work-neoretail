/**
 * 📦 상품 목록 — work 화면, 견적서, 메신저가 함께 쓰는 규칙 (2026-12-23, 12-24 사용 여부·단가·직원 추가·사진 제조사)
 *
 * 저장: D1 work-jobs 의 products 표. 상품 하나 = 한 줄 (여러 명이 고쳐도 서로 덮어쓰지 않는다).
 * 사진: DB 에 넣지 않는다. 상품 사진 전용 비공개 R2 버킷(work-products)에 두고, 표에는 파일 이름(key)만 적는다.
 *   네오 자료실(aiflyer.uk) 버킷을 쓰지 않는 이유: 로그인 없이 보는 사이트이고, 그 주소가 정리 대상이다.
 *
 * 상품 모양 (화면·견적서·메신저가 받는 것)
 *   { id, code, name, spec, unit, category, maker, model, cond, use, hidden, memo, note,
 *     photo: null | { key, url, kind, owner, page, note },
 *     //  kind: '공식'(제조사 공식 사이트, owner = 그 제조사) | '직접 찍음'. 판매처 사진은 쓰지 않는다.
 *     //  쓰지 않기로 한 제조사의 사진은 photo 자리에서 빠진다(photoOff 로 옮김). 그래서 photo 가 있으면 손님 문서에도 쓸 수 있다.
 *     photoTodo: bool,                          // 사진 주소는 찾았는데 아직 받아 오지 않음
 *     version, updatedAt }
 *   use: '' (아직 안 정함) | '사용' | '안 씀'.  '안 씀' 이면 hidden 이 true — 지우지 않고 숨긴다.
 *   cost·sale(원가·판매가, 원, 없으면 null)은 GET /api/products?prices=1 일 때만 붙는다.
 *   saleFrom: null | { at: '2015-08', note, old } — 판매가를 예전 견적서에서 가져왔을 때만. old 면 3년이 넘은 값. 직원이 판매가를 적으면 사라진다.
 */

// [분류, 장비인가, [포함 단어…]] — 위에서부터 먼저 맞는 것이 이긴다. 순서가 중요하다.
// 분류 이름은 품목분류 파일과 같다. 파일에 분류가 적혀 있으면 그대로 쓰고, 이 규칙은 비어 있을 때만 쓴다.
// 우리 회사에서 "체크기"는 카드 체크기(카드단말기)다. 가격 체크기만 따로 뺀다.
export const CATEGORY_RULES = [
  ['기타', true, ['가격체크', '가격조회', 'pricecheck', 'esl', '전자가격', '전자라벨', '전자선반', '동전계수', '지폐계수', '출퇴근기록기']],
  ['프린터', true, ['프린터', '프린트', 'printer', '영수증출력', '복합기']],
  ['용지·소모품', false, ['용지', '감열지', '롤지', '라벨지', '라벨', '프라이스텍', '리본', '토너', '잉크', '소모품']],
  ['키오스크', true, ['키오스크', 'kiosk', '무인주문', '테이블오더', '태블릿오더']],
  ['핸디터미널', true, ['핸디터미널', '핸드터미널', '핸디거치대', 'pda', 'dt930', 'dt970']],
  ['무선단말기', true, ['무선단말', '이동단말', '휴대용단말', 'c602q', 'c600n', 'e600k', 'ct1000q', 'ct2000f', 'x990']],
  ['키보드 리더기', true, ['키보드리더기']],
  ['서명패드', true, ['서명패드', '사인패드', '싸인패드', 'signpad']],
  ['리더기·멀티패드', true, ['멀티패드', '카드리더', 'ic리더', 'msr', '동글', '303f', 'sc101', '토스프론트', '삼성페이', '페이리더', 'nfc']],
  ['카드단말기', true, ['카드단말', '체크기', '단말기', 'cat단말', '유선단말']],
  ['전자저울', true, ['저울', 'scale']],
  ['스캐너', true, ['스캐너', 'scanner', '바코드리더', '바코드기', '핸디', '리더기']],
  ['금전함', true, ['금전함', '돈통']],
  ['키보드', true, ['키보드', 'keyboard']],
  ['마우스', true, ['마우스']],
  ['네트워크', true, ['공유기', '허브', '라우터', '랜카드', '랜케이블', '서버랙']],
  ['모니터', true, ['모니터']],
  ['부품', true, ['ssd', 'hdd', '하드디스크', '메모리', 'ram', '그래픽카드', '파워서플라이', '고객표시기', '고객용표시', 'cdp', '스위치', 'ups', '케이블', '어댑터', '아답터',
    '충전기', '거치대', '브라켓', '스탠드', '배터리', '스피커', '호출벨']],
  ['멀티탭', true, ['멀티탭', '써지오']],
  ['PC', true, ['서버', '본체', '컴퓨터', 'pc', '노트북']],
  ['포스다이', true, ['계산대', '포스다이', '키보드다이']],
  ['POS', true, ['pos', '포스', '터치모니터']],
  ['S/W·서비스', false, ['프로그램', '라이선스', '라이센스', 's/w', 'sw', '소프트웨어', '설치비', '유지보수', '출장', '공임', '세팅',
    '임대료', '렌탈료', '수수료', '서비스']],
];
export const ETC = '기타';
// 화면에 보이는 순서
const ORDER = ['POS', '키오스크', 'PC', '모니터', '프린터', '스캐너', '전자저울', '핸디터미널', '카드단말기', '무선단말기', '서명패드', '리더기·멀티패드',
  '키보드 리더기', '키보드', '마우스', '금전함', '포스다이', '네트워크', '멀티탭', '부품', '용지·소모품', 'S/W·서비스', ETC];
export const CATEGORIES = ORDER.map((n) => ({ name: n, equipment: CATEGORY_RULES.find((r) => r[0] === n)[1] }));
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
/** 제조사마다 사진을 쓰는지. 처음 값은 사실대로 '허락 처리 중'이고, 허락을 받았을 때만 바꾼다. */
export const MAKER_STATES = { on: '사용함, 허락은 대표가 처리 중', ok: '사용함, 허락 받음', off: '쓰지 않음' };
export const CONDS = ['', '신품', '중고', '불량·수리'];
export const USES = ['', '사용', '안 씀'];

/** '사용 여부' 칸에 적힌 말 → USES. 알아볼 수 없으면 null */
export function useOf(v) {
  const t = squash(v);
  if (!t) return '';
  if (/^(안씀|안쓴다|안쓰|미사용|사용안함|안함|불필요|x|n)/.test(t)) return '안 씀';
  return /^(사용|씀|쓴다|o|y|ㅇ)/.test(t) ? '사용' : null;
}
/** 금액 칸 → 원 단위 정수. 빈칸이면 null, 숫자가 아니면 NaN */
export function wonOf(v) {
  const t = String(v == null ? '' : v).replace(/[\s,원₩]/g, '');
  if (!t) return null;
  const n = Number(t);
  return /^\d+(\.\d+)?$/.test(t) && n <= 1e9 ? Math.round(n) : NaN;
}

/** 밖에서 받아 올 사진 주소로 써도 되는가 (이름이 있는 바깥 사이트). http 뿐인 제조사 사이트가 있어 http 도 받는다 — 받은 것이 사진인지는 따로 확인한다. */
export function safeWebUrl(v) {
  let u;
  try { u = new URL(String(v || '').trim()); } catch (_) { return ''; }
  const h = u.hostname.toLowerCase();
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return '';
  if (!/\.[a-z][a-z0-9-]*$/.test(h) || /(^|\.)(localhost|local|internal|invalid|test)$/.test(h)) return '';
  return u.href.length <= 1000 ? u.href : '';
}
/** 출처 링크로 보여 줄 주소 (http 도 허용, 그 밖의 종류는 버린다) */
export function pageUrl(v) {
  try { const u = new URL(String(v || '').trim()); return /^https?:$/.test(u.protocol) && u.href.length <= 1000 ? u.href : ''; } catch (_) { return ''; }
}

export const idOfCode = (code) => 'ec-' + code;
// 품목코드 칸이 add-01 처럼 적힌 줄은 이카운트에 없는 상품이다. 화면에는 품목코드 없이 '직접 추가한 상품'으로 보인다.
const OWN = /^add-\d{1,4}$/;
export const idOfRow = (r) => (OWN.test(r.code) ? 'my-' + r.code : idOfCode(r.code));

/** 들여온 한 줄 → 정리한 값. 품목코드나 품목명이 없으면 null. 읽지 못한 칸은 bad 에 센다 */
export function cleanRow(r) {
  const code = cut(r && r.code, 60), name = cut(r && r.name, 200);
  if (!code || !name) return null;
  const category = cut(r.category, 40), owner = cut(r.owner, 60), use = useOf(r.use), cond = cut(r.cond, 20);
  let bad = use === null ? 1 : 0;
  const won = (v) => { const n = wonOf(v); if (Number.isNaN(n)) { bad++; return null; } return n; };
  // 이카운트 단가의 0 은 "안 적음"이라 비운 것으로 본다. 직원이 표에 적은 0 은 0원이다.
  return {
    code, name, spec: cut(r.spec, 200), unit: cut(r.unit, 20), maker: cut(r.maker, 60), model: cut(r.model, 60),
    category: isCategory(category) ? category : '', cond: CONDS.includes(cond) ? cond : '', use: use || '',
    cost: won(r.cost), sale: won(r.sale), ecCost: won(r.ecCost) || null, ecSale: won(r.ecSale) || null,
    memo: cut(r.memo, 300), note: cut(r.note, 200),
    // 예전 견적서에서 뽑은 판매가. 이카운트 단가나 직원이 적은 판매가가 있으면 쓰지 않는다.
    oldSale: won(r.oldSale) || null, oldAt: /^20\d\d-(0[1-9]|1[0-2])$/.test(cut(r.oldAt, 7)) ? cut(r.oldAt, 7) : '', oldNote: cut(r.oldNote, 100),
    // 제조사 공식 사이트 사진만 받는다. 누구 것인지 적혀 있지 않으면 받지 않는다.
    owner, page: pageUrl(r.page), src: cut(r.kind, 20) === '공식' && owner ? safeWebUrl(r.src) : '', photoNote: cut(r.photoNote, 100), terms: cut(r.terms, 200), bad,
  };
}

/**
 * 들여온 값을 지금 상품에 합친다. 이카운트가 주인인 것(이름·규격·단위)만 늘 새 값으로 바꾸고,
 * 사람이 정한 분류·상태·사용 여부·메모와 이미 있는 사진은 그대로 둔다. 바뀐 게 없으면 null.
 * 직원용 정리표에 적힌 사용 여부·원가·판매가·메모는 사람이 정한 것으로 친다. 빈칸은 지우지 않는다.
 */
export function mergeImport(cur, r, off = new Set()) {
  const own = OWN.test(r.code), n = cur ? { ...cur } : { id: idOfRow(r), code: own ? '' : r.code, cond: '', use: '', memo: '', photo: null };
  const mine = { ...(n.byStaff || {}) };
  if (!own || !cur) { n.name = r.name; n.spec = r.spec; }
  n.unit = r.unit || n.unit || '';
  if (r.maker) n.maker = r.maker;
  if (r.model) n.model = r.model;
  if (r.note) n.note = r.note;
  if (r.memo) n.memo = r.memo;
  if (r.use) n.use = r.use;
  if (!mine.category) n.category = r.category || (cur && cur.category && !renamed(cur, r) ? cur.category : classify(r.name, r.spec));
  if (!mine.cond) n.cond = r.cond || condOf(r.name, r.spec) || (cur && !renamed(cur, r) ? cur.cond : '');
  for (const [k, ec] of [['cost', r.ecCost], ['sale', r.ecSale]]) {
    if (r[k] !== null) { n[k] = r[k]; mine[k] = true; if (k === 'sale') delete n.saleFrom; } else if (ec !== null && !mine[k]) { n[k] = ec; if (k === 'sale') delete n.saleFrom; }
  }
  // 비어 있거나 전에도 견적서에서 가져온 값일 때만 채운다
  if (r.oldSale !== null && !mine.sale && r.sale === null && r.ecSale === null && (n.sale == null || n.saleFrom)) { n.sale = r.oldSale; n.saleFrom = { at: r.oldAt, note: r.oldNote }; }
  if (Object.keys(mine).length) n.byStaff = mine;
  if (r.src && !(cur && cur.photo) && !(cur && cur.photoOff && cur.photoOff.owner === r.owner)) {
    n[off.has(r.owner) ? 'candOff' : 'cand'] = { src: r.src, page: r.page, kind: '공식', owner: r.owner, note: r.photoNote, terms: r.terms };
  }
  return cur && same(cur, n) ? null : n;
}
const renamed = (cur, r) => cur.name !== r.name || (cur.spec || '') !== r.spec;
const flat = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, v[x]])) : v));
const same = (a, b) => flat(a) === flat(b);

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
  if ('use' in p) {
    if (!USES.includes(p.use)) return { error: '사용 여부를 목록에서 골라 주세요' };
    n.use = p.use;
  }
  for (const [k, name] of [['cost', '원가'], ['sale', '판매가']]) {
    if (!(k in p)) continue;
    const v = wonOf(p[k]);
    if (Number.isNaN(v)) return { error: `${name}는 숫자로만 적어 주세요` };
    n[k] = v; n.byStaff[k] = true;
    if (k === 'sale') delete n.saleFrom;
  }
  if ('maker' in p) n.maker = cut(p.maker, 60);
  if ('model' in p) n.model = cut(p.model, 60);
  if ('memo' in p) n.memo = cut(p.memo, 300);
  // 이름과 규격은 이카운트가 주인이다. 직원이 직접 추가한 상품만 여기서 고친다.
  if (!cur.code) {
    if ('name' in p) { if (!cut(p.name, 200)) return { error: '상품명을 적어 주세요' }; n.name = cut(p.name, 200); }
    if ('spec' in p) n.spec = cut(p.spec, 200);
  }
  return { item: n };
}

/** 이카운트에 없는 상품을 직원이 추가 (조립 서버 등) */
export function newItem(p, id, who) {
  const name = cut(p && p.name, 200);
  if (!name) return { error: '상품명을 적어 주세요' };
  const blank = { id, code: '', name, spec: '', unit: '', category: classify(name, p.spec), cond: '', use: '사용', memo: '', photo: null, addedBy: who };
  const { category, ...rest } = p;
  return applyPatch(blank, category ? p : rest);
}

export const photoUrl = (key) => '/api/product-image?key=' + encodeURIComponent(key);

/**
 * 한 제조사의 사진을 뺀다(off=true) 또는 다시 쓴다. photo·cand 를 photoOff·candOff 로 옮겨 두므로
 * 목록·메신저·견적서 어디서도 보이지 않고, 켜면 그대로 돌아온다. 옮길 것이 없으면 null.
 */
export function switchMaker(d, name, off) {
  const n = { ...d }; let hit = false;
  for (const k of ['photo', 'cand']) {
    const from = off ? k : k + 'Off', to = off ? k + 'Off' : k, ph = n[from];
    if (!ph || ph.kind !== '공식' || ph.owner !== name || (!off && (n.photo || n[to]))) continue;
    n[to] = ph; delete n[from]; hit = true;
  }
  return hit ? n : null;
}

/** 상품들 → 사진을 가져온 제조사마다 { name, state, label, items, models, page, terms }. states: 이름 → 상태 */
export function makersOf(docs, states = new Map()) {
  const m = new Map();
  for (const d of docs) {
    const ph = d && [d.photo, d.photoOff, d.cand, d.candOff].find((x) => x && x.kind === '공식' && x.owner);
    if (!ph) continue;
    const x = m.get(ph.owner) || { name: ph.owner, items: 0, models: [], page: '', terms: '' };
    x.items++; x.page = x.page || ph.page || ''; x.terms = x.terms || ph.terms || '';
    if (d.model && !x.models.includes(d.model)) x.models.push(d.model);
    m.set(ph.owner, x);
  }
  return [...m.values()].map((x) => { const state = states.get(x.name) || 'on'; return { ...x, state, label: MAKER_STATES[state] }; }).sort((a, b) => b.items - a.items || a.name.localeCompare(b.name, 'ko'));
}

/** 'YYYY-MM' 이 3년보다 오래됐는가. 날짜를 모르면 오래된 것으로 본다 */
export const isOld = (at, now = Date.now()) => { const [y, m] = String(at || '').split('-').map(Number), d = new Date(now); return !y || (d.getUTCFullYear() - y) * 12 + d.getUTCMonth() + 1 - m > 36; };

/** 표 한 줄 → 화면·견적서·메신저가 받는 모양. 원가·판매가는 prices 를 달라고 할 때만 */
export function toPublic(row, prices = false) {
  let d; try { d = JSON.parse(row.data); } catch (_) { return null; }
  if (!d || !d.id) return null;
  const ph = d.photo && d.photo.key ? d.photo : null, won = (v) => (typeof v === 'number' ? v : null);
  return {
    id: d.id, code: d.code || '', name: d.name || '', spec: d.spec || '', unit: d.unit || '',
    category: isCategory(d.category) ? d.category : ETC, maker: d.maker || '', model: d.model || '',
    cond: d.cond || '', use: d.use || '', hidden: d.use === '안 씀', memo: d.memo || '', note: d.note || '',
    photo: ph ? { key: ph.key, url: photoUrl(ph.key), kind: ph.kind || '', owner: ph.owner || '', page: ph.page || '', note: ph.note || '' } : null,
    photoTodo: !ph && !!(d.cand && d.cand.src),
    ...(prices ? { cost: won(d.cost), sale: won(d.sale), saleFrom: d.saleFrom && won(d.sale) !== null ? { at: d.saleFrom.at, note: d.saleFrom.note, old: isOld(d.saleFrom.at) } : null } : {}),
    version: Number(row.version) || 1, updatedAt: Number(row.updated_at) || 0,
  };
}

const ready = new WeakSet();
export async function ensureProducts(db) {
  if (ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT '')`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS photo_makers (
    name TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`).run();
  ready.add(db);
}
/** 제조사 이름 → 'on' | 'ok' | 'off'. 표에 없으면 'on' */
export async function makerStates(db) {
  return new Map(((await db.prepare(`SELECT name, state FROM photo_makers`).all()).results || []).map((r) => [r.name, r.state]));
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
    if (saved) return { status: 200, item: toPublic(saved, true) };
  }
  return { status: 409, error: 'busy', message: '다른 사람이 함께 고치고 있어요. 잠시 뒤 다시 눌러 주세요' };
}
