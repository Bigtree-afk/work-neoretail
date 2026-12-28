/**
 * 💬 업무 메신저 — 업무 등록, 매장 찾기, 업무 카드 (규칙은 job-rules.js)
 */
import {
  AS_HOW, AS_OUT, BIG, COND, COST, GRADES, ITEMS, ITEM_BY, QUOTE_OUT, SEND, SHIP_HOW, STAGES, TODO, URGENCY, canAssign, canShip, costOf, equipText, hasRequest, isDirect, isDone, jobSort,
  kindOf, kstDay, lineText, looksSecret, missingOf, nearStores, needsCheck, needsDeposit, normThread, planText, quoteOver, quoteText, rootDone, rootsOf, stageNo, stageOf, titleOf, todoOf, validFrom, whoOf,
} from './job-rules.js';
import { $, S, addPhotos, api, comma, esc, findProducts, isIOS, isPhone, photoBox, photoBtn, photoKeys, picker, post, rid, showDlg, store, thumbs } from './base.js';
import { openSite, siteOf } from './sites.js';
import { bizOk } from './site-rules.js';

const BIGS = Object.fromEntries(Object.entries(BIG).map(([k, v]) => [k, v.name]));
const newForm = () => ({ kind: '', sub: '', todo: [], cost: '', eqOpen: false, msgId: 0, edit: null, store: null, unknown: false, name: '', phone: '', contact: '', text: '', urgency: '', assignee: '', asEquip: '', items: [{ type: ITEMS[0].type, qty: '', etcName: '' }], equip: [], sendBy: '', eqQ: '', eqCat: '', amount: '', photos: [], rid: rid(), from: '' });
let F = newForm(), jobsOf = null, saved = null, saving = false, formErr = '';
let find = { store: null, jobs: null, err: '' };
const doneTab = { new: false, find: false };   // 완료 업무만 보는 중인지 (화면마다)
let open = null;                       // 펼친 업무 { id, at, mode, d(입력값), rid, err, busy, ask }
export const cache = new Map();        // 업무 id → 최신 내용 (대화방 카드도 이것을 본다)
export const hooks = { changed() {}, go() {} };
/** 적던 내용이 있나 (있으면 저절로 새로고침하지 않는다) */
export const dirty = () => saving || !!(F.edit || F.store || F.text || F.name || F.phone || F.contact || F.asEquip || F.equip.length || F.photos.length || F.items.some((x) => x.qty || x.etcName)) || !!(open && (open.busy || open.link || open.d.text || open.d.photos.length));
S.onProducts = () => calm('paneNew');

/** 서버가 돌려준 업무로 모든 화면을 맞춘다 */
export function putJob(j) {
  if (!j || !j.id) return;
  cache.set(j.id, j);
  const up = (l) => { const i = l.findIndex((x) => x.id === j.id); if (i >= 0) l[i] = j; else l.push(j); l.sort(jobSort); };
  if (find.jobs && (find.store ? j.storeId === find.store.id : true)) up(find.jobs);
  if (jobsOf && jobsOf.jobs && j.storeId === jobsOf.id) up(jobsOf.jobs);
}

// ── 저장이 남아 있는지 다시 보기 ────────────────────────────────────────
//   work 화면은 업무 하나를 통째로 저장한다. 옛 내용을 들고 있던 화면이 바로 뒤에 저장하면 방금 붙인 기록이
//   사라질 수 있어, 1분과 2분 30초 뒤에 같은 요청 번호로 한 번 더 보낸다 (남아 있으면 서버는 아무것도 안 한다).
const AGAIN = [60e3, 150e3], pend = () => store.get('pending') || [], setPend = (l) => store.set('pending', l.slice(-50));
const drop = (p) => setPend(pend().filter((x) => x.body.rid !== p.body.rid));
export async function recheck() {
  if (!S.me) return;
  for (const p of pend()) {
    if (p.who !== S.me.email || Date.now() - p.at > 864e5) { drop(p); continue; }
    if (Date.now() - p.at < AGAIN[p.n]) continue;
    try { await post(p.body); } catch (e) { if (!e.code) continue; }   // 연결 문제면 다음에 다시, 서버가 거절했으면 끝
    if (p.n + 1 >= AGAIN.length) drop(p); else setPend(pend().map((x) => (x.body.rid === p.body.rid ? { ...x, n: x.n + 1 } : x)));
  }
}

// 누르고 있는 동안 다시 그리면 그 누름이 사라진다 → 손을 뗀 뒤에 그린다. 글을 쓰는 중에도 기다린다
let down = false, waiting = new Set();
addEventListener('pointerdown', () => { down = true; }, true);
for (const x of ['pointerup', 'pointercancel']) addEventListener(x, () => { down = false; setTimeout(flush, 60); }, true);
addEventListener('focusout', () => setTimeout(flush, 200));
const typing = (id) => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file' && $(id) && $(id).contains(a)); };
export const DRAW = { paneNew: () => drawNew(), paneFind: () => drawFind(), sheet: () => drawSheet() };
function flush() { if (down) return; for (const id of [...waiting]) if (!typing(id)) { waiting.delete(id); DRAW[id](); } }
export function calm(id) { waiting.add(id); flush(); }
export function drawAll() { drawNew(); drawFind(); drawSheet(); hooks.changed(); }

