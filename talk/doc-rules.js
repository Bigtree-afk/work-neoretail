/**
 * 📝 메신저 전자결재 규칙 (2026-12-24) — 화면(docs.js)·서버(functions/_shared/talk-docs.js)·테스트가 같이 쓴다
 *
 * 양식과 처리 순서는 work 전자결재(app/eapproval.js)를 따르되 저장은 따로다. 지금은 테스트 메신저에서만 켜며
 * (TALK_DOCS), 여기서 올리거나 승인해도 work 의 실제 결재는 바뀌지 않는다.
 */
import { RegError, isPhotoKey, kstDay, kstStamp } from './job-rules.js';

/** 칸: [이름, 라벨, 종류, 필수, 고를 값 또는 예시] */
export const DOCS = {
  pay: { name: '지출결의', fields: [['method', '결제 방법', 'select', 1, ['법인카드', '개인카드', '현금', '계좌입금']], ['amount', '금액 (원)', 'money', 1], ['date', '지급 일자', 'date', 1], ['dept', '사용 부서', 'text'], ['bank', '은행명', 'text'], ['holder', '예금주', 'text'], ['account', '계좌번호', 'text'], ['body', '사용 내역', 'long', 1, '예: 매장 방문 주차비']] },
  leave: { name: '연차·반차', fields: [['kind', '휴가 종류', 'select', 1, ['연차', '반차(오전)', '반차(오후)', '병가', '경조']], ['from', '시작일', 'date', 1], ['to', '종료일', 'date', 1], ['days', '일수', 'days', 1], ['body', '사유', 'long']] },
  holiday: { name: '휴일근무', fields: [['from', '근무일', 'date', 1], ['time', '근무 시간', 'text', 0, '예: 09:00~14:00'], ['place', '매장', 'text'], ['body', '근무 사유', 'long', 1, '예: 신규 매장 오픈 지원'], ['etc', '비고', 'text']] },
  trip: { name: '출장', fields: [['from', '출장 시작', 'date', 1], ['to', '출장 종료', 'date', 1], ['place', '출장 장소', 'text', 1], ['body', '출장 목적', 'long', 1], ['etc', '비고', 'text']] },
  gen: { name: '일반 기안', fields: [['body', '내용', 'long', 1]] },
};
export const D_STATE = { wait: '진행 중', ok: '승인 완료', rej: '반려', recalled: '회수' };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const won = (n) => Number(n).toLocaleString('ko-KR') + '원';
const span = (f) => (f.to && f.to !== f.from ? f.from + ' ~ ' + f.to : f.from);

/** 토·일을 뺀 날수. 공휴일은 모르므로 화면에서 고칠 수 있게 둔다 */
export function daysOf(kind, from, to) {
  if (/^반차/.test(kind || '')) return 0.5;
  if (!isDay(from) || !isDay(to) || to < from) return '';
  let n = 0; for (let t = Date.parse(from), i = 0; t <= Date.parse(to) && i < 400; t += 864e5, i++) if (new Date(t).getUTCDay() % 6) n++;
  return n;
}
/** 목록과 알림에 쓰는 한 줄 */
export function docSum(d) {
  const f = d.fields;
  return d.type === 'pay' ? won(f.amount) + ' · ' + f.method : d.type === 'leave' ? f.kind + ' · ' + span(f) + ' · ' + f.days + '일' : d.type === 'gen' ? '' : [span(f), f.place].filter(Boolean).join(' · ');
}
export const showVal = (type, v) => (type === 'money' ? won(v) : type === 'days' ? v + '일' : String(v));

