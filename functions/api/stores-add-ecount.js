/**
 * 이카운트 거래처 → work 매장 "없는 매장만 추가" (2026-12-17)
 *
 *   POST /api/stores-add-ecount
 *     Authorization: Bearer <SYNC_SECRET>   (또는 로그인 세션 — _middleware.js 가 확인)
 *     Body: { stores: [ { code, name, ceo?, tel?, biz?, addr?, signageName? }, ... ], dryRun?: true }
 *     →    { ok, dryRun, added, addedList:[{id,code,name}], skipped:{...}, idCollisions:[...] }
 *
 * 원칙: 기존 매장은 절대 건드리지 않는다. 새 매장만 배열 끝에 붙인다.
 *   (POST /api/sync 는 이카운트 값으로 기존 매장의 상호·주소·메모·상태까지 덮어써서 쓰지 않는다.)
 *
 * "이미 있음" 판단 — 하나라도 맞으면 추가하지 않음:
 *   1) 거래처코드(code)가 같은 매장이 있다.
 *   2) 거래처코드가 없는 매장(손으로 등록한 매장)과 사업자번호(숫자 10자리)가 같다.
 *   3) 거래처코드가 없는 매장과 상호(공백 제거·소문자)가 같다.
 *   사업자번호만 같고 기존 매장들이 모두 다른 거래처코드를 가진 경우는 직영점·지점(같은 사업자번호를
 *   쓰는 다른 매장)으로 보고 추가한다. 엑셀 일괄 업로드도 거래처코드로만 중복을 판단한다.
 *
 * 추가하지 않는 것:
 *   - deleted_stores(삭제 기록)에 있는 id — 일부러 지운 매장을 되살리지 않음
 *   - 거래처코드도 사업자번호도 없는 거래처, 상호가 없는 거래처 — 매번 다른 id 가 되어 중복이 쌓이므로
 *   - 같은 요청 안에 같은 거래처코드가 두 번 온 경우 두 번째부터
 *
 * id 는 엑셀 업로드와 같이 'EC-' + 거래처코드. 그 id 를 이미 다른 매장(거래처코드 없이 손으로 등록된 매장의
 * 타임스탬프 id 등)이 쓰고 있으면 'EC-' + 코드 + '-A' 처럼 비어 있는 id 를 쓰고 idCollisions 로 알려준다.
 *
 * ⚡ CPU (무료 플랜 요청당 10ms): stores 원문(~1.4MB)을 한 번만 JSON.parse 하고,
 *   저장할 때는 원문 끝 ']' 앞에 새 매장만 문자열로 붙인다 (전체 JSON.stringify 생략).
 *   추가할 매장이 없으면 아무것도 쓰지 않는다. 동기화 스크립트는 PC 에서 거래처코드로 먼저 걸러
 *   새 거래처만 보내므로, 평소엔 이 엔드포인트가 호출되지도 않는다.
 */

import { notifyNewStores } from '../_shared/ops-notify.js';

const STORES_KEY = 'stores';
const LOG_KEY = 'ecount_add_log';
const MAX_INCOMING = 10000;
const MAX_LIST = 300;

export const _norm = {
  code: (v) => String(v == null ? '' : v).trim(),
  biz: (v) => String(v || '').replace(/\D/g, ''),
  name: (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ''),
};

