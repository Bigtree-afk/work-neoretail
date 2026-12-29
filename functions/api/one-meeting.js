/**
 * ONE 노트 — 회의록 정리 (Claude)
 *
 *   POST /api/one-meeting
 *     Body: { transcript:"...", title?, hint? }
 *     → { ok:true, html:"<h3>...</h3>..." }   // contenteditable 에 바로 삽입 가능한 HTML 조각
 *
 * 서버측 Claude 키 재사용(line_config.claudeApiKey). 별도 키 불필요.
 */
import { requireAdmin } from '../_shared/auth.js';
const CFG_KEY = 'line_config';
const CLAUDE_MODEL = 'claude-opus-5';                    // 회의록 정리 — 품질 우선(Opus)
const FALLBACK_MODEL = 'claude-sonnet-5';     // Opus 미가용(404/403) 시 폴백 (2026-12-03: 폐기된 sonnet-4-5 → Sonnet 5)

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

// Claude 응답에서 허용 태그만 남기는 최소 새니타이즈(그래도 클라이언트가 한 번 더 거름)
function sanitizeHtml(s) {
  let h = String(s || '');
  // 코드펜스 제거
  h = h.replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/i, '').trim();
  // script/style/on* 제거
  h = h.replace(/<\s*(script|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  h = h.replace(/ on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  h = h.replace(/javascript:/gi, '');
  return h;
}

function resolveClaudeUrl(anthropicBase) {
  let b = String(anthropicBase || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(b)) return '';
  const gw = b.match(/^(https:\/\/gateway\.ai\.cloudflare\.com\/v1\/[^/]+\/[^/]+)(?:\/.*)?$/i);
  if (gw) return gw[1] + '/anthropic/v1/messages';
  if (/\/v1\/messages$/.test(b)) return b;
  return b + '/v1/messages';
}

export async function onRequestOptions() { return json({}, 204); }

export async function onRequestPost({ request, env, data: who }) {
  const no = requireAdmin({ data: who }); if (no) return no;
  if (!env.STORES_KV) return json({ ok: false, error: 'kv_not_bound' }, 200);

  let body;
  try { body = await request.json(); }
  catch (_) { return json({ ok: false, error: 'bad_json' }, 400); }

  const transcript = String((body && body.transcript) || '').trim();
  if (!transcript) return json({ ok: false, error: 'no_transcript' }, 400);
  if (transcript.length < 10) return json({ ok: false, error: 'too_short' }, 400);

  let cfg = {};
  try { cfg = (await env.STORES_KV.get(CFG_KEY, 'json')) || {}; } catch (_) {}
  const apiKey = cfg.claudeApiKey;
  if (!apiKey) return json({ ok: false, error: 'no_claude_key', detail: '관리자 페이지 → LINE 설정에서 Claude API key 입력 필요' }, 200);

  const title = String((body && body.title) || '').trim();
  const hint = String((body && body.hint) || '').trim();

  const prompt = `당신은 회의록 정리 전문가입니다. 아래는 음성 인식으로 전사된 회의 내용입니다(오탈자·중복·잡음이 있을 수 있음). 이를 깔끔한 한국어 회의록으로 정리하세요.

규칙:
- 전사 오류로 보이는 부분은 문맥으로 자연스럽게 교정하되, 없는 내용을 지어내지 마세요.
- 출력은 HTML 조각만. <h3>, <h4>, <ul>/<li>, <ol>/<li>, <p>, <b>, <table>/<tr>/<td> 만 사용. 코드펜스(\`\`\`)·<html>·<body>·style/script 금지.
- 아래 구조를 따르세요:
  <h3>📋 회의록${title ? ' — ' + title : ''}</h3>
  <p><b>일시</b> · <b>참석</b> (내용에서 파악되면. 모르면 생략)</p>
  <h4>🗣 핵심 논의</h4> — 주제별 bullet 요약(간결하게)
  <h4>✅ 결정 사항</h4> — 확정된 것만. 없으면 "특이사항 없음"
  <h4>📌 액션 아이템</h4> — 표(담당 / 할 일 / 기한). 담당·기한 불명이면 빈칸. 없으면 이 섹션 생략
- 장황하지 않게, 실무자가 30초 안에 파악할 수 있게.
- ⚡ 속도·간결 최우선: 각 항목은 정보 손실 없이 가장 압축된 한 줄로. 서론·맺음말·미사여구·중복 금지. 같은 내용을 두 번 쓰지 말 것. 곧바로 위 구조의 HTML 만 출력(생각 과정·설명 없이).
${hint ? '\n추가 맥락: ' + hint : ''}

전사 내용:
${transcript.slice(0, 24000)}`;

  // 🔁 릴레이 최우선 — Anthropic 앞단 CF 엣지가 워커 egress(HKG 등)를 403 차단하는 문제 우회.
  //   relay 설정 시 비-CF 릴레이 경유(x-relay-secret 인증), 미설정 시 게이트웨이/직접.
  const relayUrl = String(cfg.claudeRelayUrl || '').trim();
  const relaySecret = String(cfg.claudeRelaySecret || '').trim();
  const useRelay = !!(relayUrl && relaySecret);
  const base = useRelay ? relayUrl : (resolveClaudeUrl(cfg.anthropicBase) || 'https://api.anthropic.com/v1/messages');
  async function callOnce(model) {
    const payload = { model, max_tokens: 2600, messages: [{ role: 'user', content: prompt }] };
    if (/opus-5|opus-4-8|opus-4-7|fable-5|sonnet-5/.test(model)) payload.thinking = { type: 'disabled' };  // 도구 없음 → 저지연·품질 유지
    const rr = await fetch(base, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'accept': 'application/json',
        'user-agent': 'Anthropic/Python 0.40.0',
        ...(useRelay ? { 'x-relay-secret': relaySecret } : {}),
      },
      body: JSON.stringify(payload),
    });
    return { status: rr.status, ok: rr.ok, text: await rr.text() };
  }

  let model = CLAUDE_MODEL;
  let res, primaryFail = '';
  try { res = await callOnce(CLAUDE_MODEL); }
  catch (e) { return json({ ok: false, error: 'claude_fetch_failed', detail: String(e).slice(0, 200) }, 200); }
  // Opus 미지원 키(404/403) → sonnet 폴백
  if (!res.ok && (res.status === 404 || res.status === 403)) {
    primaryFail = res.status + ':' + (res.text || '').replace(/\s+/g, ' ').slice(0, 160);
    model = FALLBACK_MODEL;
    try { res = await callOnce(FALLBACK_MODEL); }
    catch (e) { return json({ ok: false, error: 'claude_fetch_failed', detail: String(e).slice(0, 200) }, 200); }
  }
  if (!res.ok) return json({ ok: false, error: 'claude_' + res.status, detail: (res.text || '').slice(0, 200) }, 200);
  let data; try { data = JSON.parse(res.text); } catch (_) { return json({ ok: false, error: 'claude_bad_json' }, 200); }
  const raw = (data.content && data.content[0] && data.content[0].text) || '';
  const html = sanitizeHtml(raw);
  if (!html) return json({ ok: false, error: 'empty_result' }, 200);

  return json({ ok: true, html, model: data.model || model, primaryFail: primaryFail || undefined });
}