/** 적은 내용을 확인해 저장할 모양으로. mask 는 비밀번호를 가리는 함수 */
export function cleanDoc(p, mask = (s) => s) {
  if (!Object.hasOwn(DOCS, p.type)) throw new RegError('need_type', '결재 종류를 골라 주세요');
  const raw = { ...(p.fields && typeof p.fields === 'object' ? p.fields : {}) }, f = {};
  if (p.type === 'leave' && /^반차/.test(String(raw.kind))) Object.assign(raw, { to: raw.from, days: 0.5 });
  for (const [k, label, type, must, opts] of DOCS[p.type].fields) {
    let v = String(raw[k] == null ? '' : raw[k]).replace(/\u0000/g, '').trim();
    if (type === 'select' && !opts.includes(v)) v = '';
    if (type === 'money') { v = Number(v.replace(/\D/g, '')) || ''; if (v > 1e12) throw new RegError('bad_field', '금액을 다시 적어 주세요'); }
    if (type === 'date' && v && !isDay(v)) throw new RegError('bad_field', label + ' 날짜를 다시 골라 주세요');
    if (type === 'days' && v) { v = Number(v); if (!(v > 0 && v <= 100 && (v * 2) % 1 === 0)) throw new RegError('bad_field', '일수는 0.5일 단위로 적어 주세요'); }
    if (type === 'text' || type === 'long') v = mask(v.slice(0, type === 'long' ? 2000 : 100));
    if (must && v === '') throw new RegError('need_field', label.replace(' (원)', '') + ' 칸을 채워 주세요');
    if (v !== '') f[k] = v;
  }
  if (f.from && f.to && f.to < f.from) throw new RegError('bad_field', '끝나는 날이 시작하는 날보다 빨라요');
  let title = mask(String(p.title || '').trim().slice(0, 100));
  if (!title && p.type === 'gen') throw new RegError('need_title', '제목을 적어 주세요');
  title = title || (p.type === 'leave' ? '' : DOCS[p.type].name + ' · ') + (p.type === 'pay' || p.type === 'gen' ? String(f.body).split('\n')[0].slice(0, 40) : f.kind || f.place || f.from);
  return { type: p.type, title, fields: f, photos: (Array.isArray(p.photos) ? p.photos : []).filter(isPhotoKey).slice(0, 10) };
}
/** 결재선과 참조를 정한다. find(이름) → { name, email } */
export function cleanLine(p, me, find) {
  const pick = (l, max) => [...new Set((Array.isArray(l) ? l : []).map(String))].slice(0, max).map((n) => { const u = find(n); if (!u) throw new RegError('bad_person', n.slice(0, 40) + ' 님을 직원 명단에서 찾지 못했어요'); return u; }).filter((u) => u.email !== me.email);
  const line = pick(p.line, 6); if (!line.length) throw new RegError('need_line', '결재받을 사람을 골라 주세요');
  return { line, cc: pick(p.cc, 50).filter((u) => !line.some((x) => x.email === u.email)) };
}
const log = (d, me, act, now, rid, text) => { d.history.push({ name: me.name, act, at: kstStamp(now), rid, ...(text ? { text } : {}) }); d.updatedAt = now; };
export function newDoc(id, body, who, me, now, rid) {
  const d = { id, ...body, ...who, drafter: { name: me.name, email: me.email }, step: 0, status: 'wait', history: [], createdAt: now, updatedAt: now };
  log(d, me, '올림', now, rid); return d;
}
export const turnOf = (d) => (d.status === 'wait' && d.line[d.step] ? d.line[d.step].email : '');
export const hasRid = (d, rid) => d.history.some((h) => h.rid === rid);

/** 결재 처리. again 은 새 내용(body)과 결재선(who)도 받는다 */
export function applyDoc(old, a) {
  const d = structuredClone(old), { me, now, rid, action } = a, text = String(a.text || '').trim().slice(0, 500), mine = d.drafter.email === me.email;
  if (action === 'ok' || action === 'no') {
    if (turnOf(d) !== me.email) throw new RegError('not_turn', d.status === 'wait' ? '지금은 다른 분이 결재할 차례예요' : '이미 끝난 결재예요', 409);
    log(d, me, action === 'ok' ? '승인' : '반려', now, rid, text);
    if (action === 'no') d.status = 'rej'; else if (++d.step >= d.line.length) d.status = 'ok';
  } else if (action === 'recall') {
    if (!mine) throw new RegError('not_mine', '올린 사람만 회수할 수 있어요', 403);
    if (d.status !== 'wait') throw new RegError('closed', '이미 끝난 결재예요', 409);
    d.status = 'recalled'; log(d, me, '회수', now, rid, text);
  } else if (action === 'again') {
    if (!mine) throw new RegError('not_mine', '올린 사람만 다시 올릴 수 있어요', 403);
    if (d.status !== 'rej' && d.status !== 'recalled') throw new RegError('closed', '반려되거나 회수한 결재만 다시 올릴 수 있어요', 409);
    Object.assign(d, a.body, a.who, { step: 0, status: 'wait' }); log(d, me, '다시 올림', now, rid);
  } else throw new RegError('bad_request', '알 수 없는 처리예요');
  return d;
}
/** 볼 수 있나: 올린 사람, 결재선, 참조(승인이 끝난 뒤) */
export const roleOf = (d, email) => (d.drafter.email === email ? 'mine' : d.line.some((u) => u.email === email) ? 'line' : d.status === 'ok' && d.cc.some((u) => u.email === email) ? 'cc' : '');
/** 화면에 보낼 모양 (메일 주소와 요청 번호는 뺀다) */
export function docView(d, email) {
  const role = roleOf(d, email); if (!role) return null;
  return { ...d, drafter: d.drafter.name, line: d.line.map((u) => u.name), cc: d.cc.map((u) => u.name), history: d.history.map(({ rid, ...h }) => h), role, turn: turnOf(d) === email };
}

