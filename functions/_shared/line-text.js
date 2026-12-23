/**
 * LINE 글 공용 손질 (2026-12-23)
 *
 * 1) maskSecrets — 글에 적힌 비밀번호를 저장·AI 전달 전에 [가림] 으로 바꾼다
 * 2) quotedOf    — 답장이면 어느 글에 단 답장인지 찾는다 (LINE quotedMessageId)
 *
 * ⚠ 이 저장소는 공개다. 예시·테스트에 진짜 비밀번호나 매장·직원 이름을 적지 않는다.
 */
export const MASK = '[가림]';

const KEY_WORD = /비밀\s*번호|비번|패스워드|암호|password|passwd|\bp\s?w\b|\bpwd\b/i;
const ASCII_TOKEN = /[!-~]+/g;
const NOT_SECRET = /^https?:|^www\.|\.(?:com|net|co|kr|org|io)\b/i;
const SERIAL = /^[A-Z]{2,4}-?\d{6,}$/;   // 단말기 S/N 모양 — 앞에 '비밀번호' 가 바로 붙지 않으면 그대로 둔다
const isEmail = (s) => /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(s);

/* 글에 '비밀번호' 류 단어가 있을 때: 영문+숫자 6자 이상, 또는 숫자+특수문자 6자 이상이면 비밀번호로 본다 */
function looksSecret(tok) {
  if (NOT_SECRET.test(tok) || isEmail(tok)) return false;
  const s = tok.replace(/^[("'<\[{:,]+|[)"'>\]},]+$/g, '');
  if (s.length < 6 || !/\d/.test(s) || SERIAL.test(s)) return false;
  if (/^[\d\-./:,~]+$/.test(s)) return false;              // 전화번호·날짜·금액·TID
  return /[A-Za-z]/.test(s) || /[!@#$%^&*~]/.test(s);
}
/* 단어가 없어도: 영문+숫자+특수문자가 다 섞인 8자 이상은 비밀번호로 본다 */
function strongSecret(tok) {
  if (NOT_SECRET.test(tok) || isEmail(tok)) return false;
  return tok.length >= 8 && /[A-Za-z]/.test(tok) && /\d/.test(tok) && /[!@#$%^&]/.test(tok);
}

export function maskSecrets(text) {
  const src = String(text || '');
  if (!src || !/\d/.test(src)) return src;
  if (!KEY_WORD.test(src)) return src.replace(ASCII_TOKEN, (t) => strongSecret(t) ? MASK : t);
  // '비밀번호 : 값' 처럼 바로 뒤에 온 값은 숫자뿐이어도 가린다 (4자 이상)
  let out = src.replace(
    /(비밀\s*번호|비번|패스워드|암호|password|passwd|\bp\s?w\b|\bpwd\b)([ \t]*(?:변경|번경)?[ \t]*(?:->|=>|[:=>])?[ \t]*)([!-~]{4,})/gi,
    (m, k, sep, v) => (/\d/.test(v) && !NOT_SECRET.test(v)) ? k + sep + MASK : m);
  return out.replace(ASCII_TOKEN, (t) => looksSecret(t) ? MASK : t);
}

/* 답장 대상 글 찾기 — byMsgId: LINE 메시지 번호 → 큐 항목 */
export function quotedOf(m, byMsgId) {
  const id = m && m.quotedMsgId;
  const q = id && byMsgId ? byMsgId.get(String(id)) : null;
  if (!q) return null;
  return {
    msgId: String(id),
    ts: Number(q.ts || 0),
    sender: q.sender || '',
    text: maskSecrets(q.text || '').replace(/\s*\n\s*/g, ' / ').trim().slice(0, 120),
  };
}
