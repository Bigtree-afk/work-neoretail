/**
 * 📄 견적서 공용 규칙 (2026-12-24) — 서버(functions/)와 화면(quote/, q/)이 함께 쓴다
 *
 * 견적 하나의 모양 (직원만 봄)
 *   { id, no, to:{name, person}, storeId, date, valid, from:{…공급자}, staff:{name, phone}, vat:'별도'|'포함',
 *     job:{id, text}, items:[{ ref, name, spec, qty, price, photo }], memo }
 *     job   = 이 견적을 부탁한 메신저 업무의 번호와 요청 글 (직원만 봄)
 *     ref   = 고른 장비·상품의 id (직접 적은 줄은 빈 값)
 *     price = 고객에게 보일 판매 단가. 아직 모르면 null (0 은 "무상")
 *     photo = 사진을 쓸 상품의 id. 사진 파일 이름과 출처는 서버가 상품 목록에서 찾는다
 *
 * 고객에게 나가는 것은 publicDoc() 이 고른 칸뿐이다. 새 칸을 더할 때는 고객이 봐도 되는지 먼저 확인할 것.
 * 원가는 견적 어디에도 담지 않는다 (cleanQuote 가 모르는 칸을 버린다).
 */
export const VATS = ['별도', '포함'];
export const MAX_ITEMS = 60, VALID_DAYS = 15;   // 유효기간은 견적일부터 15일이 기본
/** 고객에게 내보내도 되는 사진. 판매처와 웹에서 찾은 사진은 사용 허락을 확인하지 못해 직원 화면에만 보인다 */
export const PHOTO_OUT = ['공식', '직접 찍음'];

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
  return { id: '', no: '', to: { name: '', person: '' }, storeId: '', date, valid: addDays(date, VALID_DAYS), from: cleanFrom(), staff: { name: '', phone: '' }, vat: '별도', job: { id: '', text: '' }, items: [], memo: '' };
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
      ref: cut(x && x.ref, 80), name: cut(x && x.name, 120), spec: cut(x && x.spec, 160), qty: num(x && x.qty, 9999),
      price: x == null || x.price == null || x.price === '' ? null : num(x.price, 999999999), photo: cut(x && x.photo, 80) || null,
    })),
    memo: lines(q.memo, 1000),
  };
}

/** 고객에게 주기 전에 채워야 할 것. 없으면 빈 배열 */
export function missing(q) {
  const m = [], live = q.items.filter((x) => x.name);
  if (!q.to.name) m.push('받는 분');
  if (!q.from.name) m.push('공급자');
  if (!live.length) m.push('품목');
  if (q.items.some((x) => !x.name)) m.push('이름이 빈 품목');
  if (live.some((x) => x.price == null)) m.push('단가가 빈 품목');
  if (live.some((x) => !x.qty)) m.push('수량이 0인 품목');
  if (q.valid < q.date) m.push('견적일보다 늦은 유효기간');
  return m;
}

export function totals(q) {
  const sum = q.items.reduce((s, x) => s + (x.price || 0) * x.qty, 0);
  if (q.vat === '포함') { const supply = Math.round(sum / 1.1); return { supply, vat: sum - supply, total: sum }; }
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
  return {
    no: q.no, to: { name: q.to.name, person: q.to.person }, date: q.date, valid: q.valid, vat: q.vat,
    from: cleanFrom(q.from), staff: { name: q.staff.name, phone: q.staff.phone },
    items: q.items.map((x) => ({ name: x.name, spec: x.spec, qty: x.qty, price: x.price, photo: !!(x.photo && photoOk(x.photo)) })),
    ...totals(q), memo: q.memo,
  };
}
export const dayText = (s) => { const [y, m, d] = String(s).split('-'); return `${y}년 ${+m}월 ${+d}일`; };
