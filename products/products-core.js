/**
 * 📦 상품 목록 공용 모듈 — work 화면과 메신저가 같이 쓴다 (2026-12-23)
 *
 *   import { loadProducts, searchProducts, pickProduct } from '/products/products-core.js';
 *   loadProducts({ prices: true }) 로 부르면 상품마다 cost(원가)·sale(판매가)이 붙는다.
 *   const { items, categories } = await loadProducts();      // 바뀐 게 없으면 브라우저가 304 로 끝낸다
 *   const item = await pickProduct({ category: '카드단말기' }); // 사진으로 고르는 창. 닫으면 null
 *
 * 업무에는 고른 상품의 id 와 name 을 함께 적는다. 나중에 이름이 바뀌어도 그때 이름이 남는다.
 */
export async function loadProducts({ prices = false } = {}) {
  const r = await fetch('/api/products' + (prices ? '?prices=1' : ''), { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || (r.status === 401 ? '로그인이 필요해요' : '목록을 불러오지 못했어요')), { status: r.status });
  return j;
}

const tight = (s) => String(s || '').toLowerCase().replace(/[\s\-_()[\],./]+/g, '');

/** 띄어 쓴 낱말이 모두 들어 있는 상품. 이름이나 모델이 그 말로 시작하면 먼저. */
export function searchProducts(items, q = '', o = {}) {
  const words = String(q).split(/\s+/).map(tight).filter(Boolean);
  const eq = o.equipmentOnly && o.categories ? new Set(o.categories.filter((c) => c.equipment).map((c) => c.name)) : null;
  const out = [];
  for (const it of items) {
    if (it.hidden && !o.includeHidden) continue;
    if (o.category && it.category !== o.category) continue;
    if (!o.category && eq && !eq.has(it.category)) continue;
    const hay = tight([it.name, it.spec, it.model, it.maker, it.code, it.category].join(' '));
    if (!words.every((w) => hay.includes(w))) continue;
    const first = words[0], head = first && (tight(it.name).startsWith(first) || tight(it.model).startsWith(first));
    out.push([head ? 0 : 1, it]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, 'ko', { numeric: true })).map((x) => x[1]);
}

