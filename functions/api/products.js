/**
 * 📦 상품 목록 API (2026-12-23) — 화면은 /products/, 규칙은 functions/_shared/products.js
 *
 *   GET  /api/products                         → { items, categories, canImport }  (바뀐 게 없으면 304)
 *   POST /api/products { op:'save', id, patch } → { ok, item }          직원 누구나 (분류·상태·제조사·모델·메모·숨김)
 *   POST /api/products { op:'import', rows, dryRun } → { ok, added, changed, same, skipped, missing }   관리자만
 *
 * 로그인은 _middleware.js 가 확인한다. 들여오기는 상품을 지우지 않는다 (파일에 없는 상품은 개수만 알려 준다).
 */
import { ADMIN_EMAILS } from '../_shared/auth.js';
import { CATEGORIES, applyPatch, cleanRow, ensureProducts, idOfCode, mergeImport, toPublic, updateProduct } from '../_shared/products.js';

const MAX_BODY = 2_000_000, MAX_ROWS = 3000, CHUNK = 200;
const json = (obj, status = 200, extra) => new Response(status === 304 ? null : JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-cache', ...(extra || {}) },
});
const isAdmin = (email) => ADMIN_EMAILS.includes(String(email || '').toLowerCase());

export async function onRequestGet({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  if (!env.JOBS_DB) return json({ error: 'db_not_bound' }, 500);
  await ensureProducts(env.JOBS_DB);
  const m = await env.JOBS_DB.prepare(`SELECT count(*) n, COALESCE(sum(version), 0) v, COALESCE(max(updated_at), 0) t FROM products`).first();
  const etag = `"p1-${m.n}-${m.v}-${m.t}-${isAdmin(email) ? 1 : 0}"`;
  if ((request.headers.get('if-none-match') || '').replace(/^W\//, '') === etag) return json(null, 304, { etag });
  const r = await env.JOBS_DB.prepare(`SELECT data, version, updated_at FROM products`).all();
  return json({ items: (r.results || []).map(toPublic).filter(Boolean), categories: CATEGORIES, canImport: isAdmin(email) }, 200, { etag });
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  if (!env.JOBS_DB) return json({ error: 'db_not_bound' }, 500);
  // 다른 사이트가 폼으로 흉내 낸 요청은 이 형식을 보낼 수 없다
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too_big', message: '파일이 너무 커요' }, 413);
  let p; try { p = JSON.parse(raw); } catch (_) { p = null; }
  if (!p || typeof p !== 'object') return json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400);
  await ensureProducts(env.JOBS_DB);

  if (p.op === 'save') {
    const r = await updateProduct(env.JOBS_DB, String(p.id || ''), email, (cur) => applyPatch(cur, p.patch || {}));
    return r.item ? json({ ok: true, item: r.item }) : json({ error: r.error, message: r.message }, r.status);
  }
  if (p.op === 'import') {
    if (!isAdmin(email)) return json({ error: 'admin_only', message: '관리자만 품목을 들여올 수 있어요' }, 403);
    return importRows(env.JOBS_DB, p, email);
  }
  return json({ error: 'bad_request', message: '알 수 없는 요청이에요' }, 400);
}

async function importRows(db, p, email) {
  const input = Array.isArray(p.rows) ? p.rows : [];
  if (!input.length) return json({ error: 'empty', message: '읽은 품목이 없어요' }, 400);
  if (input.length > MAX_ROWS) return json({ error: 'too_many', message: `한 번에 ${MAX_ROWS}개까지 들여올 수 있어요` }, 413);
  const rows = new Map(); let skipped = 0;
  for (const x of input) { const r = cleanRow(x); if (!r || rows.has(r.code)) skipped++; else rows.set(r.code, r); }

  const have = new Map();
  for (const x of (await db.prepare(`SELECT id, data, version FROM products`).all()).results || []) have.set(x.id, x);
  const write = []; let added = 0, changed = 0, same = 0;
  for (const r of rows.values()) {
    const cur = have.get(idOfCode(r.code)), n = mergeImport(cur ? JSON.parse(cur.data) : null, r);
    if (!n) { same++; continue; }
    if (cur) changed++; else added++;
    write.push({ id: n.id, data: JSON.stringify(n), v: cur ? cur.version : 0 });
  }
  const missing = [...have.keys()].filter((id) => id.startsWith('ec-') && !rows.has(id.slice(3))).length;
  const out = { ok: true, dryRun: !!p.dryRun, added, changed, same, skipped, missing };
  if (p.dryRun || !write.length) return json(out);

  // 읽은 뒤 다른 사람이 고친 줄(version 이 다름)은 건너뛰고 개수로 알린다 → 다시 들여오면 붙는다
  const now = Date.now(), stmts = [];
  for (let i = 0; i < write.length; i += CHUNK) {
    stmts.push(db.prepare(
      `INSERT INTO products (id, data, version, updated_at, updated_by)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.data'), json_extract(value, '$.v') + 1, ?2, ?3 FROM json_each(?1) WHERE true
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by
         WHERE products.version = excluded.version - 1
       RETURNING id`).bind(JSON.stringify(write.slice(i, i + CHUNK)), now, email));
  }
  const saved = (await db.batch(stmts)).reduce((n, r) => n + (r.results || []).length, 0);
  return json({ ...out, conflicts: write.length - saved });
}
