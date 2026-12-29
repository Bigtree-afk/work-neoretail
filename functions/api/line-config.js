/**
 * LINE Messaging API 연동 설정 — 관리자 전용 (관리자 구글 로그인, 2026-12-30)
 *
 *   GET  /api/line-config
 *        → { channelAccessToken, channelSecret, parseSecret, claudeApiKey, roomMap }
 *
 *   POST /api/line-config
 *        Body: { channelAccessToken?, channelSecret?, parseSecret?, claudeApiKey?, roomMap? }
 *
 * 저장 키: line_config
 *   {
 *     channelAccessToken : LINE Bot Channel Access Token (long-lived)
 *     channelSecret      : LINE Channel Secret — 웹훅 서명 검증용
 *     parseSecret        : /api/line-parse-cron 호출 보호용 (Bearer 토큰)
 *     claudeApiKey       : 서버측 파싱에서 사용할 Claude API key (선택)
 *     roomMap            : { "<lineGroupId>": { name, type } }
 *   }
 *
 * PIN(KV admin_pin)은 이제 직원이 분류별 기본 채팅방(categoryRooms)을 바꿀 때만 본다.
 * 열쇠·중계 주소·방 목록은 관리자 계정으로 로그인해야 보고 고칠 수 있다.
 */

import { isAdminRequest } from '../_shared/auth.js';
const KV_KEY = 'line_config';

// 직원이 화면에서 바꾸는 것은 분류별 기본 채팅방뿐 (PIN 을 정해 두었으면 PIN 도 맞아야 함)
const STAFF_KEYS = ['categoryRooms'];
async function staffMayEdit(env, request, body) {
  const keys = Object.keys(body);
  if (!keys.length || !keys.every((k) => STAFF_KEYS.includes(k))) return false;
  const storedPin = await env.STORES_KV.get('admin_pin');
  return !storedPin || new URL(request.url).searchParams.get('admin') === storedPin;
}

export async function onRequestGet({ env, data }) {
  if (!env.STORES_KV) return json({ error:'KV not bound' }, 500);
  if (!isAdminRequest(data)) return json({ error:'unauthorized' }, 401);
  const cfg = (await env.STORES_KV.get(KV_KEY, 'json')) || {};
  // 민감값은 마스킹해서 반환 (전체값은 클라에 다시 안 줌)
  const mask = (s) => !s ? '' : (s.length > 12 ? s.slice(0,4)+'…'+s.slice(-4) : '***');
  return json({
    channelAccessToken: mask(cfg.channelAccessToken),
    channelSecret:      mask(cfg.channelSecret),
    parseSecret:        mask(cfg.parseSecret),
    claudeApiKey:       mask(cfg.claudeApiKey),
    roomMap:            cfg.roomMap || {},
    categoryRooms:      cfg.categoryRooms || {},
    alertRecipientId:   cfg.alertRecipientId || '',
    alertRecipientName: cfg.alertRecipientName || '',
    anthropicBase:      cfg.anthropicBase || '',   // 비밀 아님(게이트웨이 URL) — 평문 반환
    claudeRelayUrl:     cfg.claudeRelayUrl || '',  // 비밀 아님(릴레이 URL) — 평문 반환
    hasRelaySecret:     !!cfg.claudeRelaySecret,
    hasToken:           !!cfg.channelAccessToken,
    hasSecret:          !!cfg.channelSecret,
    hasParseSecret:     !!cfg.parseSecret,
    hasClaudeKey:       !!cfg.claudeApiKey,
    hasAlertRecipient:  !!cfg.alertRecipientId,
  }, 200);
}

export async function onRequestPost({ env, request, data }) {
  if (!env.STORES_KV) return text('KV not bound', 500);
  let body;
  try { body = await request.json(); } catch(e){ return text('invalid json', 400); }
  if (!body || typeof body !== 'object') return text('invalid json', 400);
  if (!isAdminRequest(data) && !await staffMayEdit(env, request, body)) return json({ error:'unauthorized' }, 401);
  const cur = (await env.STORES_KV.get(KV_KEY, 'json')) || {};
  const keys = ['channelAccessToken', 'channelSecret', 'parseSecret', 'claudeApiKey', 'roomMap', 'categoryRooms', 'alertRecipientId', 'alertRecipientName', 'claudeRelayUrl', 'claudeRelaySecret'];
  for (const k of keys) {
    if (body[k] !== undefined && body[k] !== null && body[k] !== '') cur[k] = body[k];
  }
  // anthropicBase(게이트웨이 URL) — 빈 문자열이면 삭제(직접호출 복귀) 허용
  if (body.anthropicBase !== undefined && body.anthropicBase !== null) {
    const v = String(body.anthropicBase).trim();
    if (v) cur.anthropicBase = v; else delete cur.anthropicBase;
  }
  await env.STORES_KV.put(KV_KEY, JSON.stringify(cur));
  return json({ ok:true }, 200);
}

/* admin PIN 설정/변경 — 별도 엔드포인트가 더 깔끔하지만 같은 파일에 묶음 */
export async function onRequestPut({ env, request, data }) {
  if (!env.STORES_KV) return text('KV not bound', 500);
  if (!isAdminRequest(data)) return json({ error:'unauthorized' }, 401);
  let body;
  try { body = await request.json(); } catch(e){ return text('invalid json', 400); }
  if (body.newAdminPin) {
    await env.STORES_KV.put('admin_pin', String(body.newAdminPin));
    return json({ ok:true, msg:'PIN updated' }, 200);
  }
  return json({ ok:false, msg:'no change' }, 200);
}

function json(o,s=200){return new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'*'}});}
function text(m,s){return new Response(m,{status:s,headers:{'content-type':'text/plain; charset=utf-8'}});}
