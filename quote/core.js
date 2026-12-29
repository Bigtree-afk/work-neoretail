/**
 * 📄 견적서 공용 규칙 (2026-12-24) — 서버(functions/)와 화면(quote/, q/)이 함께 쓴다
 *
 * 견적 하나의 모양 (직원만 봄)
 *   { id, no, to:{name, person}, storeId, date, valid, from:{…공급자}, staff:{name, phone}, vat:'별도'|'포함',
 *     job:{id, text}, items:[{ ref, name, spec, qty, price, free, photo, kind, used, month, inc }], memo, priceOk }
 *     job   = 이 견적을 부탁한 메신저 업무의 번호와 요청 글 (직원만 봄)
 *     ref   = 고른 장비·상품의 id (직접 적은 줄은 빈 값)
 *     price = 고객에게 보일 판매 단가. 아직 모르면 null. 0 은 free(무상으로 주기로 함)일 때만 내보낸다
 *     qty   = 0 이면 견적서에서 빠진다 (구성표에 깔아 둔 줄). 고객에게 나가는 것은 모두 live() 를 거친다
 *     kind  = 구성표의 줄 이름이나 직원이 말한 말, used = 중고. 둘 다 직원 화면에서 고를 때 쓴다
 *     month = 매달 내는 돈(프로그램 사용료). 견적 합계에 넣지 않고 따로 적는다 (예전 견적서와 같은 방식)
 *     spec  = 규격. 포스와 PC는 예전 견적서처럼 사양을 여러 줄로 적는다
 *     inc   = 값이 다른 줄(포스 세트)에 들어 있는 장비. 0원이고 '세트에 포함'으로 보인다
 *     priceOk = 가격을 확인한 표시. 그 뒤에 품목, 수량, 가격이 바뀌면 다시 확인해야 한다
 *     photo = 사진을 쓸 상품의 id. 사진 파일 이름과 출처는 서버가 상품 목록에서 찾는다
 *
 * 고객에게 나가는 것은 publicDoc() 이 고른 칸뿐이다. 새 칸을 더할 때는 고객이 봐도 되는지 먼저 확인할 것.
 * 원가는 견적 어디에도 담지 않는다 (cleanQuote 가 모르는 칸을 버린다).
 */
export const VATS = ['별도', '포함'];
export const MAX_ITEMS = 150, VALID_DAYS = 15;   // 유효기간은 견적일부터 15일이 기본
/** 고객에게 내보내도 되는 사진: 우리가 찍은 것, 제조사 사진(공식), 직원이 써도 된다고 확인한 것(ok). 직원이 안 된다고 한 제조사 사진과 나머지는 직원 화면에만 보인다
 *  제조사 사진은 2026-12-24 대표가 허락을 직접 받기로 하고 먼저 쓰기로 했다 */
export const photoOut = (p) => !!p && (p.kind === '직접 찍음' || p.ok === true || (p.kind === '공식' && p.ok !== false));

const cut = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const lines = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const num = (v, max) => { const n = Math.round(Number(String(v).replace(/,/g, ''))); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

export const today = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);   // KST
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** 그날이 끝나는 시각 (KST) */
export const endOfDay = (day) => Date.parse(day + 'T23:59:59+09:00');
export const won = (n) => Number(n || 0).toLocaleString('ko-KR');

export const FROM_KEYS = ['name', 'ceo', 'biz', 'address', 'phone', 'account'];
export const cleanFrom = (f) => Object.fromEntries(FROM_KEYS.map((k) => [k, cut(f && f[k], k === 'address' || k === 'account' ? 120 : 60)]));

export function blankQuote(now) {
  const date = today(now);
  return { id: '', no: '', to: { name: '', person: '' }, storeId: '', date, valid: addDays(date, VALID_DAYS), from: cleanFrom(), staff: { name: '', phone: '' }, vat: '별도', job: { id: '', text: '' }, items: [], memo: '', priceOk: '' };
}

