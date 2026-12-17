/**
 * GET /api/stores
 * KV에 저장된 점포 목록 + 마지막 동기화 메타정보 반환.
 * ⚡ ETag/304 — 변경 없으면 본문(최대 ~1MB) 재전송 회피 (If-None-Match).
 */
// ⚡ CPU 절감 (무료 플랜 요청당 10ms) — KV 원문 바이트 지문으로 ETag 를 만들어 변경 없으면 가공 없이 304.
//   본문이 필요할 때만 예전과 똑같이 만든다 (응답 JSON 내용 동일). 자세한 설명: _shared/kv-bundle.js
import { kvBundleGet } from '../_shared/kv-bundle.js';

export async function onRequestGet(context) {
  const { env } = context;
  if (!env.STORES_KV) {
    return json({ stores: [], meta: { error: 'KV not bound' } }, 200);
  }
  // 🪦 deleted_stores 레지스트리 — 클라이언트가 localStorage 정리에 사용
  return kvBundleGet(context, 'stores', ['stores', 'meta', 'deleted_stores'], ([sRaw, mRaw, dRaw]) => {
    const stores = _parse(sRaw) || [];
    const meta = _parse(mRaw) || {};
    const deleted = _parse(dRaw) || [];
    return JSON.stringify({ stores, meta, deleted });
  });
}

// KV.get(key, 'json') 와 같은 결과 (없으면 null, 깨진 JSON 이면 throw)
function _parse(raw) {
  return raw == null ? null : JSON.parse(raw);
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
