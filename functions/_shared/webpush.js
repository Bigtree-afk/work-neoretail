/**
 * 🔔 웹 푸시 — 앱을 닫아도 오는 알림 (2026-12-23)
 *
 * 외부 라이브러리 없이 표준만 쓴다: 내용 암호화 RFC 8291(aes128gcm), 보내는 쪽 확인 RFC 8292(VAPID).
 * 내용은 받는 휴대폰만 풀 수 있게 암호화된다 (구글·애플 서버는 내용을 못 본다).
 * 테스트: scripts/talk/test.mjs 가 RFC 8291 부록 A 의 예시 값과 한 글자까지 같은지 본다.
 */
import { b64urlEncode as b64, b64urlDecode as unb64 } from './auth.js';

const enc = new TextEncoder();
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', namedCurve: 'P-256' };
const jwk = (pub, d) => ({ kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33, 65)), ...(d ? { d } : {}), ext: true });

/** 알림을 받을 수 있는 곳만 허락한다 (아무 주소로나 요청을 보내지 못하게) */
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.services\.mozilla\.com$/];
export function okEndpoint(u) {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.port && !x.username && HOSTS.some((h) => h.test(x.hostname)); } catch (_) { return false; }
}
/** 브라우저가 준 구독 정보가 올바른 모양인지 */
export function okKeys(p256dh, auth) {
  try { const p = unb64(p256dh); return p.length === 65 && p[0] === 4 && unb64(auth).length === 16; } catch (_) { return false; }
}

export async function newVapid() {
  const k = await crypto.subtle.generateKey(SIG, true, ['sign', 'verify']);
  const j = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { pub: b64(cat(new Uint8Array([4]), unb64(j.x), unb64(j.y))), priv: j.d };
}

async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

/** @param fixed 테스트에서만: { salt, pub, priv } 고정 값 */
export async function encrypt(text, p256dh, auth, fixed) {
  const ua = unb64(p256dh), salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  let asPub, asKey;
  if (fixed) { asPub = fixed.pub; asKey = await crypto.subtle.importKey('jwk', jwk(asPub, fixed.priv), EC, false, ['deriveBits']); } else {
    const p = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
    asKey = p.privateKey; asPub = new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', ua, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKey, 256));
  const ikm = await hkdf(unb64(auth), shared, cat(enc.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, body);
}

export async function vapidHeader(endpoint, vapid, now = Date.now()) {
  const part = (o) => b64(JSON.stringify(o));
  const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://work.neoretail.net' });
  const key = await crypto.subtle.importKey('jwk', jwk(unb64(vapid.pub), vapid.priv), SIG, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
  return `vapid t=${head}.${b64(sig)}, k=${vapid.pub}`;
}

/** @return 'ok' | 'gone'(기기가 알림을 껐거나 앱을 지움) | 'fail' */
export async function sendPush(sub, payload, vapid, fetcher = fetch) {
  if (!okEndpoint(sub.endpoint)) return 'gone';
  try {
    const res = await fetcher(sub.endpoint, {
      method: 'POST',
      headers: { authorization: await vapidHeader(sub.endpoint, vapid), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
      body: await encrypt(JSON.stringify(payload), sub.p256dh, sub.auth),
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) console.warn('[push]', new URL(sub.endpoint).hostname, res.status);
    return res.ok ? 'ok' : 'fail';
  } catch (e) { console.warn('[push]', e && e.message); return 'fail'; }
}