export function cleanQuote(q) {
  q = q || {};
  const date = isDay(q.date) ? q.date : today(), valid = isDay(q.valid) ? q.valid : addDays(date, VALID_DAYS);
  return {
    id: cut(q.id, 40), no: cut(q.no, 20),
    to: { name: cut(q.to && q.to.name, 80), person: cut(q.to && q.to.person, 40) }, storeId: cut(q.storeId, 80),
    date, valid, from: cleanFrom(q.from), staff: { name: cut(q.staff && q.staff.name, 40), phone: cut(q.staff && q.staff.phone, 40) },
    vat: VATS.includes(q.vat) ? q.vat : VATS[0], job: { id: cut(q.job && q.job.id, 80), text: lines(q.job && q.job.text, 2000) },
    items: (Array.isArray(q.items) ? q.items : []).slice(0, MAX_ITEMS).map((x) => ({
      ref: cut(x && x.ref, 80), name: cut(x && x.name, 120), spec: lines(x && x.spec, 800), qty: num(x && x.qty, 9999),
      price: x && x.free ? 0 : x == null || x.price == null || x.price === '' ? null : num(x.price, 999999999), free: !!(x && x.free), photo: cut(x && x.photo, 80) || null,
      kind: cut(x && x.kind, 60), used: !!(x && x.used), ...(x && x.month ? { month: true } : {}), ...(x && x.inc && !Number(x.price) ? { inc: true, price: 0 } : {}),
    })),
    memo: lines(q.memo, 1000), priceOk: cut(q.priceOk, 20),
  };
}

/** 견적서에 들어가는 줄 */
export const live = (q) => q.items.filter((x) => x.qty > 0);
/** 견적서의 부분. 예전부터 쓰던 견적서와 같은 차례로 소계를 낸다. 계산대와 저울은 따로 견적하거나 업체에 직접 결제하는 매장이 있어 나눠 둔다 */
export const PARTS = ['계산대 포스 세트', '컴퓨터', '매장 장비와 설치', '포스 다이와 돈통', '저울', '매달 내는 사용료'];
export function partOf(x) {
  const s = x.kind || x.name, set = /다이|돈통/.test(s) || /프로그램|라이선스/.test(s) ? false : /포스(?!\s*용지)|키오스크|셀프\s*계산대|클라이언트|듀얼\s*모니터|영수증\s*프린터|스캐너|금전등록기/.test(s);
  return x.month ? 5 : /저울/.test(s) ? 4 : set ? 0 : /다이|돈통|계산대/.test(s) && !/모니터/.test(s) ? 3 : /서버|사무실|노트북|윈도우|컴퓨터|그래픽|데스크탑|(?:^|\s)PC/i.test(s) && !/프로그램/.test(s) ? 1 : 2;
}
/** 고객에게 보이는 차례대로 놓은 줄. 사진 번호도 이 차례를 따른다 */
export const ordered = (q) => PARTS.flatMap((_, i) => live(q).filter((x) => partOf(x) === i));
/** 프리셋이 까는 장비별 대략 가격. 진짜 값은 D1 quote_settings 에만 둔다 (저장소가 공개라서) */
export const cleanGuide = (l) => (Array.isArray(l) ? l : []).slice(0, 120).map((g) => ({ kind: cut(g && g.kind, 60), name: cut(g && g.name, 120), spec: lines(g && g.spec, 800), model: cut(g && g.model, 60), price: g && num(g.price, 999999999) > 0 ? num(g.price, 999999999) : null, at: cut(g && g.at, 40) })).filter((g) => g.kind && (g.name || g.price != null));
export const noPrice = (x) => !x.inc && (x.price == null || (!x.price && !x.free));
const label = (l) => l.slice(0, 3).map((x) => x.name || x.kind || '이름 없는 줄').join(', ') + (l.length > 3 ? ` 외 ${l.length - 3}개` : '');
/** 지금 품목과 가격의 지문 */
export function priceKey(q) { let h = 5381; for (const ch of JSON.stringify([q.vat, live(q).map((x) => [x.name, x.qty, x.price, x.free, x.used, ...(x.month ? [1] : []), ...(x.inc ? [2] : [])])])) h = (h * 33 + ch.codePointAt(0)) >>> 0; return h.toString(36); }

