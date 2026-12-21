/**
 * 이카운트에서 가져온 데이터 보관소 (2026-12-21) — 이카운트에는 아무것도 쓰지 않는다 (읽기 전용 연동).
 *
 * 사무실 PC 의 sync/ecount_pull.py 가 이카운트 Open API(품목·창고별 재고·발주서)와
 * 이카운트에서 내려받은 엑셀(판매현황·거래처)을 정리해 JSON 으로 올린다.
 * 화면은 /ecount.html (로그인 필요).
 *
 *   GET  /api/ecount-data                 → 메타 { kinds: { items:{at,count,bytes,source}, ... } }
 *   GET  /api/ecount-data?kind=items      → 그 종류의 JSON 원문 그대로 (서버에서 파싱 안 함)
 *   POST /api/ecount-data?kind=items&count=123[&source=ecount-oapi][&dryRun=1]
 *        Authorization: Bearer <SYNC_SECRET>   ← 로그인 세션으로는 쓰기 불가 (PC 스크립트 전용)
 *        Body: JSON 객체 { kind, syncedAt, source, count, rows:[...] , ... }
 *        → { ok, dryRun, kind, bytes, count }
 *
 * 종류(kind) → KV 키 (STORES_KV)
 *   items     ecount_items      품목 (GetBasicProductsList)
 *   stock     ecount_stock      창고별 재고 (GetListInventoryBalanceStatusByLocation)
 *   po        ecount_po         발주서 (GetPurchasesOrderList, 최근 30일)
 *   sales     ecount_sales      판매현황 엑셀 (매장별 납품 내역)
 *   customers ecount_customers  거래처 엑셀
 *
 * ⚡ CPU (무료 플랜 요청당 10ms): 본문을 JSON.parse 하지 않고 바이트 그대로 KV 에 저장하고,
 *   읽을 때도 스트림 그대로 돌려준다. 내용 검증·정리는 PC 스크립트가 한다.
 *   서버는 첫 글자가 '{' 인지, 크기가 한도 안인지만 확인한다.
 *   기존 키(stores, jobs 등)는 읽지도 쓰지도 않는다.
 */

export const KINDS = {
  items: 'ecount_items',
  stock: 'ecount_stock',
  po: 'ecount_po',
  sales: 'ecount_sales',
  customers: 'ecount_customers',
};
export const META_KEY = 'ecount_meta';
export const MAX_BYTES = 20 * 1024 * 1024; // KV 값 한도 25MB 보다 여유 있게

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function bearer(request) {
  const h = request.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

/** 앞쪽 공백(및 UTF-8 BOM)을 건너뛰고 첫 글자가 '{' 인지 */
export function looksLikeJsonObject(bytes) {
  const n = Math.min(bytes.length, 64);
  let i = 0;
  if (n >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  for (; i < n; i++) {
    const c = bytes[i];
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) continue;
    return c === 0x7b; // '{'
  }
  return false;
}

async function readMeta(env) {
  const m = await env.STORES_KV.get(META_KEY, 'json').catch(() => null);
  return m && typeof m === 'object' && m.kinds ? m : { kinds: {} };
}

export async function onRequestGet({ request, env }) {
  if (!env.STORES_KV) return json({ error: 'KV not bound' }, 500);
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind');
  if (!kind) return json(await readMeta(env));
  const key = KINDS[kind];
  if (!key) return json({ error: 'unknown_kind', kinds: Object.keys(KINDS) }, 400);
  const stream = await env.STORES_KV.get(key, 'stream');
  if (!stream) return json({ kind, rows: [], empty: true });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.STORES_KV) return json({ error: 'KV not bound' }, 500);
  // 쓰기는 PC 동기화 스크립트(SYNC_SECRET)만. 로그인한 직원 세션으로는 못 쓴다.
  const b = bearer(request);
  if (!env.SYNC_SECRET || !b || b !== String(env.SYNC_SECRET)) {
    return json({ error: 'sync_secret_required' }, 403);
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || '';
  const key = KINDS[kind];
  if (!key) return json({ error: 'unknown_kind', kinds: Object.keys(KINDS) }, 400);
  const dryRun = ['1', 'true', 'yes'].includes(String(url.searchParams.get('dryRun') || '').toLowerCase());
  const count = Math.max(0, parseInt(url.searchParams.get('count') || '0', 10) || 0);
  const source = String(url.searchParams.get('source') || '').slice(0, 40);

  const declared = parseInt(request.headers.get('content-length') || '0', 10) || 0;
  if (declared > MAX_BYTES) return json({ error: 'too_large', maxBytes: MAX_BYTES }, 413);
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length === 0) return json({ error: 'empty_body' }, 400);
  if (buf.length > MAX_BYTES) return json({ error: 'too_large', maxBytes: MAX_BYTES }, 413);
  if (!looksLikeJsonObject(buf)) return json({ error: 'body_must_be_json_object' }, 400);

  const at = new Date().toISOString();
  if (!dryRun) {
    await env.STORES_KV.put(key, buf);
    const meta = await readMeta(env);
    meta.kinds[kind] = { at, count, bytes: buf.length, source };
    meta.updatedAt = at;
    await env.STORES_KV.put(META_KEY, JSON.stringify(meta));
  }
  return json({ ok: true, dryRun, kind, bytes: buf.length, count, at });
}
