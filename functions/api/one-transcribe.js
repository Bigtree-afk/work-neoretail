/**
 * ONE 노트 녹음 — Whisper 전사 (Cloudflare Workers AI)
 *
 *   POST /api/one-transcribe
 *     Body: { audio: <base64>, mime?, language? }   // audio = 16kHz mono WAV(권장) 청크의 base64
 *     → { ok:true, text:"...", model:"..." }
 *
 * 설계: 클라이언트가 긴 녹음을 짧은 WAV 청크로 잘라 순차 호출 → 텍스트 이어붙임.
 *   (Whisper 한 요청당 오디오 길이/크기 한계 회피). env.AI 바인딩 필요(wrangler [ai]).
 *
 * 🔐 관리자만 (requireAdmin).
 */
import { requireAdmin } from '../_shared/auth.js';
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'POST, OPTIONS',
    },
  });
}

// base64 → Uint8Array
function b64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function onRequestOptions() { return json({}, 204); }

export async function onRequestPost({ request, env, data: who }) {
  const no = requireAdmin({ data: who }); if (no) return no;
  if (!env.AI) return json({ ok: false, error: 'ai_not_bound', detail: 'wrangler [ai] binding=AI 필요' }, 500);

  let body;
  try { body = await request.json(); }
  catch (_) { return json({ ok: false, error: 'bad_json' }, 400); }

  const b64 = body && body.audio;
  if (!b64) return json({ ok: false, error: 'no_audio' }, 400);

  let bytes;
  try { bytes = b64ToBytes(b64); }
  catch (_) { return json({ ok: false, error: 'bad_base64' }, 400); }
  if (!bytes.length) return json({ ok: false, error: 'empty_audio' }, 400);

  const language = (body.language || 'ko').slice(0, 8);
  // 🎯 인식률 향상 파라미터
  //   initial_prompt — 도메인 용어·직전 청크 문맥 힌트(고유명사·전문용어 편향). Whisper 는 마지막 ~224토큰만
  //     사용하므로 과도하게 길 필요 없음(클라이언트가 이미 길이 제한). 방어적으로 상한만 둠.
  //   vad_filter    — 무음 구간 제거(헛인식·hallucination 감소). 기본 ON(명시적 false 일 때만 끔).
  const initialPrompt = (typeof body.initial_prompt === 'string' ? body.initial_prompt : '').slice(0, 896);
  const vadFilter = body.vad_filter !== false;

  // 1차: whisper-large-v3-turbo (base64 입력, 다국어·품질 우수)
  try {
    const params = { audio: b64, task: 'transcribe', language };
    if (initialPrompt) params.initial_prompt = initialPrompt;
    if (vadFilter) params.vad_filter = true;
    const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', params);
    const text = (r && (r.text || r.transcription || '')) || '';
    return json({ ok: true, text: String(text).trim(), model: 'whisper-large-v3-turbo' });
  } catch (e1) {
    // 2차 폴백: whisper (바이트 배열 입력)
    try {
      const r = await env.AI.run('@cf/openai/whisper', { audio: [...bytes] });
      const text = (r && (r.text || '')) || '';
      return json({ ok: true, text: String(text).trim(), model: 'whisper', fallback: true });
    } catch (e2) {
      return json({ ok: false, error: 'whisper_failed', detail: String(e1).slice(0, 200) + ' | ' + String(e2).slice(0, 200) }, 502);
    }
  }
}