/** 고객에게 주기 전에 채워야 할 것. 없으면 빈 배열 */
export function missing(q) {
  const m = [], on = live(q), blank = on.filter((x) => !x.name), free = on.filter((x) => x.name && noPrice(x));
  if (!q.to.name) m.push('받는 분');
  if (!q.from.name) m.push('견적 내는 회사');
  if (!on.length) m.push('품목');
  if (blank.length) m.push(`고르지 않은 장비(${label(blank)})`);
  if (free.length) m.push(`가격(${label(free)})`);
  if (q.valid < q.date) m.push('견적일보다 늦은 유효기간');
  if (!m.length && q.priceOk !== priceKey(q)) m.push('가격 확인');
  return m;
}

export function totals(q) {
  const add = (month) => split(live(q).filter((x) => !!x.month === month).reduce((s, x) => s + (x.price || 0) * x.qty, 0), q.vat), once = add(false), month = add(true);
  return month.total ? { ...once, month } : once;
}
function split(sum, how) {
  if (how === '포함') { const supply = Math.round(sum / 1.1); return { supply, vat: sum - supply, total: sum }; }
  const vat = Math.round(sum * 0.1);
  return { supply: sum, vat, total: sum + vat };
}

/** 3500000 → "삼백오십만" */
export function hangul(n) {
  if (!n) return '영';
  const d = '영일이삼사오육칠팔구', u = ['', '십', '백', '천'], g = ['', '만', '억', '조'];
  let out = '';
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1e4)) {
    let part = '';
    for (let j = 0, m = n % 1e4; m > 0; j++, m = Math.floor(m / 10)) if (m % 10) part = d[m % 10] + u[j] + part;
    if (part) out = part + g[i] + out;
  }
  return out;
}

/**
 * 고객이 보는 견적서. 파일도 링크도 이것만으로 그린다.
 * @param photoOk (상품 id) => 이 사진을 밖으로 내보내도 되는가
 */
export function publicDoc(q, photoOk) {
  const on = ordered(q), sum = (i) => on.filter((x) => partOf(x) === i).reduce((s, x) => s + (x.price || 0) * x.qty, 0);
  const parts = PARTS.map((name, i) => ({ name, at: on.findIndex((x) => partOf(x) === i), sum: sum(i) })).filter((p) => p.at >= 0);
  return {
    no: q.no, to: { name: q.to.name, person: q.to.person }, date: q.date, valid: q.valid, vat: q.vat,
    from: cleanFrom(q.from), staff: { name: q.staff.name, phone: q.staff.phone },
    items: on.map((x) => ({ name: x.name + (x.used && !/중고/.test(x.name) ? ' (중고)' : ''), spec: x.spec, qty: x.qty, price: x.price, ...(x.inc ? { inc: true } : {}), photo: !!(x.photo && photoOk(x.photo)) })),
    ...(parts.length > 1 || on.some((x) => x.month) ? { parts } : {}), ...totals(q), memo: q.memo,
  };
}
/** 고객이 덧셈을 따라갈 수 있게 적는 말. 줄마다 적힌 금액과 맨 위 합계는 부가세만큼 다르다 */
export const vatNote = (d) => (d.vat === '포함' ? '단가와 금액은 부가세 포함' : '단가와 금액은 부가세 별도');
/** 합계에 드는 묶음만. 매달 내는 사용료는 빠진다 */
export const sumParts = (d) => (d.parts || []).filter((p) => p.name !== PARTS[PARTS.length - 1]);
export const partSum = (p) => (p.name === PARTS[PARTS.length - 1] ? `한 달 ${won(p.sum)}원, 합계와 따로` : `소계 ${won(p.sum)}원`);
export const dayText = (s) => { const [y, m, d] = String(s).split('-'); return `${y}년 ${+m}월 ${+d}일`; };
