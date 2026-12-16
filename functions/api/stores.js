/**
 * GET /api/stores
 * KV에 저장된 점포 목록 + 마지막 동기화 메타정보 반환.
 * ⚡ ETag/304 — 변경 없으면 본문(최대 ~1MB) 재전송 회피 (If-None-Match).
 */
// ⚡ CPU 절감 (무료 플랜 요청당 10ms) — 같은 isolate 안에서 KV 원문 문자열이 직전과 같으면
//   직전에 만든 응답 본문·ETag 를 그대로 재사용한다. 바뀌지 않은 폴링(대부분)은
//   JSON.parse / JSON.stringify / 해시 루프(합쳐서 수 MB)를 전부 건너뛴다.
//   원문이 하나라도 다르면 예전과 똑같은 방식으로 다시 만든다 → 응답·ETag 는 이전과 동일.
let _memo = null; // { s, m, d, bodyStr, etag }

export async function onRequestGet({ request, env }) {
  if (!env.STORES_KV) {
    return json({ stores: [], meta: { error: 'KV not bound' } }, 200);
  }
  const [sRaw, mRaw, dRaw] = await Promise.all([
    env.STORES_KV.get('stores'),
    env.STORES_KV.get('meta'),
    // 🪦 deleted_stores 레지스트리 — 클라이언트가 localStorage 정리에 사용
    env.STORES_KV.get('deleted_stores'),
  ]);
  let memo = _memo;
  if (!memo || memo.s !== sRaw || memo.m !== mRaw || memo.d !== dRaw) {
    const stores = _parse(sRaw) || [];
    const meta = _parse(mRaw) || {};
    const deleted = _parse(dRaw) || [];
    const bodyStr = JSON.stringify({ stores, meta, deleted });
    memo = _memo = { s: sRaw, m: mRaw, d: dRaw, bodyStr, etag: '"' + _etagHash(bodyStr) + '"' };
  }
  if (request && request.headers.get('If-None-Match') === memo.etag) return notModified(memo.etag);
  return jsonRaw(memo.bodyStr, 200, memo.etag);
}

// KV.get(key, 'json') 와 같은 결과 (없으면 null, 깨진 JSON 이면 throw)
function _parse(raw) {
  return raw == null ? null : JSON.parse(raw);
}

// djb2-xor + 길이 — 변경감지용 ETag(충돌 무해, 다르면 재전송될 뿐)
function _etagHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
}
function jsonRaw(bodyStr, status, etag) {
  return new Response(bodyStr, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'ETag',
      'etag': etag,
    },
  });
}
function notModified(etag) {
  return new Response(null, {
    status: 304,
    headers: {
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'ETag',
      'etag': etag,
    },
  });
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}