/* ── 파일 읽기 ── */
export function parseCsv(text) {
  const rows = []; let row = [], v = '', quoted = false;
  const s = String(text).replace(/^\ufeff/, '');
  const sep = (s.split('\n', 1)[0].match(/\t/g) || []).length > (s.split('\n', 1)[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') v += c; else if (s[i + 1] === '"') { v += '"'; i++; } else quoted = false; }
    else if (c === '"' && v === '') quoted = true;
    else if (c === sep) { row.push(v); v = ''; }
    else if (c === '\n') { row.push(v.replace(/\r$/, '')); rows.push(row); row = []; v = ''; }
    else v += c;
  }
  if (v || row.length) { row.push(v.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLS = {
  code: ['품목코드'], name: ['품목명'], spec: ['규격', '규격명', '규격정보'], unit: ['단위'],
  category: ['분류'], maker: ['제조사'], model: ['모델'], cond: ['상태'], use: ['사용 여부'], memo: ['메모'], note: ['확인할 내용'],
  cost: ['원가', '원가(원)'], sale: ['판매가', '판매가(원)'], ecCost: ['입고단가'], ecSale: ['출고단가'], oldSale: ['견적 판매가'], oldAt: ['견적 날짜'], oldNote: ['견적 메모'],
  page: ['사진 페이지'], src: ['사진 주소'], kind: ['사진 구분'], owner: ['사진 제조사'], photoNote: ['사진 메모'], terms: ['사진 이용 조건'],
};
/** 표(줄들의 배열) → 들여올 줄. "카테고리(추정)" 열은 쓰지 않는다. */
export function rowsToProducts(rows) {
  const key = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
  for (let h = 0; h < Math.min(rows.length, 20); h++) {
    const head = (rows[h] || []).map(key), at = {};
    for (const [f, names] of Object.entries(COLS)) { const i = head.findIndex((x) => names.some((n) => key(n) === x)); if (i >= 0) at[f] = i; }
    if (at.code == null || at.name == null) continue;
    return rows.slice(h + 1).map((r) => Object.fromEntries(Object.entries(at).map(([f, i]) => [f, String(r[i] == null ? '' : r[i]).trim()]))).filter((r) => r.code && r.name);
  }
  return null;
}
const NO_HEAD = '"품목코드"와 "품목명" 열이 있는 엑셀이나 CSV 파일을 골라 주세요';
/** 이카운트 품목 CSV, 직원용 정리표(xlsx) → 들여올 줄. getXlsx 는 엑셀 파일일 때만 부른다 (SheetJS 를 돌려준다). */
export async function readProductFile(buf, getXlsx) {
  const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const X = await getXlsx(), wb = X.read(b, { type: 'array' });
    for (const n of wb.SheetNames) { const r = rowsToProducts(X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' })); if (r) return r; }
    throw new Error(NO_HEAD);
  }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { text = new TextDecoder('euc-kr').decode(b); }
  const r = rowsToProducts(parseCsv(text)); if (!r) throw new Error(NO_HEAD);
  return r;
}

/* ── 사진으로 고르는 창 ── */
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const label = (it) => it.name + (it.spec && !it.name.includes(it.spec) ? ' ' + it.spec : '');
export const photoHtml = (it) => it.photo
  ? `<img src="${esc(it.photo.url)}" alt="${esc(label(it))}" loading="lazy">`
  : `<span class="np">사진 없음</span>`;

const CSS = `.nspk{border:0;padding:0;border-radius:14px;width:min(720px,calc(100vw - 24px));height:min(640px,calc(100dvh - 24px));color:#1A1614;font-family:inherit}
.nspk::backdrop{background:rgba(26,22,20,.5)}.nspk form{display:flex;flex-direction:column;height:100%}
.nspk header{display:flex;gap:8px;padding:12px;border-bottom:1px solid #E5E7EB}.nspk input{flex:1;min-width:0;font:inherit;font-size:16px;padding:9px 12px;border:1px solid #D1D5DB;border-radius:9px}
.nspk header button{font:inherit;min-width:44px;min-height:44px;border:1px solid #D1D5DB;background:#fff;border-radius:9px;cursor:pointer}
.nspk ul{list-style:none;margin:0;padding:12px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(136px,1fr));gap:10px;align-content:start}
.nspk li button{width:100%;height:100%;text-align:left;font:inherit;font-size:13px;line-height:1.35;border:1px solid #E5E7EB;border-radius:10px;background:#fff;padding:8px;cursor:pointer}
.nspk li button:hover,.nspk li button:focus-visible{border-color:#1A1614}.nspk img,.nspk .np{display:flex;align-items:center;justify-content:center;width:100%;height:96px;object-fit:contain;margin-bottom:6px;color:#6B7280;background:#F9FAFB;border-radius:6px}
.nspk small{display:block;color:#6B7280}.nspk p{padding:24px;text-align:center;color:#6B7280}`;

export async function pickProduct(o = {}) {
  const data = o.data || await loadProducts();
  if (!document.getElementById('nspk-css')) document.head.insertAdjacentHTML('beforeend', `<style id="nspk-css">${CSS}</style>`);
  const d = document.createElement('dialog');
  d.className = 'nspk';
  d.innerHTML = `<form method="dialog"><header><input type="search" aria-label="상품 찾기" placeholder="상품명이나 모델로 찾기"><button value="">닫기</button></header><ul></ul></form>`;
  document.body.append(d);
  const input = d.querySelector('input'), ul = d.querySelector('ul');
  const draw = () => {
    const list = searchProducts(data.items, input.value, { category: o.category, equipmentOnly: true, categories: data.categories }).slice(0, 120);
    ul.innerHTML = list.map((it) => `<li><button value="${esc(it.id)}">${photoHtml(it)}${esc(label(it))}<small>${esc([it.cond, it.category].filter(Boolean).join(' · '))}</small></button></li>`).join('')
      || '<p>찾는 상품이 없어요</p>';
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  draw(); d.showModal(); input.focus();
  return new Promise((done) => d.addEventListener('close', () => { d.remove(); done(data.items.find((x) => x.id === d.returnValue) || null); }, { once: true }));
}
