/**
 * 📝 메신저 전자결재 화면 — 규칙은 doc-rules.js, 서버는 functions/api/talk/docs.js
 */
import { DOCS, D_STATE, daysOf, docSum, showVal } from './doc-rules.js';
import { $, S, addPhotos, api, comma, esc, photoBox, photoBtn, photoKeys, rid, thumbs } from './base.js';
import { DRAW, calm, hooks } from './jobs.js';

let docs = null, tab = 'line', open = '', note = '', noteRid = rid(), F = null, busy = false, err = '', listErr = '', told = '', count = 0;
export const docsUI = { changed() {} };   // changed: 결재할 문서 수가 바뀜
const send = (b) => api('/docs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const touched = () => !!F && !!(F.title || F.cc.length || F.photos.length || Object.entries(F.v).some(([k, x]) => x && k !== 'method' && k !== 'kind'));
/** 적던 내용이 있나 (있으면 저절로 새로고침하지 않는다) */
export const docDirty = () => busy || touched() || !!note.trim();
export function setCount(n) { count = n; docsUI.changed(n); }
function take(r) { docs = r.docs; listErr = ''; setCount(r.turn); }
export async function loadDocs() {
  try { take(await api('/docs')); if (open && !docs.some((d) => d.id === open)) open = ''; } catch (e) { listErr = e.message; }
  calm('paneDocs');
}
export function openDoc(id) { F = null; open = id; note = ''; err = ''; const d = docs && docs.find((x) => x.id === id); if (d) tab = d.role; else loadDocs().then(() => { const x = docs && docs.find((q) => q.id === id); if (x) { tab = x.role; drawDocs(); } }); drawDocs(); }
export const forgetDocs = () => { docs = null; F = null; note = ''; open = ''; told = ''; };

// 결재받을 사람은 지난번에 고른 순서를 그대로 채워 둔다
const known = (l) => l.filter((n) => S.staff.includes(n) && n !== S.me.name);
function newForm() { const last = (docs || []).find((d) => d.role === 'mine' && !d.sample); return { type: '', title: '', v: {}, line: last ? known(last.line) : [], cc: [], photos: [], rid: rid(), id: '', auto: true }; }
function editForm(d) { return { type: d.type, title: d.title, v: { ...d.fields, ...(d.fields.amount ? { amount: comma(d.fields.amount) } : {}) }, line: known(d.line), cc: known(d.cc), photos: d.photos.map((key) => ({ key, src: '/api/file?key=' + encodeURIComponent(key) })), rid: rid(), id: d.id, auto: false }; }

const half = () => F.type === 'leave' && /^반차/.test(F.v.kind || '');
function field([k, label, type, must, opts]) {
  if (half() && (k === 'to' || k === 'days')) return '';
  const id = 'df-' + k, v = F.v[k] == null ? '' : F.v[k], a = `id="${id}" data-df="${k}"`, name = half() && k === 'from' ? '반차 쓰는 날' : label;
  if (type === 'select') return `<div class="f"><span class="lb">${label}</span><div class="seg" role="group">${opts.map((o) => `<button type="button" data-doc="pick" data-k="${k}" data-v="${esc(o)}" aria-pressed="${v === o}">${esc(o)}</button>`).join('')}</div></div>`;
  return `<div class="f"><label for="${id}">${name}${must ? '' : ' (선택)'}</label>${type === 'long' ? `<textarea ${a} maxlength="2000" placeholder="${esc(opts || '')}">${esc(v)}</textarea>`
    : `<input ${a} type="${type === 'date' ? 'date' : 'text'}"${type === 'money' ? ' inputmode="numeric"' : type === 'days' ? ' inputmode="decimal"' : ''} maxlength="100" placeholder="${esc(opts || '')}" value="${esc(v)}">`}${type === 'days' ? '<small>토요일과 일요일은 뺐어요. 공휴일이 끼면 고쳐 주세요.</small>' : ''}</div>`;
}
const people = (list, name) => `<div class="seg" role="group">${S.staff.filter((n) => n !== S.me.name && (name === 'line' || !F.line.includes(n))).map((n) => { const i = list.indexOf(n); return `<button type="button" data-doc="${name}" data-v="${esc(n)}" aria-pressed="${i >= 0}">${i >= 0 && name === 'line' ? i + 1 + '. ' : ''}${esc(n)}</button>`; }).join('')}</div>`;
const SAMPLE = '<div class="warn" style="margin:0 0 12px">연습용 결재예요. 여기서 올리거나 승인해도 실제 결재에는 반영되지 않아요.</div>';

function formHtml() {
  const up = F.photos.some((p) => p.busy);
  return `<h2>${F.id ? '고쳐서 다시 올리기' : '새 결재 올리기'}</h2>${SAMPLE}
    <div class="seg big" role="group" aria-label="결재 종류">${Object.entries(DOCS).map(([k, t]) => `<button type="button" data-doc="type" data-v="${k}" aria-pressed="${F.type === k}">${t.name}</button>`).join('')}</div>
    ${F.type ? `<div class="f"><label for="dfTitle">제목${F.type === 'gen' ? '' : ' (비우면 내용으로 정해요)'}</label><input id="dfTitle" type="text" data-df="@title" maxlength="100" value="${esc(F.title)}"></div>
    ${DOCS[F.type].fields.map(field).join('')}
    <div class="f"><span class="lb">결재받을 사람 (누른 순서대로 결재해요)</span>${people(F.line, 'line')}</div>
    ${S.staff.some((n) => n !== S.me.name && !F.line.includes(n)) ? `<div class="f"><span class="lb">참조 (선택, 승인이 끝나면 보여요)</span>${people(F.cc, 'cc')}</div>` : ''}
    <div class="f">${photoBtn('doc', '영수증·사진')}${photoBox(F.photos, 'doc')}</div>
    ${err ? `<div class="err" role="alert">${esc(err)}</div>` : ''}<button type="button" class="go" data-doc="save"${busy || up ? ' disabled' : ''}>${busy ? '올리는 중' : up ? '사진 올리는 중' : '결재 올리기'}</button>` : ''}
    <button type="button" class="link" data-doc="cancel">결재함으로 돌아가기</button>`;
}
function card(d) {
  const on = open === d.id, end = d.status !== 'wait', ok = d.status === 'ok';
  return `<article class="job${ok ? ' done' : ''}"><button type="button" class="dh" data-doc="open" data-v="${esc(d.id)}" aria-expanded="${on}"><span class="top"><span class="nm">${esc(d.title)}</span>${d.turn ? '<span class="tag y">내가 결재할 차례</span>' : `<span class="tag${ok ? ' g' : d.status === 'rej' ? ' r' : ''}">${D_STATE[d.status]}</span>`}</span>
    <span class="wh">${esc([DOCS[d.type].name, d.drafter, d.history[0].at, docSum(d)].filter(Boolean).join(' · '))}</span></button>
    <div class="steps">${d.line.map((n, i) => `<span${ok || i < d.step ? ' class="g"' : i === d.step && d.status === 'wait' ? ' class="on"' : ''}>${esc(n)}</span>`).join('')}</div>
    ${on ? `<dl class="dl">${DOCS[d.type].fields.filter(([k]) => d.fields[k] != null).map(([k, l, t]) => `<dt>${l.replace(' (원)', '')}</dt><dd>${esc(showVal(t, d.fields[k]))}</dd>`).join('')}${d.cc.length ? `<dt>참조</dt><dd>${esc(d.cc.join(', '))}</dd>` : ''}</dl>${thumbs(d.photos)}
    <div class="log">${d.history.map((h) => `<div><i>${esc(h.at)} ${esc(h.name)}</i>${esc(h.act)}${h.text ? ' · ' + esc(h.text) : ''}</div>`).join('')}</div>
    ${d.turn ? `<div class="f"><label for="docNote">의견 (선택)</label><textarea id="docNote" maxlength="500">${esc(note)}</textarea></div>` : ''}
    ${err ? `<div class="err" role="alert">${esc(err)}</div>` : ''}
    ${d.turn ? `<div class="two"><button type="button" class="go" data-doc="ok"${busy ? ' disabled' : ''}>승인</button><button type="button" class="go no" data-doc="no"${busy ? ' disabled' : ''}>반려</button></div>`
      : d.role === 'mine' && !ok ? `<div class="acts"><button type="button" class="mini" data-doc="${end ? 'edit' : 'recall'}"${busy ? ' disabled' : ''}>${end ? '고쳐서 다시 올리기' : '회수'}</button></div>` : ''}` : ''}</article>`;
}
export function drawDocs() {
  const el = $('paneDocs'); if (!el || !S.me) return;
  if (F) { el.innerHTML = formHtml(); return; }
  const l = (docs || []).filter((d) => d.role === tab).sort((a, b) => b.turn - a.turn || (b.status === 'wait') - (a.status === 'wait') || b.updatedAt - a.updatedAt);
  const t = (k, name, n) => `<button type="button" data-doc="tab" data-v="${k}" aria-pressed="${tab === k}">${name}${n ? ' ' + n : ''}</button>`;
  el.innerHTML = `<h2>전자결재</h2>${SAMPLE}${told ? `<div class="saved" role="status">${esc(told)}</div>` : ''}
    <button type="button" class="go" style="margin:0 0 14px" data-doc="new">새 결재 올리기</button>
    <div class="seg" role="group" aria-label="결재함">${t('line', '받은 결재', count)}${t('mine', '올린 결재')}${t('cc', '참조')}</div>
    ${listErr ? `<div class="err">${esc(listErr)} <button type="button" class="link" data-doc="load">다시 받기</button></div>` : ''}
    <div class="jl" style="margin-top:12px">${docs ? l.map(card).join('') || '<div class="none">아직 결재 문서가 없어요</div>' : listErr ? '' : '<div class="none">불러오는 중이에요</div>'}</div>
    <button type="button" class="link" data-doc="reset">연습용 예시 결재 처음 상태로 되돌리기</button>`;
}
DRAW.paneDocs = drawDocs;

/** 서버에 보내고 결재함을 새로 그린다 */
async function run(body, done) {
  if (busy) return; busy = true; err = ''; drawDocs();
  try { const r = await send(body); take(r); done(r); } catch (e) { err = e.message; if (['not_turn', 'closed'].includes(e.code)) loadDocs(); }
  busy = false; drawDocs(); if (!err) $('paneDocs').scrollTop = 0;
}
const DO = {
  new() { if (!F) { F = newForm(); err = ''; } told = ''; hooks.go('docs'); drawDocs(); $('paneDocs').scrollTop = 0; if (!docs) loadDocs(); },
  cancel() { F = null; err = ''; }, load: loadDocs,
  type(v) { F.type = v; err = ''; if (v === 'pay' && !F.v.method) F.v.method = '법인카드'; if (v === 'leave' && !F.v.kind) F.v.kind = '연차'; days(); },
  pick(v, b) { F.v[b.dataset.k] = v; days(); },
  line(v) { err = ''; flip(F.line, v); F.cc = F.cc.filter((n) => !F.line.includes(n)); }, cc(v) { flip(F.cc, v); },
  tab(v) { tab = v; open = ''; note = ''; err = ''; told = ''; },
  open(v) { open = open === v ? '' : v; note = ''; noteRid = rid(); err = ''; told = ''; },
  edit() { F = editForm(docs.find((d) => d.id === open)); err = ''; },
  save() { const f = F; run({ op: f.id ? 'again' : 'new', rid: f.rid, id: f.id, type: f.type, title: f.title, fields: f.v, line: f.line, cc: f.cc, photos: photoKeys(f.photos) }, (r) => { F = null; tab = 'mine'; open = r.id; told = f.line[0] + ' 님에게 결재를 올렸어요.'; }); },
  ok() { act('ok', '승인했어요.'); }, no() { act('no', '반려했어요.'); }, recall() { act('recall', '회수했어요. 고쳐서 다시 올릴 수 있어요.'); },
  reset() { run({ op: 'reset', rid: rid() }, () => { open = ''; told = '예시 결재를 처음 상태로 되돌렸어요. 직접 올린 결재는 그대로 있어요.'; }); },
};
const act = (op, msg) => run({ op, rid: noteRid, id: open, text: note }, () => { note = ''; noteRid = rid(); told = msg; });
const flip = (l, v) => { const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else l.push(v); };
function days() { if (F.type === 'leave' && F.auto) { if (F.v.from && (!F.v.to || F.v.to < F.v.from)) F.v.to = F.v.from; F.v.days = String(daysOf(F.v.kind, F.v.from, F.v.to)); } }

document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.unph === 'doc') { F.photos.splice(Number(b.dataset.i), 1); drawDocs(); return; }
  const f = DO[b.dataset.doc]; if (!f) return;
  f(b.dataset.v, b); drawDocs();
});
document.addEventListener('input', (e) => {
  const t = e.target, k = t.dataset.df;
  if (t.id === 'docNote') note = t.value;
  if (!k || !F) return;
  if (k === '@title') { F.title = t.value; return; }
  if (k === 'amount' && t.value !== comma(t.value)) t.value = comma(t.value);
  F.v[k] = t.value; if (k === 'days') F.auto = false;
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.ph === 'doc' && F) { addPhotos(t.files, F.photos, drawDocs); t.value = ''; }
  if (F && F.type === 'leave' && (t.dataset.df === 'from' || t.dataset.df === 'to')) { F.auto = true; days(); for (const k of ['to', 'days']) if ($('df-' + k)) $('df-' + k).value = F.v[k] || ''; }
});
