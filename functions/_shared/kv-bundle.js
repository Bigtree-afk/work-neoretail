/**
 * ⚡ KV 묶음 GET — 원문 지문(SHA-1) ETag + 응답 재사용 (2026-12-17)
 *
 * 문제: 무료 플랜은 요청당 CPU 10ms. 예전엔 304(변경 없음)를 판단하려고도
 *   KV 원문(jobs ~1.4MB, stores ~1MB)을 JSON.parse → JSON.stringify → 문자 단위 해시까지
 *   다 해야 했다. isolate 안 메모(PR #2)는 같은 isolate 에 다시 올 때만 통했고,
 *   새 isolate·데이터 변경 직후엔 여전히 10ms 를 넘겨 503(exceededResources)이 났다.
 *
 * 이제:
 *   1) KV 원문을 바이트(arrayBuffer)로 읽는다 — 문자열 변환 없음.
 *   2) 원문 바이트의 SHA-1(내장, 빠름)로 ETag 를 만든다. 응답 본문은 원문만으로 정해지므로
 *      원문이 같으면 본문도 같다 → If-None-Match 가 같으면 가공 없이 바로 304.
 *   3) 본문이 필요하면: isolate 메모 → Cache API(지문이 키) → 둘 다 없을 때만 build() 로
 *      예전과 똑같이 만든다. 만든 본문은 Cache API 에 넣어 같은 데이터센터의 다른 isolate 가 재사용.
 *
 * build(texts) 는 각 엔드포인트의 기존 가공 로직 그대로 (응답 JSON 내용은 이전과 동일).
 * ETag 값 형식만 바뀐다 → 배포 직후 각 화면이 한 번 전체를 다시 받는다.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const CACHE_HOST = 'https://kv-bundle.work-neoretail.internal';

const _memo = new Map(); // name → { etag, bytes }

function toHex(buf) {
  const a = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += a[i].toString(16).padStart(2, '0');
  return s;
}

/** 원문들(ArrayBuffer|null)의 지문. 키 순서·없음(null)·길이까지 구분한다.
 *  큰 원문을 한 버퍼로 복사하지 않도록 각 원문을 따로 SHA-1 한 뒤 그 목록을 다시 SHA-1. */
export async function fingerprint(name, bufs) {
  const parts = await Promise.all(bufs.map((b) => (b == null ? null : crypto.subtle.digest('SHA-1', b))));
  let line = name;
  for (let i = 0; i < bufs.length; i++) {
    line += '|' + (parts[i] == null ? '-' : bufs[i].byteLength + ':' + toHex(parts[i]));
  }
  const d = await crypto.subtle.digest('SHA-1', enc.encode(line));
  return '"k2-' + toHex(d).slice(0, 32) + '"';
}

function headers(etag, extra) {
  return {
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'ETag',
    'etag': etag,
    ...(extra || {}),
  };
}
const JSON_CT = { 'content-type': 'application/json; charset=utf-8' };

function getCache() {
  try { return (typeof caches !== 'undefined' && caches.default) ? caches.default : null; } catch (_) { return null; }
}

/**
 * @param {object} ctx      Pages context ({ request, env, waitUntil })
 * @param {string} name     'jobs' | 'stores' | 'eapproval'
 * @param {string[]} keys   STORES_KV 키 목록
 * @param {(texts:(string|null)[]) => string} build  원문 문자열(없으면 null) → 응답 본문 문자열
 * @param {(bufs:(ArrayBuffer|null)[]) => (Uint8Array|null)} [buildBytes]
 *        선택: 원문 바이트로 바로 본문 바이트를 만든다 (큰 값을 글자로 풀지 않아 CPU 절감).
 *        null 을 돌려주면 build(texts) 로 만든다.
 */
export async function kvBundleGet(ctx, name, keys, build, buildBytes) {
  const { request, env } = ctx;
  const bufs = await Promise.all(keys.map((k) => env.STORES_KV.get(k, 'arrayBuffer')));
  const etag = await fingerprint(name, bufs);

  if (request && request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: headers(etag) });
  }

  const m = _memo.get(name);
  if (m && m.etag === etag) {
    return new Response(m.bytes, { status: 200, headers: headers(etag, JSON_CT) });
  }

  const cache = getCache();
  const cacheKey = new Request(`${CACHE_HOST}/${name}/${etag.slice(1, -1)}`);
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        _memo.set(name, { etag, bytes });
        return new Response(bytes, { status: 200, headers: headers(etag, JSON_CT) });
      }
    } catch (_) {}
  }

  let bytes = null;
  if (typeof buildBytes === 'function') {
    try { bytes = buildBytes(bufs); } catch (_) { bytes = null; }
  }
  if (!bytes) {
    const texts = bufs.map((b) => (b == null ? null : dec.decode(b)));
    bytes = enc.encode(build(texts));
  }
  _memo.set(name, { etag, bytes });
  if (cache) {
    const put = cache.put(cacheKey, new Response(bytes, {
      headers: { ...JSON_CT, 'cache-control': 'public, max-age=86400' },
    })).catch(() => {});
    try { if (typeof ctx.waitUntil === 'function') ctx.waitUntil(put); } catch (_) {}
  }
  return new Response(bytes, { status: 200, headers: headers(etag, JSON_CT) });
}

/** 테스트용 — isolate 메모 비우기 */
export function _resetKvBundleMemo() { _memo.clear(); }