/** 연습용 결재: 직원마다 받은 결재, 올린 결재, 참조가 골고루 보이게. 사람과 내용은 모두 지어낸 것 */
export function sampleDocs(key, me, now) {
  const P = (name, n) => ({ name: name + '(예시)', email: 'sample' + n + '@sample.invalid' }), kim = P('김하늘', 1), park = P('박바다', 2), lee = P('이들판', 3), choi = P('최노을', 4);
  const day = (n) => kstDay(now + n * 864e5), H = 36e5;
  // [올린 사람, 결재선, 참조, 며칠 전, 내용, 처리들]
  const L = [
    [kim, [me], [], 3, { type: 'pay', title: '매장 방문 주차비', fields: { method: '개인카드', amount: 28000, date: day(4), dept: '기술지원', body: '설치 매장 3곳 방문 주차비' } }, []],
    [park, [me, choi], [], 5, { type: 'leave', title: '', fields: { kind: '연차', from: day(12), to: day(12), days: 1, body: '개인 일정' } }, []],
    [lee, [choi, me], [], 26, { type: 'holiday', title: '', fields: { from: day(3), time: '09:00~14:00', place: '예시마트', body: '신규 매장 오픈 지원' } }, [[choi, 'ok', '확인했습니다']]],
    [kim, [me], [], 80, { type: 'gen', title: '사무실 복합기 교체', fields: { body: '복합기가 자주 멈춰 임대 제품으로 바꾸려고 합니다.\n월 임대료 55,000원, 36개월' } }, [[me, 'ok', '']]],
    [me, [choi], [], 7, { type: 'trip', title: '', fields: { from: day(6), to: day(7), place: '가상시 별빛군', body: '매장 두 곳 포스 교체와 사용 교육' } }, []],
    [me, [kim, choi], [], 60, { type: 'pay', title: '설치 공구 구입', fields: { method: '법인카드', amount: 154000, date: day(-1), body: '전동 드릴 1개, 랜 테스터 1개' } }, [[kim, 'ok', ''], [choi, 'ok', '영수증도 붙여 주세요']]],
    [me, [choi], [], 50, { type: 'leave', title: '', fields: { kind: '반차(오후)', from: day(2), to: day(2), days: 0.5, body: '병원 진료' } }, [[choi, 'no', '그날은 재고조사가 있어요. 날짜를 바꿔 주세요']]],
    [park, [choi], [me], 100, { type: 'gen', title: '연말 비상 연락 순서', fields: { body: '연휴에 장애 전화를 받을 순서를 정했습니다. 참조로 공유합니다.' } }, [[choi, 'ok', '']]],
  ];
  return L.map(([from, line, cc, ago, body, acts], i) => {
    const at = now - ago * H, u = ({ name, email }) => ({ name, email });
    let d = newDoc('SMP-' + key + '-' + i, cleanDoc(body), { line: line.map(u), cc: cc.map(u) }, u(from), at, 'sample');
    acts.forEach(([who, action, text], n) => { d = applyDoc(d, { me: u(who), action, text, now: at + (n + 1) * H, rid: 'sample' + n }); });
    return { ...d, sample: true };
  });
}
