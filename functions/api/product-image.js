/**
 * 📷 상품 사진 (2026-12-23) — 사진은 상품 사진 전용 비공개 R2 버킷(work-products)에만 둔다. DB 에는 파일 이름만.
 *
 *   GET  /api/product-image?key=products/…  → 저장된 사진 (로그인한 직원만, _middleware.js)
 *   GET  /api/product-image?source=<상품 id> → 그 상품에 적어 둔 웹 사진을 받아 그대로 돌려준다 (관리자만, 저장은 안 함)
 *   POST /api/product-image?id=<상품 id>&from=web|found|own   본문 = JPEG  → { ok, item }
 *        from=web   : 적어 둔 웹 사진을 화면이 줄여서 올린 것 → 출처를 함께 남긴다 (관리자만)
 *        from=found : 직원이 제조사 공식 사이트에서 받은 사진. &owner= 제조사, &page= 그 사진이 있는 주소 (둘 다 있어야 함)
 *        from=own   : 직원이 직접 찍은 사진
 *
 * 버킷에는 공개 주소가 없다. 손님에게 보이는 견적서 링크는 이 주소가 아니라 견적서 쪽에서 따로 내보낸다.
 */
import { ADMIN_EMAILS } from '../_shared/auth.js';
import { ensureProducts, makerStates, pageUrl, safeWebUrl, updateProduct } from '../_shared/products.js';

const MAX_SAVE = 2 * 1024 * 1024, MAX_SOURCE = 12 * 1024 * 1024, HOPS = 3;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const isAdmin = (email) => ADMIN_EMAILS.includes(String(email || '').toLowerCase());

/** 파일 앞부분으로 진짜 사진인지 본다 (서버가 준 content-type 은 믿지 않는다) */
export function imageType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const s = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length > 12 && s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (b.length > 6 && s(0, 4) === 'GIF8') return 'image/gif';
  return '';
}

export async function onRequestGet({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  const q = new URL(request.url).searchParams, key = q.get('key'), source = q.get('source');
  if (key) {
    if (!env.PRODUCT_PHOTOS) return json({ error: 'r2_not_bound' }, 500);
    if (!/^products\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.jpg$/.test(key)) return json({ error: 'bad_key' }, 400);
    const o = await env.PRODUCT_PHOTOS.get(key);
    if (!o) return json({ error: 'not_found' }, 404);
    // 사진을 바꾸면 이름이 달라지므로 오래 기억해도 된다. 로그인한 사람의 브라우저에만.
    return new Response(o.body, { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable' } });
  }
  if (source) {
    if (!isAdmin(email)) return json({ error: 'admin_only' }, 403);
    await ensureProducts(env.JOBS_DB);
    const row = await env.JOBS_DB.prepare(`SELECT data FROM products WHERE id = ?1`).bind(source).first();
    const cand = row && JSON.parse(row.data).cand;
    return cand ? fetchSource(cand) : json({ error: 'no_source', message: '적어 둔 사진 주소가 없어요' }, 404);
  }
  return json({ error: 'bad_request' }, 400);
}

async function fetchSource(cand) {
  let url = safeWebUrl(cand.src);
  try {
    for (let i = 0; url && i <= HOPS; i++) {
      const r = await fetch(url, { redirect: 'manual', headers: { accept: 'image/*' } });
      if (r.status >= 300 && r.status < 400) { url = safeWebUrl(new URL(r.headers.get('location') || '', url).href); continue; }
      if (!r.ok || Number(r.headers.get('content-length') || 0) > MAX_SOURCE) break;
      const b = await readUpTo(r.body, MAX_SOURCE), type = b && imageType(b);
      if (!type) break;
      return new Response(b, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
    }
  } catch (_) { /* 아래에서 한 번에 알린다 */ }
  return json({ error: 'source_failed', message: '그 사이트에서 사진을 받지 못했어요' }, 502);
}

async function readUpTo(stream, max) {
  const parts = []; let n = 0;
  for (const rd = stream.getReader(); ;) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.length;
    if (n > max) { await rd.cancel(); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  if (!env.PRODUCT_PHOTOS || !env.JOBS_DB) return json({ error: 'not_bound' }, 500);
  // 다른 사이트의 폼은 image/jpeg 로 보낼 수 없다
  if (!/^image\/jpeg\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const q = new URL(request.url).searchParams, id = String(q.get('id') || ''), from = q.get('from'), web = from === 'web';
  if (!['web', 'found', 'own'].includes(from)) return json({ error: 'bad_request' }, 400);
  if (web && !isAdmin(email)) return json({ error: 'admin_only', message: '관리자만 할 수 있어요' }, 403);
  const owner = String(q.get('owner') || '').trim().slice(0, 60), page = pageUrl(q.get('page'));
  if (from === 'found' && (!owner || !page)) return json({ error: 'bad_request', message: '제조사 이름과 사진이 있던 주소를 적어 주세요' }, 400);
  if (Number(request.headers.get('content-length') || 0) > MAX_SAVE) return json({ error: 'too_big', message: '사진이 너무 커요' }, 413);
  const b = await readUpTo(request.body, MAX_SAVE);
  if (!b) return json({ error: 'too_big', message: '사진이 너무 커요' }, 413);
  if (imageType(b) !== 'image/jpeg') return json({ error: 'not_image', message: '사진 파일이 아니에요' }, 400);

  await ensureProducts(env.JOBS_DB);
  const row = await env.JOBS_DB.prepare(`SELECT data FROM products WHERE id = ?1`).bind(id).first();
  if (!row) return json({ error: 'not_found', message: '상품을 찾지 못했어요. 새로고침해 주세요' }, 404);
  if (web && !JSON.parse(row.data).cand) return json({ error: 'no_source', message: '적어 둔 사진 주소가 없어요' }, 409);
  const whose = web ? JSON.parse(row.data).cand.owner : from === 'found' ? owner : '';
  if (whose && (await makerStates(env.JOBS_DB)).get(whose) === 'off') return json({ error: 'maker_off', message: `${whose} 사진은 쓰지 않기로 했어요` }, 409);

  const key = `products/${id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  await env.PRODUCT_PHOTOS.put(key, b, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { product: encodeURIComponent(id), from } });
  // 예전 사진 파일은 지우지 않는다 (잘못 바꿨을 때 되돌릴 수 있게)
  const r = await updateProduct(env.JOBS_DB, id, email, (cur) => {
    const n = { ...cur, photo: web ? { ...cur.cand, key } : from === 'found' ? { key, kind: '공식', owner, page, by: email } : { key, kind: '직접 찍음', by: email } };
    if (web) { if (!cur.cand) return { error: '적어 둔 사진 주소가 없어요' }; delete n.cand; }
    return { item: n };
  });
  return r.item ? json({ ok: true, item: r.item }) : json({ error: r.error, message: r.message }, r.status);
}
