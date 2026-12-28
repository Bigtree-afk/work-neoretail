/**
 * 📄 견적서 서버 규칙 (2026-12-24) — 직원용 functions/api/quotes.js, 고객 링크용 functions/api/quote-view.js 가 함께 쓴다
 *
 * 저장: 작업과 같은 D1(work-jobs)에 표 두 개. 처음 쓸 때 만든다. 작업·상품 표는 읽기만 한다.
 * 고객 링크: 만들 때 고객이 볼 내용(pub)을 따로 떠 둔다 → 그 뒤에 견적을 고쳐도 "링크에 반영"을 누르기 전에는 바뀌지 않는다.
 * 회사 정보와 계약서 문구: quote_settings 표에만 둔다 (저장소가 공개라서 코드에 적지 않는다).
 * 원가: 카탈로그에는 원가가 함께 있다. itemList() 가 이름·판매가만 골라 내보내므로 견적 화면에도 원가가 가지 않는다.
 */
import { photoOut } from '../../quote/core.js';

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
});
export const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };

const ready = new WeakSet();
export async function ensureQuotes(db) {
  if (ready.has(db)) return;
  await db.batch([
    `CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
       contract TEXT, token TEXT UNIQUE, pub TEXT, pub_photos TEXT, pub_version INTEGER, until INTEGER, removed INTEGER NOT NULL DEFAULT 0, job TEXT, sent_at INTEGER, sent_how TEXT,
       created_at INTEGER NOT NULL, created_by TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS quotes_job ON quotes (job)`,
    `CREATE TABLE IF NOT EXISTS quote_words (w TEXT NOT NULL, ref TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, at INTEGER NOT NULL, PRIMARY KEY (w, ref))`,
    `CREATE TABLE IF NOT EXISTS quote_presets (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, data TEXT NOT NULL, by_email TEXT NOT NULL, at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS quote_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  ].map((s) => db.prepare(s)));
  ready.add(db);
}

/** 상품 목록 표(/products/)를 읽는다. 아직 배포되지 않아 표가 없으면 빈 목록 */
async function productRows(db, id) {
  try {
    const st = db.prepare(`SELECT data FROM products${id ? ' WHERE id = ?1' : ''}`);
    return ((await (id ? st.bind(id) : st).all()).results || []).map((r) => parse(r.data)).filter((d) => d && d.id);
  } catch (e) { if (/no such table/i.test(String(e && e.message))) return []; throw e; }
}
const photoOf = (d) => (d && d.photo && d.photo.key ? { key: d.photo.key, kind: String(d.photo.kind || ''), out: photoOut(d.photo) } : null);
export async function productPhoto(db, id) { return id ? photoOf((await productRows(db, id))[0]) : null; }

/** 견적에 넣을 수 있는 것: 장비 카탈로그(판매가 있음) + 상품 목록(사진 있음). 원가는 여기서 끊긴다 */
export async function itemList(env) {
  const cat = (env.STORES_KV && parse(await env.STORES_KV.get('equipment_catalog'))) || {};
  const price = (v) => (Number(v) > 0 ? Math.round(Number(v)) : null);   // 0 은 "아직 안 적음"
  return [
    ...(Array.isArray(cat.items) ? cat.items : []).filter((x) => x && x.id && x.name)
      .map((x) => ({ ref: String(x.id), name: String(x.name), spec: '', category: String(x.category || ''), price: price(x.salePrice), photo: null })),
    ...(await productRows(env.JOBS_DB)).filter((d) => d.name && !d.hidden && d.use !== '안 씀').map((d) => {
      const p = photoOf(d);
      return { ref: d.id, name: d.name, spec: d.spec || '', category: d.category || '', maker: d.maker || '', model: d.model || '', cond: d.cond || '', price: price(d.sale), photo: p && { url: '/api/product-image?key=' + encodeURIComponent(p.key), kind: p.kind, out: p.out } };
    }),
  ];
}

export async function photoResponse(env, key) {
  const o = key && env.PRODUCT_PHOTOS && /^products\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.jpg$/.test(key) ? await env.PRODUCT_PHOTOS.get(key) : null;
  if (!o) return json({ error: 'no_photo' }, 404);
  return new Response(o.body, { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

export const newToken = () => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