function formatBiz(raw) {
  const d = _norm.biz(raw);
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5, 10)}`;
  return String(raw || '').trim();
}

function kstYmd(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function str(v) {
  return v == null ? '' : String(v).trim();
}

/** stores 원문 → 배열 (bare array 또는 { stores, meta }) */
function parseStores(text) {
  if (text == null || text === '') return { arr: [], wrapped: null };
  const cur = JSON.parse(text);
  if (Array.isArray(cur)) return { arr: cur, wrapped: null };
  if (cur && Array.isArray(cur.stores)) return { arr: cur.stores, wrapped: cur };
  return { arr: [], wrapped: null };
}

/**
 * 순수 계산 — 기존 매장 배열 + 삭제 기록 + 들어온 거래처 → 추가할 매장 목록.
 * 기존 매장 객체는 읽기만 한다.
 */
export function planAdds(existing, tombstones, incoming, nowMs) {
  const codes = new Set();
  const ids = new Set();
  const noCodeBiz = new Set();
  const noCodeName = new Set();
  for (const s of existing) {
    if (!s) continue;
    if (s.id != null) ids.add(String(s.id));
    const c = _norm.code(s.code);
    if (c) { codes.add(c); continue; }
    const b = _norm.biz(s.biz || s.bizno);
    if (b.length === 10) noCodeBiz.add(b);
    const n = _norm.name(s.name || s.storeName);
    if (n) noCodeName.add(n);
  }
  const dead = new Set((tombstones || []).map((t) => String((t && t.id) || '')).filter(Boolean));

  const skipped = { existsByCode: 0, existsByBiz: 0, existsByName: 0, deleted: 0, invalid: 0, dupInRequest: 0 };
  const seen = new Set();
  const adds = [];
  const idCollisions = [];
  const today = kstYmd(nowMs);

  for (const raw of incoming) {
    if (!raw || typeof raw !== 'object') { skipped.invalid++; continue; }
    const bizDigits = _norm.biz(raw.biz || raw.bizno);
    // 거래처코드가 없으면 사업자번호를 코드로 (예전 스크립트와 같음). 둘 다 없으면 건너뜀.
    const code = _norm.code(raw.code) || (bizDigits.length === 10 ? bizDigits : '');
    const name = str(raw.name);
    if (!code || !name || name === '-') { skipped.invalid++; continue; }
    if (seen.has(code)) { skipped.dupInRequest++; continue; }
    seen.add(code);

    if (codes.has(code)) { skipped.existsByCode++; continue; }
    if (bizDigits.length === 10 && noCodeBiz.has(bizDigits)) { skipped.existsByBiz++; continue; }
    if (noCodeName.has(_norm.name(name))) { skipped.existsByName++; continue; }

    const baseId = 'EC-' + code;
    if (dead.has(baseId)) { skipped.deleted++; continue; }

    let id = baseId;
    if (ids.has(id)) {
      let i = 0;
      do { id = baseId + '-' + String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : ''); i++; }
      while (ids.has(id) || dead.has(id));
      idCollisions.push({ code, name, id, takenId: baseId });
    }
    ids.add(id);

    const store = {
      id,
      code,
      name,
      ceo: str(raw.ceo),
      tel: str(raw.tel),
      biz: formatBiz(raw.biz || raw.bizno),
      addr: str(raw.addr),
      van: '',
      tid: '',
      pos: '0',
      memo: '이카운트 자동 추가',
      status: '거래중',
      createdAt: nowMs,
      storeRegDate: today,
    };
    const signage = str(raw.signageName);
    if (signage) store.signageName = signage;
    adds.push(store);
  }
  return { adds, skipped, idCollisions };
}

/** 원문 문자열 끝에 새 매장만 붙인 문자열 (bare array 일 때). 실패하면 null. */
export function appendToArrayText(text, adds) {
  if (!adds.length) return text;
  let end = text.length - 1;
  while (end >= 0 && /\s/.test(text[end])) end--;
  if (end < 0 || text[end] !== ']') return null;
  let k = end - 1;
  while (k >= 0 && /\s/.test(text[k])) k--;
  const empty = k >= 0 && text[k] === '[';
  const piece = JSON.stringify(adds).slice(1, -1);
  return text.slice(0, end) + (empty ? '' : ',') + piece + ']';
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STORES_KV) return json({ ok: false, error: 'KV not bound' }, 500);
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'invalid json' }, 400); }
  const incoming = Array.isArray(body && body.stores) ? body.stores : null;
  if (!incoming) return json({ ok: false, error: 'stores 배열이 필요합니다' }, 400);
  if (incoming.length > MAX_INCOMING) return json({ ok: false, error: 'too many stores' }, 413);
  const dryRun = !!body.dryRun;

  if (!incoming.length) return json(result(dryRun, [], emptySkipped(), []));

  const now = Date.now();
  const [text, tombs] = await Promise.all([
    env.STORES_KV.get(STORES_KEY, 'text'),
    env.STORES_KV.get('deleted_stores', 'json').catch(() => null),
  ]);
  const tombstones = Array.isArray(tombs) ? tombs : [];
  let parsed;
  try { parsed = parseStores(text); } catch (e) { return json({ ok: false, error: 'stores 데이터를 읽지 못했습니다' }, 500); }
  let plan = planAdds(parsed.arr, tombstones, incoming, now);

  if (dryRun || plan.adds.length === 0) {
    return json(result(dryRun, plan.adds, plan.skipped, plan.idCollisions));
  }

  // 쓰기 직전 다시 읽기 — 그 사이 다른 저장이 끼었으면 최신 원문 기준으로 다시 계산 (덮어쓰기 방지)
  let baseText = text;
  const fresh = await env.STORES_KV.get(STORES_KEY, 'text');
  if (fresh !== text) {
    baseText = fresh;
    try { parsed = parseStores(fresh); } catch (e) { return json({ ok: false, error: 'stores 데이터를 읽지 못했습니다' }, 500); }
    plan = planAdds(parsed.arr, tombstones, incoming, now);
    if (plan.adds.length === 0) return json(result(false, [], plan.skipped, plan.idCollisions));
  }

  let out = null;
  if (!parsed.wrapped && baseText != null && baseText !== '') out = appendToArrayText(baseText, plan.adds);
  if (out == null) {
    // { stores, meta } 형태이거나 원문이 비어 있으면 일반 방식으로 저장
    if (parsed.wrapped) {
      parsed.wrapped.stores = parsed.arr.concat(plan.adds);
      out = JSON.stringify(parsed.wrapped);
    } else {
      out = JSON.stringify(parsed.arr.concat(plan.adds));
    }
  }
  await env.STORES_KV.put(STORES_KEY, out);
  await notifyNewStores(context, plan.adds, '이카운트');   // 관제에 없는 사업자번호면 관제가 등록한다

  try {
    await env.STORES_KV.put(LOG_KEY, JSON.stringify({
      at: new Date(now).toISOString(),
      added: plan.adds.length,
      addedList: plan.adds.slice(0, 50).map((s) => ({ id: s.id, code: s.code, name: s.name })),
      skipped: plan.skipped,
      idCollisions: plan.idCollisions.slice(0, 50),
    }));
  } catch (_) { /* 기록 실패는 무시 — 추가는 이미 끝남 */ }

  return json(result(false, plan.adds, plan.skipped, plan.idCollisions));
}

function emptySkipped() {
  return { existsByCode: 0, existsByBiz: 0, existsByName: 0, deleted: 0, invalid: 0, dupInRequest: 0 };
}

function result(dryRun, adds, skipped, idCollisions) {
  return {
    ok: true,
    dryRun,
    added: adds.length,
    addedList: adds.slice(0, MAX_LIST).map((s) => ({ id: s.id, code: s.code, name: s.name, biz: s.biz })),
    skipped,
    idCollisions,
  };
}

function json(o, s = 200) {
  return new Response(JSON.stringify(o), {
    status: s,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