// ── 등록 ───────────────────────────────────────────────────────────────
const seg = (name, map, val, cls) => `<div class="seg ${cls || ''}" role="group">${Object.entries(map).map(([k, v]) => `<button type="button" data-set="${name}" data-v="${esc(k)}" aria-pressed="${val === k}">${esc(v)}</button>`).join('')}</div>`;
const same = (a) => Object.fromEntries(a.map((x) => [x, x]));
const staffOpts = (v) => '<option value="">미정</option>' + [...new Set([...S.staff, ...(v ? [v] : [])])].map((n) => `<option${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
const storeLine = (s, act) => `<div class="st"><div><b>${esc(s.name)}</b><small>${esc([s.address, s.ceo].filter(Boolean).join(' · '))}</small></div><button type="button" class="mini" data-do="${act}">바꾸기</button></div>`;
const PW = '비밀번호가 들어 있는 것 같아요. 저장할 때 가려지니, 꼭 필요한 내용이면 따로 전해 주세요.';

const togs = (name, map, on) => `<div class="seg" role="group">${Object.entries(map).map(([k, v]) => `<button type="button" data-tog="${name}" data-v="${k}" aria-pressed="${on.includes(k)}">${esc(v)}</button>`).join('')}</div>`;
const subsOf = (k) => Object.fromEntries(Object.entries((BIG[k] || { subs: {} }).subs).map(([x, v]) => [x, v[0]]));
const canSend = () => F.kind !== 'supplies' && F.kind !== 'quote' && F.todo.includes('ship');
const PH = { as: '예: 영수증이 안 나와요. 전원은 켜져 있어요', supplies: '예: 후문으로 보내 주세요', install: '예: 다음 주 금요일 오픈', sale: '예: 계산대 옆에 설치', van: '예: 대표자가 바뀌어 재신고', close: '예: 이달 말까지 영업', stock: '예: 야간에 조사 희망', support: '예: 새 직원에게 마감 방법 안내', quote: '예: 포스 2대와 주방 프린터 1대, 설치비 포함' };

/** 종류마다 다른 칸 다음에, 모든 업무에 같은 칸(할 일, 장비, 비용)이 온다 */
function formHtml() {
  const k = F.kind, paid = F.cost === 'prepaid' || F.cost === 'postpaid', opt = '(선택)';
  const who = k !== 'supplies' && !(k === 'sale' && F.sendBy !== 'direct');
  return `${k === 'supplies' ? `<div class="f"><span class="lb">품목과 수량</span>${F.items.map((r, i) => `<div class="row"><select data-item="${i}" data-k="type" aria-label="품목">${ITEMS.map((x) => `<option value="${esc(x.type)}"${x.type === r.type ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
      <input type="text" inputmode="numeric" data-item="${i}" data-k="qty" placeholder="${esc(ITEM_BY[r.type].unit)}" aria-label="수량(${esc(ITEM_BY[r.type].unit)})" value="${esc(r.qty)}">
      <button type="button" class="x" data-do="delitem" data-i="${i}" aria-label="품목 빼기"${F.items.length < 2 ? ' disabled' : ''}>×</button>
      ${r.type === '소모품/기타' ? `<input class="etc" type="text" maxlength="60" data-item="${i}" data-k="etcName" placeholder="품목 이름" aria-label="품목 이름" value="${esc(r.etcName)}">` : ''}</div>`).join('')}
      ${F.edit ? '' : '<button type="button" class="link" data-do="additem">품목 더하기</button>'}</div>` : ''}
    <div class="f"><label for="fText">${k === 'as' ? '증상' : k === 'supplies' || k === 'sale' ? '메모 ' + opt : '내용 ' + opt}</label><textarea id="fText" data-f="text" maxlength="2000" placeholder="${esc(PH[k])}">${esc(F.text)}</textarea></div>
    ${k === 'as' ? `<div class="f"><span class="lb">급한 정도</span>${seg('urgency', URGENCY, F.urgency)}</div>
    <div class="f"><label for="fEq">고장 난 장비 (선택)</label><div class="ac"><input id="fEq" type="text" autocomplete="off" data-f="asEquip" maxlength="60" placeholder="예: 영수증 프린터" value="${esc(F.asEquip)}"><ul hidden></ul></div></div>` : ''}
    ${k === 'quote' ? '' : `<div class="f"><span class="lb">할 일 (여러 개 고를 수 있어요)</span>${togs('todo', TODO, F.todo)}</div>`}
    ${canSend() ? `<div class="f"><span class="lb">보내는 방법</span>${seg('sendBy', SEND, F.sendBy)}</div>` : ''}
    ${k === 'sale' || k === 'quote' || F.eqOpen || F.equip.length ? eqBox('장비') : `<div class="f"><button type="button" class="mini" data-do="eqopen">${k === 'as' ? '보내거나 쓸 장비 적기' : '장비 적기'}</button></div>`}
    ${k === 'quote' ? '' : `<div class="f"><span class="lb">비용${k === 'supplies' ? '' : ' ' + opt}</span>${seg('cost', COST, F.cost)}</div>`}
    ${paid && k !== 'quote' ? `<div class="f"><label for="fAmt">금액 (원, 모르면 비워 두세요)</label><input id="fAmt" type="text" inputmode="numeric" data-f="amount" value="${esc(F.amount)}"></div>` : ''}
    ${who ? `<div class="f"><label for="fWho">${canSend() && F.sendBy === 'direct' ? '직배 담당' : '담당'}</label><select id="fWho" data-f="assignee">${staffOpts(F.assignee)}</select>${canSend() && F.sendBy === 'direct' ? '<small>일정은 배정받은 사람이 업무를 열어 적어요.</small>' : ''}</div>` : ''}`;
}
const eqBox = (label) => `<div class="f"><span class="lb">${label}${F.equip.length ? ' ' + F.equip.length + '가지' : ''}</span>${F.equip.map(eqRow).join('')}
      ${S.products.length ? `<div class="two eqf"><select data-eqf="eqCat" aria-label="장비 분류"><option value="">모든 분류</option>${S.cats.filter((c) => S.products.some((p) => p.category === c)).map((c) => `<option${c === F.eqCat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <input type="search" autocomplete="off" data-eqf="eqQ" placeholder="장비명, 모델명, 분류" aria-label="장비 찾기" value="${esc(F.eqQ)}"></div><div id="eqList" class="eql">${eqList()}</div>` : ''}
      <button type="button" class="link" data-do="addeq">목록에 없는 장비 직접 적기</button></div>`;

// 장비 고르기: 목록에서 체크하면 분류와 이름이 함께 들어간다
const EQ_MAX = 40;
function eqList() {
  if (!F.eqQ.trim() && !F.eqCat) return '<div class="none">분류를 고르거나 이름을 적으면 장비가 나와요.</div>';
  const l = findProducts(F.eqQ, EQ_MAX + 1, F.eqCat);
  return l.slice(0, EQ_MAX).map((p) => `<label class="eqi"><input type="checkbox" data-pick="${esc(p.id)}"${F.equip.some((e) => e.productId === String(p.id)) ? ' checked' : ''}><span><b>${esc(nameOf(p))}</b><small>${esc([p.category, p.model, p.maker, p.cond].filter(Boolean).join(' · '))}</small></span></label>`).join('')
    + (l.length > EQ_MAX ? '<div class="none">더 있어요. 이름을 더 적어 주세요.</div>' : '') || '<div class="none">맞는 장비가 없어요. 아래에서 직접 적을 수 있어요.</div>';
}
const eqRow = (r, i) => `<div class="eqr">${r.productId ? `<div class="n"><small>${esc(r.category || '기타')}</small><b>${esc(r.name)}</b></div>`
  : `<div class="n two"><select data-eq="${i}" data-k="category" aria-label="장비 분류"><option value="">분류</option>${[...new Set([...S.cats, ...(r.category ? [r.category] : [])])].map((c) => `<option${c === r.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select><input type="text" autocomplete="off" maxlength="80" data-eq="${i}" data-k="name" placeholder="장비 이름" aria-label="장비 이름" value="${esc(r.name)}"></div>`}
  <button type="button" class="x" data-do="deleq" data-i="${i}" aria-label="장비 빼기">×</button>
  <div class="${r.condition === 'used' ? 'two' : ''}"><select data-eq="${i}" data-k="condition" aria-label="신품 또는 중고"><option value="">상태</option>${Object.entries(COND).map(([k, v]) => `<option value="${k}"${r.condition === k ? ' selected' : ''}>${v}</option>`).join('')}</select>${r.condition === 'used' ? `<select data-eq="${i}" data-k="grade" aria-label="중고 등급 (선택)"><option value="">등급</option>${GRADES.map((g) => `<option${r.grade === g ? ' selected' : ''}>${g}</option>`).join('')}</select>` : ''}</div>
  <label class="q"><input type="text" inputmode="numeric" data-eq="${i}" data-k="qty" aria-label="대수" value="${esc(r.qty)}">대</label></div>`;

// 진행 중과 완료를 나눠 본다. 처음에는 늘 진행 중
function jobTabs(l, at) {
  const on = doneTab[at], d = l.filter(isDone), o = l.filter((j) => !isDone(j)), show = on ? d : o;
  const b = (v, name, n) => `<button type="button" data-do="jobtab" data-at="${at}" data-v="${v}" aria-pressed="${on === !!v}">${name} ${n}</button>`;
  return `<div class="seg" role="group" aria-label="업무 상태">${b('', '진행 중', o.length)}${b('1', '완료 업무', d.length)}</div>
    ${at === 'new' && !on && o.length ? '<div class="none">같은 일이면 새로 등록하지 말고 여기에 이어서 적어 주세요.</div>' : ''}<div class="jl">${show.map((j) => jobCard(j, at)).join('') || `<div class="none">${on ? '완료 업무가 없어요' : '진행 중인 업무가 없어요'}</div>`}</div>`;
}

export function drawNew() {
  const el = $('paneNew'); if (!el) return;
  const e = F.edit, j = e && cache.get(e.id), check = e && e.action === 'check', subs = subsOf(F.kind), ready = F.store || F.unknown;
  const busy = saving || F.photos.some((p) => p.busy), foot = (label) => `<div class="warn" data-pw${looksSecret(F.text) ? '' : ' hidden'}>${PW}</div>
      ${formErr ? `<div class="err" role="alert">${esc(formErr)}</div>` : ''}<button type="button" class="go" data-do="save"${busy ? ' disabled' : ''}>${saving ? '저장하는 중' : busy ? '사진 올리는 중' : label}</button>`;
  if (e && !check) {   // 등록 뒤 장비 바꾸기
    el.innerHTML = `<h2>장비 바꾸기</h2><div class="st"><div><b>${esc(j.storeName)}</b><small>${esc(titleOf(j))}</small></div></div>
      <div class="f pre">지금 장비: ${esc(equipText(j) || '적힌 장비가 없어요')}</div>${eqBox('바꿀 장비')}
      ${j.shippedAt || ['supplies', 'equip', 'quote'].includes(kindOf(j)) ? '' : `<div class="f"><span class="lb">보내는 방법${canShip(j) ? '' : ' (출고할 때만)'}</span>${seg('sendBy', SEND, F.sendBy)}</div>`}
      <div class="f"><label for="fText">까닭 (선택)</label><textarea id="fText" data-f="text" maxlength="2000" placeholder="예: 재고가 없어 다른 모델로 보냄">${esc(F.text)}</textarea></div>
      ${foot('바꾼 장비로 저장')}<button type="button" class="link" data-do="unedit">바꾸지 않고 돌아가기</button>`;
    return;
  }
  el.innerHTML = `${saved ? savedBox() : ''}<h2>${check ? 'AI가 등록한 업무 확인' : '새 업무 등록'}</h2>
    ${check ? `<div class="f pre">${esc((rootsOf(normThread(j))[0] || {}).text || '')}</div><div class="none">틀린 칸을 고치고 수량을 적은 뒤 확인을 눌러 주세요.</div>` : ''}
    ${seg('kind', BIGS, F.kind, 'big').replace(/<\/div>$/, check || !S.docs ? '$&' : '<button type="button" data-doc="new">전자결재</button>$&')}
    ${Object.keys(subs).length && F.kind !== 'supplies' ? `<div class="f"><span class="lb">세부 업무</span>${seg('sub', subs, F.sub)}</div>` : ''}
    ${F.kind === 'as' ? '<div class="none">무상, 유상, 고장으로 인한 장비 판매는 완료할 때 골라요.</div>' : F.kind === 'quote' ? '<div class="none">보냄, 만료, 계약까지 이 업무 하나로 이어 가요.</div>' : F.kind === 'stock' ? `<div class="none">${STAGES.join(' → ')} 순서로 진행해요.</div>` : ''}
    ${F.kind ? `<div class="f"><span class="lb">매장</span>
      ${F.store ? storeLine(F.store, 'unstore')
      : F.unknown ? `<div class="warn">매장은 나중에 확인해도 돼요. 들은 이름과 전화번호를 적어 주세요.</div>
        <div class="two" style="margin-top:8px"><input type="text" data-f="name" maxlength="100" placeholder="들은 매장 이름" aria-label="들은 매장 이름" value="${esc(F.name)}"><input type="tel" data-f="phone" maxlength="30" placeholder="전화번호" aria-label="전화번호" value="${esc(F.phone)}"></div>
        <button type="button" class="link" data-do="known">매장 찾아서 고르기</button>`
      : `${check && F.name ? `<div class="warn" style="margin:0 0 8px">글에 적힌 이름: ${esc(F.name)}</div>${nearBox()}` : ''}<div data-picker="new"></div>${check ? '' : '<button type="button" class="link" data-do="unknown">매장을 모르겠어요</button>'}${S.sitesOn ? ' <button type="button" class="link" style="margin-left:12px" data-do="newsite">새 매장 등록</button>' : ''}`}
    </div>` : F.kind ? '' : '<p class="none">업무를 고르고, 매장을 고르고, 적으면 대화방에 올라가고 work에 업무로 등록돼요.</p>'}
    ${!check && F.store && jobsOf ? jobsOf.err ? `<div class="err">${esc(jobsOf.err)}</div>` : !jobsOf.jobs ? '<div class="none">이 매장의 업무를 찾는 중이에요</div>'
      : jobsOf.jobs.length ? `<div class="f"><span class="lb">이 매장의 업무</span>${jobTabs(jobsOf.jobs, 'new')}</div>` : '' : ''}
    ${F.kind && (ready || check) ? `${formHtml()}
      ${F.unknown || check ? '' : `<div class="f"><span class="lb">전화한 분 (선택)</span><div class="two"><input type="text" data-f="contact" maxlength="40" placeholder="이름" aria-label="전화한 분 이름" value="${esc(F.contact)}"><input type="tel" data-f="phone" maxlength="30" placeholder="전화번호" aria-label="전화한 분 전화번호" value="${esc(F.phone)}"></div></div>`}
      <div class="f">${photoBtn('new')}${photoBox(F.photos, 'new')}</div>${foot(check ? '확인했어요' : '등록하기')}${check ? '<button type="button" class="link" data-do="unedit">나중에 확인하기</button>' : ''}` : ''}`;
  const p = el.querySelector('[data-picker]');
  if (p) picker(p, '상호, 주소, 대표자, 사업자번호', (s) => { F.store = s; formErr = ''; if (!check) loadJobsOf(s); drawNew(); });
}
const nearBox = () => { const l = nearStores(S.stores || [], F.name); return l.length ? `<div class="pk" style="margin:0 0 8px"><small>이 매장인가요? 없으면 아래에서 찾아 주세요.</small>${l.map((s) => `<button type="button" class="mini" data-do="near" data-id="${esc(s.id)}">${esc([s.name, s.address].filter(Boolean).join(' · '))}</button>`).join('')}</div>` : ''; };
const savedBox = () => `<div class="saved" role="status">${esc(saved.jobs[0].storeName)} ${esc(saved.jobs.map(titleOf).join(', '))} 등록했어요.${saved.old ? '<div class="warn">처음 눌렀을 때의 내용으로 이미 저장돼 있었어요. 그 뒤에 고친 내용은 이어서 적어 주세요.</div>' : ''}<div class="acts"><button type="button" class="mini" data-open="${esc(saved.jobs[0].id)}">업무 열기</button><button type="button" class="mini" data-do="copy">LINE에 붙일 글 복사</button></div></div>`;
export const jobsAt = (s) => api('?storeId=' + encodeURIComponent(s.id) + '&name=' + encodeURIComponent(s.name)).then((r) => { r.jobs.forEach((j) => cache.set(j.id, j)); return r.jobs; });

async function loadJobsOf(s) {
  const box = jobsOf = { id: s.id, jobs: null }; doneTab.new = false;
  try { const l = await jobsAt(s); if (jobsOf === box) box.jobs = l; } catch (e) { box.jobs = []; box.err = '이 매장의 지난 업무를 보지 못했어요. 등록은 할 수 있어요'; }
  if (jobsOf === box) calm('paneNew');
}
async function save() {
  if (saving) return;
  if (F.edit) return saveEdit();
  const body = { op: 'create', rid: F.rid, kind: F.kind, sub: F.sub, todo: F.todo, cost: F.cost, ...(F.msgId ? { msgId: F.msgId } : {}), store: F.store ? { id: F.store.id, name: F.store.name, address: F.store.address, bizNo: F.store.bizNo } : { name: F.name }, contactName: F.contact, contactPhone: F.phone, text: F.text, urgency: F.urgency, assignee: F.assignee, asEquip: F.asEquip, items: F.items, equip: F.equip, sendBy: F.sendBy, mode: F.cost, amount: F.amount, photos: photoKeys(F.photos), fromJobId: F.from };
  const now = JSON.stringify(body); F.sent = F.sent || now;
  saving = true; formErr = ''; drawNew();
  try {
    const r = await post(body);
    saved = { jobs: r.jobs, old: r.dup && F.sent !== now }; r.jobs.forEach(putJob); F = newForm(); jobsOf = null;
  } catch (e) { formErr = e.message; if (e.code) F.sent = ''; }
  saving = false; drawAll(); if (saved && !formErr) $('paneNew').scrollTop = 0;
}
/** 이미 등록한 업무를 고친다: AI 가 등록한 내용 확인, 장비 바꾸기 */
async function saveEdit() {
  const f = F, j = cache.get(f.edit.id), th = normThread(j), root = rootsOf(th).find((r) => !rootDone(th, r.threadId));
  const body = { op: 'act', rid: f.rid, jobId: j.id, action: f.edit.action, ...(root ? { rootId: root.threadId } : {}), text: f.text, equip: f.equip, sendBy: f.sendBy, photos: photoKeys(f.photos),
    ...(f.edit.action === 'check' ? { kind: f.kind, sub: f.sub, todo: f.todo, cost: f.cost, mode: f.cost, amount: f.amount, items: f.items, urgency: f.urgency, assignee: f.assignee, asEquip: f.asEquip, ...(f.store ? { store: { id: f.store.id, name: f.store.name, address: f.store.address, bizNo: f.store.bizNo } } : {}) } : {}) };
  saving = true; formErr = ''; drawNew();
  try {
    const r = await post(body); if (!hasRequest(r.job, f.rid)) throw new Error('저장을 확인하지 못했어요. 다시 눌러 주세요');
    putJob(r.job); setPend(pend().concat({ body, who: S.me.email, at: Date.now(), n: 0 })); F = newForm();
  } catch (e) { formErr = e.message; if (e.code === 'already_done') refresh(j.id); }
  saving = false; drawAll(); if (!formErr) hooks.go('job-' + j.id);
}
/** 다른 화면에서 등록 칸을 채워 연다 */
export function startNew(o) {
  F = { ...newForm(), ...o }; saved = null; open = null; formErr = ''; jobsOf = null;
  if (F.store && !F.edit) loadJobsOf(F.store);
  drawAll(); hooks.go('new'); $('paneNew').scrollTop = 0;
}
const storeOf = (j) => (j.storeId ? (S.stores || []).find((s) => s.id === j.storeId) || { id: j.storeId, name: j.storeName, address: j.address || '', bizNo: j.bizNo || '' } : null);
const eqCopy = (j) => (j.equipment || []).map((x) => ({ category: x.category || '', name: x.name || '', model: x.model || '', condition: x.condition || '', grade: x.grade || '', productId: x.productId || '', qty: x.qty === 0 ? '' : String(x.qty || 1) }));
/** 업무의 내용을 등록 칸으로 옮긴다 (다시 접수, 확인하기) */
function again(j) {
  const k = kindOf(j), old = k === 'equip';
  return { ...fromJob(j, old ? 'sale' : k), sub: j.sub || '', todo: old ? ['ship'] : [...todoOf(j)], cost: COST[costOf(j)] ? costOf(j) : '', amount: comma(j.amount || ''), urgency: j.asUrgency || '', asEquip: (j.asTargets || [])[0] || '', sendBy: SEND[j.sendBy] ? j.sendBy : '', equip: eqCopy(j),
    ...(k === 'supplies' && ITEM_BY[j.type] ? { items: [{ type: j.type, qty: comma(parseInt(j.supplyQty, 10) || ''), etcName: j.supplyEtcName || '' }] } : {}) };
}
const fromJob = (j, kind) => ({ kind, from: j.id, contact: j.contactName || '', phone: j.contactPhone || '', store: storeOf(j), ...(j.storeId ? {} : { unknown: true, name: j.storeName || '' }) });

// ── 매장 찾기 ──────────────────────────────────────────────────────────
export function drawFind() {
  const el = $('paneFind'); if (!el) return;
  const l = find.jobs || [];
  el.innerHTML = `<h2>매장 찾아 이어 처리</h2>${find.store ? storeLine(find.store, 'unfind') : '<div data-picker="find"></div>'}${siteBtn(find.store)}
    <div class="f"><span class="lb">${find.store ? '이 매장의 업무' : '최근 업무'}</span>${find.err ? `<div class="err">${esc(find.err)}</div>` : !find.jobs ? '<div class="none">찾는 중이에요</div>' : l.length ? jobTabs(l, 'find') : '<div class="none">아직 업무가 없어요</div>'}</div>`;
  const p = el.querySelector('[data-picker]');
  if (p) picker(p, '상호, 주소, 대표자, 사업자번호', (s) => { find = { store: s, jobs: null, err: '' }; doneTab.find = false; drawFind(); loadFind(); });
}
/** 고른 매장이 관제에 있으면 정보를 열고, 없으면 등록하게 한다 */
const siteBtn = (st) => { if (!S.sitesOn) return ''; const s = siteOf(st); return `<div class="acts"><button type="button" class="mini" data-do="${s ? 'site' : st ? 'addsite' : 'newsite'}">${s ? '매장 정보 보기·고치기' : st ? '이 매장을 관제에 등록' : '새 매장 등록'}</button></div>`; };
/** 글에 적힌 매장의 업무를 연다 (등록된 업무를 바꾸자는 글에서) */
export function findStore(s) { find = { store: s, jobs: null, err: '' }; doneTab.find = false; drawFind(); hooks.go('find'); loadFind(); }
export async function loadFind() {
  const box = find;
  try { const l = box.store ? await jobsAt(box.store) : (await api('?recent=1')).jobs.filter((j, i, a) => !isDone(j) || a.filter(isDone).indexOf(j) < 15); if (find !== box) return; l.forEach((j) => cache.set(j.id, j)); box.jobs = l; box.err = ''; } catch (e) { if (find !== box) return; box.err = e.message; }
  calm('paneFind');
}

// ── 업무 카드 ──────────────────────────────────────────────────────────
export const tags = (j) => { const done = isDone(j); const st = stageOf(j), lost = j.quoteOutcome === 'lost'; return `<span class="tag${done && !lost ? ' g' : quoteOver(j) ? ' y' : ''}">${done && !lost ? '✅ ' : ''}${esc(st)}</span>${!done && j.asUrgency === 'now' ? '<span class="tag r">장사 멈춤</span>' : ''}${missingOf(j).map((m) => `<span class="tag y">${esc(m)}</span>`).join('')}`; };
export function jobCard(j, at) {
  const th = normThread(j), roots = rootsOf(th), done = isDone(j), on = open && open.id === j.id && open.at === at, full = on || at === 'sheet', k = kindOf(j);
  const kids = th.filter((e) => e.parentId != null), show = full ? kids : kids.slice(-1);
  const pics = (e) => thumbs((e.attachments || []).filter((a) => a && a.kind === 'image' && a.key).map((a) => a.key));
  return `<article class="job${done ? ' done' : ''}"><div class="top"><span class="nm">${esc(j.storeName || '매장 확인 필요')}</span>${tags(j)}</div>
    <div class="wh">${esc([k === 'equip' ? '장비 출고' : titleOf(j), COST[costOf(j)], canShip(j) && SEND[j.sendBy], todoOf(j).length && '할 일 ' + todoOf(j).map((t) => TODO[t]).join(', '), k !== 'supplies' && whoOf(j) && '담당 ' + whoOf(j), planText(j) && '일정 ' + planText(j), quoteText(j), roots[0] && roots[0].ts, j.createdBy].filter(Boolean).join(' · '))}</div>
    ${equipText(j) && k !== 'equip' ? `<div class="wh">장비 ${esc(equipText(j))}</div>` : ''}${k === 'stock' && full ? `<div class="steps">${STAGES.map((x, i) => `<span${done || i < stageNo(j) ? ' class="g"' : i === stageNo(j) ? ' class="on"' : ''}>${esc(x)}</span>`).join('')}</div>` : ''}
    ${(full ? roots : roots.slice(0, 1)).map((r) => `<div class="tx">${esc(r.text || '')}</div>${full ? pics(r) : ''}`).join('') || `<div class="tx">${esc(j.asRequest || j.notes || '')}</div>`}
    ${full && j.contactPhone ? `<div class="wh">전화한 분 ${esc(j.contactName || '')} <a href="tel:${esc(String(j.contactPhone).replace(/[^\d+]/g, ''))}">${esc(j.contactPhone)}</a></div>` : ''}
    ${!full && roots.length > 1 ? `<div class="wh">요청 ${roots.length}개</div>` : ''}
    ${show.length ? `<div class="log">${show.map((e) => `<div${e.byStore ? ' class="bs"' : ''}><i>${esc(e.ts)} ${esc(e.author || '')}${e.ai ? ' · AI가 적음' : ''}</i>${esc(e.text || e.status)}${full ? pics(e) : ''}</div>`).join('')}</div>` : ''}
    ${needsCheck(j) ? `<div class="warn">AI가 글을 읽고 등록했어요. 매장, 업무 종류, 품목이 맞는지 보고 수량을 적어 주세요.<div class="acts"><button type="button" class="mini on" data-act="check" data-id="${esc(j.id)}">확인하기</button><button type="button" class="mini" data-act="drop" data-id="${esc(j.id)}" data-at="${at}">업무가 아니에요</button></div></div>` : ''}
    <div class="acts">${acts(j, at, on, done, k)}</div>${on ? actForm(j, k, th, roots) : ''}</article>`;
}
function acts(j, at, on, done, k) {
  const b = (m, t) => `<button type="button" class="mini" data-act="${m}" data-id="${esc(j.id)}" data-at="${at}"${on && open.mode === m ? ' aria-pressed="true"' : ''}>${t}</button>`;
  if (done) return b('again', '다시 접수');
  const ship = canShip(j), gear = k === 'equip' || k === 'sale';
  return [k === 'quote' && b('sent', j.quoteSentAt ? '다시 보냄' : '보냈어요'), k === 'quote' && S.links[j.sub || 'quote'] && `<a class="mini" href="${esc(S.links[j.sub || 'quote'])}#job=${encodeURIComponent(j.id)}"${isPhone ? '' : ' target="_blank" rel="noopener"'}>${j.sub === 'offer' ? '제안서' : '견적서'} ${j.quoteId ? '열기' : '만들기'}</a>`,
    b('done', k === 'quote' ? '계약·마감' : '완료'), b('more', '추가 작업'), b('note', '메모·사진'), k === 'stock' && stageNo(j) < STAGES.length - 1 && b('stage', STAGES[stageNo(j) + 1] + ' 단계로'),
    canAssign(j) && !(gear && j.shippedAt) && b('assign', (gear ? '직배 ' : '') + '담당 ' + (whoOf(j) ? '바꾸기' : '정하기')),
    isDirect(j) && !j.shippedAt && whoOf(j) === S.me.name && b('plan', j.scheduleDate ? '일정 바꾸기' : '일정 적기'), b('equip', equipText(j) ? '장비 바꾸기' : '장비 적기'),
    needsDeposit(j) && b('deposit', '입금 확인'), k === 'supplies' && !j.regPrepAt && b('prep', '발송 준비'),
    ship && !j.shippedAt && !j.regPrepAt && b('prep', '출고 준비'), ship && !j.shippedAt && b('ship', '출고했어요'),
    ship && j.shippedAt && !j.installOkAt && b('ask', j.installAskedAt ? '확인 링크 다시 만들기' : '설치 확인 요청'), on && b('close', '접기')].filter(Boolean).join('');
}
const SAVE = { sent: '보냄으로 저장', note: '메모 저장', more: '추가 작업 저장', stage: '다음 단계로', drop: '업무가 아니라고 닫기', assign: '담당 저장', plan: '일정 저장', deposit: '입금 확인했어요', prep: '준비로 바꾸기', ship: '출고로 저장', ask: '확인 링크 만들기', done: '완료로 저장' };
function actForm(j, k, th, roots) {
  const d = open.d, m = open.mode, ors = roots.filter((r) => !rootDone(th, r.threadId)), busy = open.busy || d.photos.some((p) => p.busy);
  const area = (ph) => `<div class="f"><textarea data-d="text" maxlength="2000" aria-label="${esc(ph)}" placeholder="${esc(ph)}">${esc(d.text || '')}</textarea></div>`;
  const s = (n, map) => `<div class="f"><div class="seg" role="group">${Object.entries(map).map(([v, t]) => `<button type="button" data-dset="${n}" data-v="${esc(v)}" aria-pressed="${d[n] === v}">${esc(t)}</button>`).join('')}</div></div>`;
  const date = `<input type="date" data-d="date" aria-label="날짜" max="${kstDay(Date.now())}" value="${esc(d.date)}">`;
  const pics = `<div class="f">${photoBtn('act', canShip(j) ? '설치 사진' : '사진')}${photoBox(d.photos, 'act')}</div>`;
  if (m === 'ask' && open.link) return askBox(j);
  let h = '';
  if (ors.length > 1 && m !== 'ask') h += `<div class="f"><label>어느 요청인가요?</label><select data-d="rootId" aria-label="어느 요청인가요?"><option value="">골라 주세요</option>${ors.map((r) => `<option value="${esc(r.threadId)}"${d.rootId === r.threadId ? ' selected' : ''}>${esc(String(r.text || '').slice(0, 60))}</option>`).join('')}</select></div>`;
  if (m === 'note') h += area(canShip(j) ? '예: 계산대에 설치하고 출력 확인' : '예: 부품 도착하면 다시 전화하기로 함') + pics;
  if (m === 'assign') h += `<div class="f"><select data-d="assignee" aria-label="담당">${staffOpts(d.assignee)}</select></div>`;
  if (m === 'deposit') h += '<div class="f">입금된 것을 확인했나요?</div>';
  if (m === 'prep') h += area('메모 (선택)');
  if (m === 'plan') h += `<div class="f two"><input type="date" data-d="date" aria-label="직배 날짜" min="${kstDay(Date.now())}" value="${esc(d.date)}"><input type="time" data-d="time" aria-label="직배 시각 (선택)" value="${esc(d.time)}"></div>` + area('메모 (선택). 예: 도착 30분 전에 전화');
  if (m === 'ship') h += s('sendBy', SEND) + `<div class="f">${date}</div>` + area('메모 (선택). 예: 송장 번호') + pics;
  if (m === 'ask') h += `<div class="f"><b>매장에 같이 있으면</b> 문자 없이 바로 확인받아요.<button type="button" class="go" style="margin-top:6px" data-do="askqr"${busy ? ' disabled' : ''}>QR 보여 주기</button></div><div class="f" style="margin-top:18px"><b>떨어져 있으면</b> 확인 링크를 만들어 보내요. 로그인 없이 열리고 14일 동안 쓸 수 있어요.</div>` + askTo(j) + (j.installAskedAt ? '<div class="warn">새로 만들면 앞에 보낸 링크는 못 쓰게 돼요.</div>' : '');
  if (m === 'sent') h += `<div class="f two"><label>보낸 날${date}</label><label>유효기간<input type="date" data-d="valid" min="${esc(d.date)}" value="${esc(d.valid)}"></label></div><div class="f"><input type="text" inputmode="numeric" data-d="amount" aria-label="금액" placeholder="금액 (원, 선택)" value="${esc(d.amount)}"></div>` + area('메모 (선택). 예: 카톡으로 사장님께 보냄') + pics;
  if (m === 'more') h += '<div class="f">아직 끝나지 않아 더 할 일을 적어요. 업무는 진행 중으로 남아요.</div>' + area('어떤 작업이 더 필요한가요? 예: 부품이 오면 다시 방문') + pics;
  if (m === 'stage') h += `<div class="f">${esc(STAGES[stageNo(j)])}을 마치고 ${esc(STAGES[stageNo(j) + 1])} 단계로 넘어가요.</div>` + area('메모 (선택)') + pics;
  if (m === 'drop') h += area('메모 (선택). 예: 이미 등록한 업무');
  if (m === 'done' && needsDeposit(j)) return '<div class="form"><div class="warn" style="margin:0">선불이라 입금을 먼저 확인해야 끝낼 수 있어요.</div></div>';
  if (m === 'done') {
    if (k === 'as') h += '<div class="f"><span class="lb">AS 결과</span></div>' + s('outcome', AS_OUT) + '<div class="f"><span class="lb">처리 방법 (선택)</span></div>' + s('how', same(AS_HOW));
    if (k === 'quote') h += '<div class="f"><span class="lb">어떻게 됐나요?</span></div>' + s('outcome', QUOTE_OUT);
    if (canShip(j) && !j.installOkAt) h += '<div class="warn">매장이 아직 설치 확인을 누르지 않았어요. 여기서 끝내면 "매장 확인 없이 완료"로 남아요.</div>';
    if (k === 'supplies') h += s('shipBy', { direct: '우리가 보냄', vendor: '용지 업체에 발송 요청' }) + (d.shipBy === 'direct' ? s('how', same(SHIP_HOW)) : '')
      + `<div class="f two">${date}<input type="text" inputmode="numeric" data-d="qty" aria-label="수량" placeholder="수량(${esc(j.supplyUnit || '개')})" value="${esc(d.qty)}"></div>`;
    h += area(k === 'stock' && stageNo(j) < STAGES.length - 1 ? '수금까지 가지 않고 끝내는 까닭' : k === 'quote' ? '메모 (선택). 예: 다른 업체로 정함' : '한 일 (비워 두어도 돼요)') + pics;
  }
  return `<div class="form">${h}<div class="warn" data-pw${looksSecret(d.text) ? '' : ' hidden'}>${PW}</div>${open.err ? `<div class="err" role="alert">${esc(open.err)}</div>` : ''}<button type="button" class="go" data-do="act"${busy ? ' disabled' : ''}>${open.busy ? '저장하는 중' : busy ? '사진 올리는 중' : SAVE[m]}</button></div>`;
}

// 설치 확인 링크 전하기: 직원 휴대폰의 문자 창을 채워서 열어 준다 (보내기는 직원이 누른다)
const askText = (j) => `안녕하세요, 담당 ${S.me.name}입니다.\n${j.storeName}에 설치한 장비(${equipText(j)})를 확인하시고 아래에서 "설치 확인" 버튼을 눌러 주세요.\n${open.link}`;
const digits = (s) => String(s || '').replace(/[^\d+]/g, '');
/** 받는 분: 매장에 적힌 담당자를 눌러 고르거나 번호를 적는다 */
function askTo(j) {
  const st = storeOf(j) || {}, ps = [...(st.people || [])]; if (j.contactPhone && !ps.some((p) => p.phone === j.contactPhone)) ps.unshift({ name: j.contactName, role: '', phone: j.contactPhone });
  return `<div class="f"><label for="askTo">전화받은 분 번호</label>${ps.length ? `<div class="seg">${ps.slice(0, 4).map((p) => `<button type="button" data-to="${esc(p.phone)}" aria-pressed="${open.d.to === p.phone}">${esc([p.name, p.role].filter(Boolean).join(' ') || p.phone)}</button>`).join('')}</div>` : ''}<input id="askTo" type="tel" data-d="to" maxlength="20" placeholder="010-0000-0000" value="${esc(open.d.to)}"><small>기록에 남아요.</small></div>`;
}
/** QR 그림. 주소를 밖으로 보내지 않게 이 화면에서 그린다 (talk/qrcode.js, 처음 쓸 때만 받는다) */
let qrLib = null;
function qrSvg(link) {
  if (!qrLib) return '<div class="qr">QR을 그리는 중이에요</div>';
  const q = qrLib(0, 'M'); q.addData(link); q.make();
  const n = q.getModuleCount(); let p = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) p += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<div class="qr"><svg viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="설치 확인 QR" shape-rendering="crispEdges"><path d="${p}"/></svg></div>`;
}
async function showQr(o) {
  o.qr = true; drawAll();
  if (!qrLib) try { qrLib = (await import('./qrcode.js')).default; } catch (_) { o.qr = false; o.err = 'QR을 그리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요'; }
  drawAll();
  const el = document.querySelector('.qr'); if (el) el.scrollIntoView({ block: 'center' });
}
function askBox(j) {
  if (j.installOkAt) return `<div class="form"><b>✅ 설치 확인을 받았어요</b><div class="f">${esc(j.installOkBy || '')} 님이 확인했어요.</div></div>`;
  if (open.qr) return `<div class="form"><b>매장 분 휴대폰 카메라로 찍어 주세요</b>${qrSvg(open.link)}
    <div class="wh">열린 화면에서 성함과 직책을 적고 "설치 확인"을 누르면 잠시 뒤 여기에 나와요.</div>
    <div class="acts"><a class="mini" href="${esc(open.link)}" target="_blank" rel="noopener">이 기기에서 확인받기</a><button type="button" class="mini" data-do="qrlink">링크로 보내기</button></div></div>`;
  const to = digits(open.d.to), sms = 'sms:' + to + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(askText(j));
  return `<div class="form"><b>확인 링크를 만들었어요${to ? '. 받는 분 ' + esc(open.d.to) : ''}</b>
    <div class="f pre">${esc(askText(j))}</div>
    <div class="acts">${isPhone && to ? `<a class="mini on" id="askSms" href="${esc(sms)}">문자로 보내기</a>` : ''}${navigator.share ? '<button type="button" class="mini" data-do="share">카톡으로 보내기</button>' : ''}<button type="button" class="mini" data-do="copyask">글 복사</button><button type="button" class="mini" data-do="qr">QR 보여 주기</button><a class="mini" href="${esc(open.link)}" target="_blank" rel="noopener">이 화면에서 바로 확인받기</a></div>
    <div class="wh" style="margin-top:6px">${isPhone ? (to ? '' : '문자로 보내려면 번호를 적고 링크를 다시 만들어 주세요. ') : '문자는 휴대폰 메신저에서 보내면 편해요. '}문자가 안 간다고 하면 글을 카톡으로 보내거나(친구만 돼요), 매장에서 QR로 확인받아 주세요.</div>${open.err ? `<div class="err" role="alert">${esc(open.err)}</div>` : ''}</div>`;
}

const askForm = (j, at) => ({ id: j.id, at, mode: 'ask', rid: rid(), err: '', busy: false, link: '', d: { text: '', rootId: '', to: j.contactPhone || '', photos: [] } });
async function doAct(qr) {
  const o = open, j = o && cache.get(o.id); if (!j || o.busy) return;
  const { photos, ...d } = o.d, ask = o.mode === 'ask', body = ask ? { op: 'confirm', rid: o.rid, jobId: j.id, ...(qr ? { qr: true } : { to: o.d.to }) } : { op: 'act', rid: o.rid, jobId: j.id, action: o.mode, ...d, photos: photoKeys(photos) };
  if (!body.rootId) delete body.rootId; if (!ask) delete body.to;
  o.busy = true; o.err = ''; drawAll();
  try {
    const r = await post(body);
    if (!hasRequest(r.job, o.rid)) throw new Error('저장을 확인하지 못했어요. 다시 눌러 주세요');
    putJob(r.job); o.busy = false;
    if (ask) { o.link = r.url; if (qr) { o.d.to = ''; showQr(o); } } else { setPend(pend().concat({ body, who: S.me.email, at: Date.now(), n: 0 })); if (open === o) open = o.mode === 'ship' ? askForm(r.job, o.at) : null; }   // 출고를 적으면 바로 매장 확인받기로 이어진다
  } catch (e) {
    o.busy = false; o.err = e.message; if (e.code === 'again') o.rid = rid();
    if (['already_done', 'root_closed', 'deleted'].includes(e.code)) refresh(j.id);
  }
  drawAll();
}
async function refresh(id) { try { putJob((await api('?job=' + encodeURIComponent(id))).job); drawAll(); } catch (_) {} }

// ── 업무 창 (대화방에서 누르면 열림) ─────────────────────────────────────
let sheetId = '';
export async function openJob(id) {
  sheetId = id; const dlg = $('job'); drawSheet(); showDlg(dlg);
  try { putJob((await api('?job=' + encodeURIComponent(id))).job); calm('sheet'); hooks.changed(); } catch (e) { if (!cache.get(id)) $('sheet').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
function drawSheet() { if (!sheetId) return; const j = cache.get(sheetId); $('sheet').innerHTML = j ? jobCard(j, 'sheet') : '<div class="none">여는 중이에요</div>'; }
export function closeJob() { const d = $('job'); if (d.open) d.close(); }

// ── 누르기·적기 ────────────────────────────────────────────────────────
const listOf = (name) => (name === 'new' ? F.photos : open && open.d.photos);
export async function copy(b, t) { const old = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = '복사했어요'; } catch (_) { b.textContent = '복사하지 못했어요'; } setTimeout(() => { b.textContent = old; }, 1500); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const { set, tog, dset, v, act, id, at, unph, to } = b.dataset, go = b.dataset.do, i = Number(b.dataset.i);
  if (unph === 'new' || unph === 'act') { listOf(unph).splice(i, 1); drawAll(); return; }
  if (set) { F[set] = set !== 'kind' && F[set] === v ? '' : v; formErr = ''; if (set === 'kind') { saved = null; F.sub = ''; if (v === 'sale' && !F.todo.length) F.todo = ['ship']; } drawNew(); return; }
  if (tog) { const i = F[tog].indexOf(v); if (i >= 0) F[tog].splice(i, 1); else F[tog].push(v); if (!canSend()) F.sendBy = ''; formErr = ''; drawNew(); return; }
  if (dset) { open.d[dset] = open.d[dset] === v && dset === 'how' ? '' : v; if (dset === 'shipBy') open.d.how = ''; open.err = ''; drawAll(); return; }
  if (to) { open.d.to = to; drawAll(); return; }
  if (act) {
    const j = cache.get(id); if (!j) return;
    if (act === 'close') open = null;
    else if (act === 'equip') { closeJob(); startNew({ edit: { id, action: 'equip' }, equip: eqCopy(j), sendBy: SEND[j.sendBy] ? j.sendBy : '' }); return; }
    else if (act === 'check') { closeJob(); startNew({ ...again(j), text: j.asRequest || j.supplyMemo || j.notes || '', assignee: whoOf(j), edit: { id, action: 'check' }, unknown: false }); return; } else if (act === 'again') {
      closeJob(); startNew(again(j)); return;
    } else open = { id, at, mode: act, rid: rid(), err: '', busy: false, link: '', d: { text: '', rootId: '', assignee: whoOf(j), outcome: '', how: '', shipBy: '', sendBy: SEND[j.sendBy] ? j.sendBy : '', time: j.scheduleTime || '', date: act === 'plan' ? j.scheduleDate || '' : kstDay(Date.now()), qty: comma(parseInt(j.supplyQty, 10) || ''), to: j.contactPhone || '', valid: j.quoteValid >= kstDay(Date.now()) ? j.quoteValid : validFrom(kstDay(Date.now())), amount: comma(j.quoteAmount || ''), photos: [] } };
    drawAll(); return;
  }
  if (go === 'save') save(); else if (go === 'act') doAct(); else if (go === 'askqr') doAct(true); else if (go === 'qr') { open.err = ''; showQr(open); } else if (go === 'qrlink') { open.qr = false; drawAll(); }
  else if (go === 'unstore') { F.store = null; jobsOf = null; drawNew(); $('paneNew').querySelector('[data-picker] input').focus(); }
  else if (go === 'jobtab') { doneTab[at] = !!v; if (open && open.at === at) open = null; (at === 'new' ? drawNew : drawFind)(); }
  else if (go === 'unknown') { F.unknown = true; drawNew(); } else if (go === 'known') { F.unknown = false; drawNew(); }
  else if (go === 'newsite') openSite(b.closest('#paneNew') ? { pick: (s) => { F.store = s; F.unknown = false; formErr = ''; if (!F.edit) loadJobsOf(s); drawNew(); } } : {});
  else if (go === 'site') openSite({ id: siteOf(find.store).id });
  else if (go === 'addsite') { const s = find.store, biz = bizOk(s.bizNo); openSite({ pick: findStore, workId: s.id, biz, ...(biz ? {} : { step: 'form', f: { biz_name: s.name, address: s.address, owner_name: s.ceo } }) }); }
  else if (go === 'near') { F.store = (S.stores || []).find((s) => String(s.id) === b.dataset.id) || null; formErr = ''; drawNew(); }
  else if (go === 'unfind') { find = { store: null, jobs: null, err: '' }; doneTab.find = false; drawFind(); loadFind(); $('paneFind').querySelector('input').focus(); }
  else if (go === 'additem') { if (F.items.length < 10) F.items.push({ type: ITEMS[0].type, qty: '', etcName: '' }); drawNew(); }
  else if (go === 'delitem') { F.items.splice(i, 1); drawNew(); }
  else if (go === 'addeq') { if (F.equip.length < 20) F.equip.push({ category: F.eqCat, name: F.eqQ.trim().slice(0, 80), condition: '', qty: '1' }); drawNew(); }
  else if (go === 'deleq') { F.equip.splice(i, 1); drawNew(); }
  else if (go === 'eqopen') { F.eqOpen = true; drawNew(); } else if (go === 'unedit') { const id = F.edit.id; F = newForm(); drawNew(); hooks.go('job-' + id); }
  else if (go === 'copy') copy(b, saved.jobs.map(lineText).join('\n\n'));
  else if (go === 'copyask') copy(b, askText(cache.get(open.id)));
  else if (go === 'share') navigator.share({ text: askText(cache.get(open.id)) }).catch(() => {});
});
document.addEventListener('input', (e) => {
  const t = e.target, { f, item, eq, k, d } = t.dataset;
  if (t.type === 'file') return;
  if ((k === 'qty' || d === 'qty' || d === 'amount' || f === 'amount') && t.value !== comma(t.value)) t.value = comma(t.value);
  const pw = (box) => { const w = box && box.querySelector('[data-pw]'); if (w) w.hidden = !looksSecret(t.value); };
  if (f) { F[f] = t.value; if (f === 'text') pw($('paneNew')); }
  if (item !== undefined) { F.items[item][k] = t.value; if (k === 'type') drawNew(); }
  if (eq !== undefined) {
    F.equip[eq][k] = t.value;
    if (k === 'condition') { const top = $('eqList') ? $('eqList').scrollTop : 0; drawNew(); if ($('eqList')) $('eqList').scrollTop = top; }   // 중고일 때만 등급 칸이 나온다
  }
  if (t.dataset.eqf) { F[t.dataset.eqf] = t.value; $('eqList').innerHTML = eqList(); }
  if (f === 'asEquip') suggest(t);
  if (d && open) { open.d[d] = t.value; if (d === 'date' && open.mode === 'sent' && t.value) { open.d.valid = validFrom(t.value); const v = t.closest('.form').querySelector('[data-d=valid]'); v.min = t.value; v.value = open.d.valid; } if (d === 'text') pw(t.closest('.form')); }
});
// A/S 의 장비 칸: 적으면 상품 목록에서 골라 넣을 수 있다. 목록에 없으면 적은 그대로 둔다
export const eqOf = (p) => ({ category: p.category, name: nameOf(p), model: p.model || '', productId: String(p.id), condition: { 신품: 'new', 중고: 'used' }[p.cond] || '' });
const nameOf = (p) => [p.name, p.spec].filter(Boolean).join(' ').slice(0, 80);
function suggest(t) {
  const ul = t.nextElementSibling, l = findProducts(t.value); if (!ul) return;
  ul.innerHTML = l.map((p) => `<li data-pid="${esc(p.id)}">${p.photo && /^\/api\//.test(p.photo.url || '') ? `<img src="${esc(p.photo.url)}" alt="" loading="lazy">` : ''}<span><b>${esc(p.name)}</b><small>${esc([p.spec, p.cond, p.category].filter(Boolean).join(' · '))}</small></span></li>`).join('');
  ul.hidden = !l.length;
}
document.addEventListener('focusout', (e) => { const u = e.target.nextElementSibling; if (u && u.matches('.ac input ~ ul') && !e.target.getAttribute('role')) setTimeout(() => { u.hidden = true; }, 150); });
document.addEventListener('mousedown', (e) => { if (e.target.closest('[data-pid]')) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const li = e.target.closest('[data-pid]'), p = li && S.products.find((x) => String(x.id) === li.dataset.pid); if (!p) return;
  F.asEquip = p.name.slice(0, 60); drawNew();
});
document.addEventListener('change', (e) => {
  const pick = e.target.dataset.pick;
  if (pick) {
    const p = S.products.find((x) => String(x.id) === pick), i = F.equip.findIndex((x) => x.productId === pick), top = $('eqList').scrollTop;
    if (i >= 0) F.equip.splice(i, 1);
    else if (p && F.equip.length < 20) F.equip.push({ ...eqOf(p), qty: '1' });
    formErr = ''; drawNew(); $('eqList').scrollTop = top; return;
  }
  const n = e.target.dataset.ph; if (n !== 'new' && n !== 'act') return;
  addPhotos(e.target.files, listOf(n), drawAll); e.target.value = '';
});
