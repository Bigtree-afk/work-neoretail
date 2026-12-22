/**
 * 📝 업무 등록 창 화면 (2026-12-23) — 규칙은 reg-core.js, 저장은 /api/reg
 *
 * 기존 화면(index.html, m/)과 브라우저 저장을 나눠 쓰지 않는다.
 *   ns_jobs / ns_stores 와 그 ETag 를 여기서 건드리면, 같은 PC 에 열린 work 탭이
 *   "바뀐 게 없음"(304)을 받아 새 업무를 놓친다. 이 창이 쓰는 이름은 모두 nsreg 로 시작한다.
 */
import {
  AS_HOW, ITEMS, ITEM_BY, KINDS, MODES, SHIP_HOW, URGENCY, hasRequest, isDone, jobSort, kindOf, kstDay, lineText,
  looksSecret, missingOf, needsDeposit, normThread, rootDone, rootsOf, searchStores, stageOf, titleOf, whoOf,
} from './reg-core.js?v=2026-12-23-reg';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => { const a = crypto.getRandomValues(new Uint8Array(10)); return Date.now().toString(36) + [...a].map((b) => (b % 36).toString(36)).join(''); };
const comma = (v) => { const d = String(v || '').replace(/\D/g, ''); return d ? Number(d).toLocaleString('ko-KR') : ''; };

let me = null, staff = [], stores = null, storesErr = '';
let feed = [], feedTag = '';
const newForm = () => ({ kind: '', store: null, unknown: false, name: '', phone: '', contact: '', text: '', urgency: '', assignee: '', items: [{ type: ITEMS[0].type, qty: '', etcName: '' }], mode: '', amount: '', rid: rid(), from: '' });
let F = newForm(), jobsOf = null, saved = null, saving = false, formErr = '';
let find = { store: null, jobs: null, err: '' };
let open = null;   // 펼친 업무 { id, mode, d(입력값), rid, err, busy, at }

// ── 서버 ───────────────────────────────────────────────────────────────
class LoginNeeded extends Error {}
async function api(path, init) {
  let res;
  try { res = await fetch('/api/reg' + path, { credentials: 'same-origin', cache: 'no-store', ...init }); } catch (_) { throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요'); }
  if (res.status === 304) return null;
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { showLogin(); throw new LoginNeeded('다시 로그인해 주세요. 적은 내용은 남아 있어요'); }
  if (!res.ok) { const e = new Error(j.message || '저장하지 못했어요. 다시 눌러 주세요'); e.code = j.error; throw e; }
  j._etag = res.headers.get('etag') || '';
  return j;
}
const post = (b) => api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

/** 매장 목록: 기존 /api/stores 를 그대로 받고, 찾는 데 필요한 칸만 이 창 전용 캐시에 둔다 */
async function loadStores() {
  const KEY = '/nsreg/stores'; let box = null, tag = '';
  try {
    box = await caches.open('nsreg-stores');
    const hit = await box.match(KEY);
    if (hit) { tag = hit.headers.get('x-tag') || ''; stores = await hit.json(); refreshSearch(); }
  } catch (_) { box = null; }
  try {
    const res = await fetch('/api/stores', { credentials: 'same-origin', cache: 'no-store', headers: tag && stores ? { 'if-none-match': tag } : {} });
    if (res.status === 304) return;
    if (!res.ok) throw new Error(String(res.status));
    const d = await res.json(), gone = new Set((d.deleted || []).map((x) => String((x && x.id) || x)));
    stores = (d.stores || []).filter((s) => s && s.id && !gone.has(String(s.id))).map((s) => ({
      id: String(s.id), name: s.name || s.storeName || '', address: s.address || s.addr || '', bizNo: s.bizNo || s.biz || s.bizno || '',
      ceo: s.ceo || s.ceoName || '', code: s.code || '', aliases: Array.isArray(s.aliases) ? s.aliases : [],
    }));
    storesErr = '';
    if (box) box.put(KEY, new Response(JSON.stringify(stores), { headers: { 'content-type': 'application/json', 'x-tag': res.headers.get('etag') || '' } })).catch(() => {});
  } catch (_) { if (!stores) storesErr = '매장 목록을 받지 못했어요. 새로고침해 주세요'; }
  refreshSearch();
}

// ── 저장이 남아 있는지 다시 보기 ────────────────────────────────────────
//   work 화면은 업무 하나를 통째로 저장한다. 옛 내용을 들고 있던 화면이 바로 뒤에 저장하면 방금 붙인 기록이
//   사라질 수 있어, 1분과 2분 30초 뒤에 같은 요청 번호로 한 번 더 보낸다 (남아 있으면 서버는 아무것도 안 한다).
const PEND = 'nsreg_pending', AGAIN = [60e3, 150e3];
const pend = () => { try { return JSON.parse(localStorage.getItem(PEND) || '[]'); } catch (_) { return []; } };
const setPend = (l) => { try { localStorage.setItem(PEND, JSON.stringify(l.slice(-50))); } catch (_) {} };
function keep(body) { setPend(pend().concat({ body, who: me.email, at: Date.now(), n: 0 })); }
async function recheck() {
  if (!me) return;
  for (const p of pend()) {
    if (p.who !== me.email || Date.now() - p.at > 864e5) { drop(p); continue; }
    if (Date.now() - p.at < AGAIN[p.n]) continue;
    try { await post(p.body); } catch (e) { if (!e.code) continue; }   // 연결 문제면 다음에 다시, 서버가 거절했으면 끝
    if (p.n + 1 >= AGAIN.length) drop(p); else setPend(pend().map((x) => (x.body.rid === p.body.rid ? { ...x, n: x.n + 1 } : x)));
  }
}
const drop = (p) => setPend(pend().filter((x) => x.body.rid !== p.body.rid));

// ── 매장 고르기 칸 (등록·이어 처리 공용) ─────────────────────────────────
function picker(host, ph, onPick) {
  host.innerHTML = `<div class="ac"><input type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-label="${esc(ph)}" placeholder="${esc(ph)}"><ul role="listbox" hidden></ul></div>`;
  const inp = host.querySelector('input'), ul = host.querySelector('ul'); let list = [], cur = -1;
  const show = () => {
    const q = inp.value.trim();
    list = q && stores ? searchStores(stores, q, 12) : []; cur = list.length ? 0 : -1;
    ul.innerHTML = list.map((s, i) => `<li role="option" data-i="${i}" aria-selected="${i === cur}"><b>${esc(s.name)}</b><small>${esc([s.address, s.ceo].filter(Boolean).join(' · '))}</small></li>`).join('')
      || (q ? `<li data-i="-1">${stores ? '맞는 매장이 없어요. 지역이나 대표자 이름으로도 찾아보세요' : esc(storesErr || '매장 목록을 받는 중이에요')}</li>` : '');
    ul.hidden = !q; inp.setAttribute('aria-expanded', String(!!q));
  };
  const choose = (i) => { if (list[i]) { ul.hidden = true; onPick(list[i]); } };
  inp.addEventListener('input', show); inp.addEventListener('focus', show);
  inp.addEventListener('blur', () => setTimeout(() => { ul.hidden = true; }, 150));
  inp.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!list.length) return;
      cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      [...ul.children].forEach((li, i) => { li.setAttribute('aria-selected', String(i === cur)); if (i === cur) li.scrollIntoView({ block: 'nearest' }); });
    } else if (e.key === 'Enter') { e.preventDefault(); choose(cur); } else if (e.key === 'Escape') ul.hidden = true;
  });
  // PC 는 mousedown (blur 보다 먼저), 휴대폰은 click (목록을 밀어 넘길 때 잘못 골라지지 않게)
  ul.addEventListener('mousedown', (e) => { e.preventDefault(); });
  ul.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) choose(Number(li.dataset.i)); });
  host._show = () => { if (document.activeElement === inp) show(); };
}
const refreshSearch = () => document.querySelectorAll('[data-picker]').forEach((h) => h._show && h._show());

// ── 1) 등록 ────────────────────────────────────────────────────────────
const seg = (name, map, val, cls) => `<div class="seg ${cls || ''}" role="group">${Object.entries(map).map(([k, v]) => `<button type="button" data-set="${name}" data-v="${esc(k)}" aria-pressed="${val === k}">${esc(v)}</button>`).join('')}</div>`;
const same = (a) => Object.fromEntries(a.map((x) => [x, x]));
const staffOpts = (v) => '<option value="">미정</option>' + staff.map((n) => `<option${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('');

function drawNew() {
  const el = $('paneNew'), as = F.kind === 'as';
  const openJobs = (jobsOf && jobsOf.jobs || []).filter((j) => !isDone(j));
  el.innerHTML = `${saved ? savedBox() : ''}<div class="box"><h2>새 업무 등록</h2>
    ${seg('kind', KINDS, F.kind, 'big')}
    ${F.kind ? `<div class="f"><span class="lb">매장</span>
      ${F.store ? `<div class="st"><div><b>${esc(F.store.name)}</b><small>${esc([F.store.address, F.store.ceo].filter(Boolean).join(' · '))}</small></div><button type="button" class="mini" data-do="unstore">바꾸기</button></div>`
      : F.unknown ? `<div class="warn">매장은 나중에 확인해도 돼요. 들은 이름과 전화번호를 적어 주세요.</div>
        <div class="two" style="margin-top:8px"><input type="text" data-f="name" maxlength="100" placeholder="들은 매장 이름" aria-label="들은 매장 이름" value="${esc(F.name)}"><input type="tel" data-f="phone" maxlength="30" placeholder="전화번호" aria-label="전화번호" value="${esc(F.phone)}"></div>
        <button type="button" class="link" data-do="known">매장 찾아서 고르기</button>`
      : `<div data-picker="new"></div><button type="button" class="link" data-do="unknown">매장을 모르겠어요</button>`}
    </div>` : ''}
    ${F.store && jobsOf ? jobsOf.err ? `<div class="err">${esc(jobsOf.err)}</div>` : !jobsOf.jobs ? '<div class="none">이 매장의 업무를 찾는 중이에요</div>'
      : openJobs.length ? `<div class="f"><span class="lb">이 매장에 아직 안 끝난 업무 ${openJobs.length}건. 같은 일이면 여기에 이어서 적어 주세요.</span>${openJobs.map((j) => jobCard(j, 'new')).join('')}</div>` : '' : ''}
    ${F.kind && (F.store || F.unknown) ? `${as ? `
      <div class="f"><label for="fText">증상</label><textarea id="fText" data-f="text" maxlength="2000" placeholder="예: 영수증이 안 나와요. 전원은 켜져 있어요">${esc(F.text)}</textarea></div>
      <div class="f"><span class="lb">급한 정도</span>${seg('urgency', URGENCY, F.urgency)}</div>
      <div class="f"><label for="fWho">담당</label><select id="fWho" data-f="assignee">${staffOpts(F.assignee)}</select></div>` : `
      <div class="f"><span class="lb">품목과 수량</span>${F.items.map((r, i) => `<div class="row"><select data-item="${i}" data-k="type" aria-label="품목">${ITEMS.map((x) => `<option value="${esc(x.type)}"${x.type === r.type ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
        <input type="text" inputmode="numeric" data-item="${i}" data-k="qty" placeholder="${esc(ITEM_BY[r.type].unit)}" aria-label="수량(${esc(ITEM_BY[r.type].unit)})" value="${esc(r.qty)}">
        <button type="button" class="x" data-do="delitem" data-i="${i}" aria-label="품목 빼기"${F.items.length < 2 ? ' disabled' : ''}>×</button>
        ${r.type === '소모품/기타' ? `<input class="etc" type="text" maxlength="60" data-item="${i}" data-k="etcName" placeholder="품목 이름" aria-label="품목 이름" value="${esc(r.etcName)}">` : ''}</div>`).join('')}
        <button type="button" class="link" data-do="additem">품목 더하기</button></div>
      <div class="f"><span class="lb">비용</span>${seg('mode', MODES, F.mode)}</div>
      ${F.mode === 'prepaid' || F.mode === 'postpaid' ? `<div class="f"><label for="fAmt">금액 (원, 모르면 비워 두세요)</label><input id="fAmt" type="text" inputmode="numeric" data-f="amount" value="${esc(F.amount)}"></div>` : ''}
      <div class="f"><label for="fText">메모</label><textarea id="fText" data-f="text" maxlength="2000" placeholder="예: 후문으로 보내 주세요">${esc(F.text)}</textarea></div>`}
      ${F.unknown ? '' : `<div class="f"><span class="lb">전화한 분 (선택)</span><div class="two"><input type="text" data-f="contact" maxlength="40" placeholder="이름" aria-label="전화한 분 이름" value="${esc(F.contact)}"><input type="tel" data-f="phone" maxlength="30" placeholder="전화번호" aria-label="전화한 분 전화번호" value="${esc(F.phone)}"></div></div>`}
      <div class="warn" id="pwWarn"${looksSecret(F.text) ? '' : ' hidden'}>비밀번호가 들어 있는 것 같아요. 모두가 보는 기록이니 지워 주세요.</div>
      ${formErr ? `<div class="err" role="alert">${esc(formErr)}</div>` : ''}
      <button type="button" class="go" data-do="save"${saving ? ' disabled' : ''}>${saving ? '저장하는 중' : '등록하기'}</button>` : ''}
  </div>`;
  const p = el.querySelector('[data-picker]');
  if (p) picker(p, '상호, 주소, 대표자, 사업자번호', (s) => { F.store = s; formErr = ''; loadJobsOf(s); drawNew(); });
}
const savedBox = () => `<div class="saved" role="status">${esc(saved.jobs[0].storeName)} ${esc(saved.jobs.map(titleOf).join(', '))} 등록했어요.${saved.old ? '<div class="warn">처음 눌렀을 때의 내용으로 이미 저장돼 있었어요. 그 뒤에 고친 내용은 이어서 적어 주세요.</div>' : ''}<div class="acts"><button type="button" class="mini" data-do="copy" data-id="${esc(saved.jobs[0].id)}">LINE에 붙일 글 복사</button></div></div>`;

async function loadJobsOf(s) {
  jobsOf = { id: s.id, jobs: null };
  try { const r = await api('?storeId=' + encodeURIComponent(s.id) + '&name=' + encodeURIComponent(s.name)); if (jobsOf && jobsOf.id === s.id) jobsOf = { id: s.id, jobs: r.jobs }; } catch (e) { if (jobsOf && jobsOf.id === s.id) jobsOf = { id: s.id, jobs: [], err: '이 매장의 지난 업무를 보지 못했어요. 등록은 할 수 있어요' }; }
  if (F.store && F.store.id === s.id && !typing('paneNew')) calm(drawNew);
  else if (F.store && F.store.id === s.id) later = true;
}
// 누르고 있는 동안 다시 그리면 그 누름이 사라진다 → 손을 뗀 뒤에 그린다
let down = false, waiting = [];
addEventListener('pointerdown', () => { down = true; }, true);
for (const x of ['pointerup', 'pointercancel']) addEventListener(x, () => { down = false; const l = waiting; waiting = []; setTimeout(() => l.forEach((f) => f()), 60); }, true);
const calm = (f) => { if (!down) f(); else if (!waiting.includes(f)) waiting.push(f); };
let later = false;   // 글을 쓰는 중에는 다시 그리지 않고, 칸을 벗어나면 그린다
const typing = (pane) => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $(pane).contains(a)); };

async function save() {
  if (saving) return;
  const body = { op: 'create', rid: F.rid, kind: F.kind, store: F.store ? { id: F.store.id, name: F.store.name, address: F.store.address, bizNo: F.store.bizNo } : { name: F.name }, contactName: F.contact, contactPhone: F.phone, text: F.text, urgency: F.urgency, assignee: F.assignee, items: F.items, mode: F.mode, amount: F.amount, fromJobId: F.from };
  const now = JSON.stringify(body); F.sent = F.sent || now;
  saving = true; formErr = ''; drawNew();
  try {
    const r = await post(body);
    saved = { jobs: r.jobs, old: r.dup && F.sent !== now }; r.jobs.forEach(putJob); F = newForm(); jobsOf = null; feedTag = '';
  } catch (e) { formErr = e.message; if (e.code) F.sent = ''; }
  saving = false; drawAll(); if (saved && !formErr) window.scrollTo({ top: 0 });
}

// ── 2) 이어 처리 ────────────────────────────────────────────────────────
function drawFind() {
  const el = $('paneFind');
  el.innerHTML = `<div class="box"><h2>매장 찾아 이어 처리</h2>
    ${find.store ? `<div class="st"><div><b>${esc(find.store.name)}</b><small>${esc([find.store.address, find.store.ceo].filter(Boolean).join(' · '))}</small></div><button type="button" class="mini" data-do="unfind">다른 매장</button></div>
      <div class="f">${find.err ? `<div class="err">${esc(find.err)}</div>` : !find.jobs ? '<div class="none">찾는 중이에요</div>' : find.jobs.map((j) => jobCard(j, 'find')).join('') || '<div class="none">이 매장의 A/S와 용지·라벨 업무가 없어요</div>'}</div>`
    : '<div data-picker="find"></div>'}</div>`;
  const p = el.querySelector('[data-picker]');
  if (p) picker(p, '상호, 주소, 대표자, 사업자번호', (s) => { find = { store: s, jobs: null, err: '' }; drawFind(); loadFind(); });
}
async function loadFind() {
  const s = find.store; if (!s) return;
  try { const r = await api('?storeId=' + encodeURIComponent(s.id) + '&name=' + encodeURIComponent(s.name)); if (find.store !== s) return; find.jobs = r.jobs; find.err = ''; } catch (e) { if (find.store !== s) return; find.err = e.message; }
  if (!typing('paneFind')) calm(drawFind);
}

// ── 3) 최근 업무 ────────────────────────────────────────────────────────
function drawFeed() {
  const o = feed.filter((j) => !isDone(j)), d = feed.filter(isDone).slice(0, 15);
  $('paneFeed').innerHTML = `<div class="box"><h2>최근 업무 <span class="tag">안 끝남 ${o.length}</span></h2>${o.concat(d).map((j) => jobCard(j, 'feed')).join('') || '<div class="none">최근에 등록된 업무가 없어요</div>'}</div>`;
}
async function pollFeed() {
  if (!me || document.hidden) return;
  try {
    const r = await api('?feed=1', feedTag ? { headers: { 'if-none-match': feedTag } } : {});
    if (!r) return;
    feed = r.jobs; feedTag = r._etag;
    if (!typing('paneFeed')) calm(drawFeed);
  } catch (_) {}
}

/** 서버가 돌려준 업무로 세 목록을 모두 맞춘다 */
function putJob(j) {
  const up = (l) => { const i = l.findIndex((x) => x.id === j.id); if (i >= 0) l[i] = j; else l.push(j); l.sort(jobSort); };
  up(feed);
  if (find.jobs && find.store && j.storeId === find.store.id) up(find.jobs);
  if (jobsOf && jobsOf.jobs && j.storeId === jobsOf.id) up(jobsOf.jobs);
}
const jobById = (id) => [...feed, ...(find.jobs || []), ...((jobsOf && jobsOf.jobs) || []), ...((saved && saved.jobs) || [])].find((j) => j.id === id);

function jobCard(j, at) {
  const th = normThread(j), roots = rootsOf(th), done = isDone(j), on = open && open.id === j.id && open.at === at, as = kindOf(j) === 'as';
  const kids = th.filter((e) => e.parentId != null), show = on ? kids : kids.slice(-1);
  const urgent = as && !done && j.asUrgency === 'now';
  return `<article class="job${done ? ' done' : ''}"><div class="top"><span class="nm">${esc(j.storeName || '매장 확인 필요')}</span>
      <span class="tag${done ? ' g' : ''}">${done ? '✅ 완료' : esc(stageOf(j))}</span>${urgent ? '<span class="tag r">장사 멈춤</span>' : ''}${missingOf(j).map((m) => `<span class="tag y">${esc(m)}</span>`).join('')}</div>
    <div class="wh">${esc([titleOf(j), !as && MODES[j.supplyMode], whoOf(j) && as && '담당 ' + whoOf(j), roots[0] && roots[0].ts, j.createdBy].filter(Boolean).join(' · '))}</div>
    ${(on ? roots : roots.slice(0, 1)).map((r) => `<div class="tx">${esc(r.text || '')}</div>`).join('') || `<div class="tx">${esc(j.asRequest || j.notes || '')}</div>`}
    ${!on && roots.length > 1 ? `<div class="wh">요청 ${roots.length}개</div>` : ''}
    ${show.length ? `<div class="log">${show.map((e) => `<div><i>${esc(e.ts)} ${esc(e.author || '')}</i>${esc(e.text || e.status)}</div>`).join('')}</div>` : ''}
    <div class="acts">${acts(j, at, on, done, as)}</div>${on ? actForm(j, as, th, roots) : ''}</article>`;
}
function acts(j, at, on, done, as) {
  const b = (m, t) => `<button type="button" class="mini" data-act="${m}" data-id="${esc(j.id)}" data-at="${at}"${on && open.mode === m ? ' aria-pressed="true"' : ''}>${t}</button>`;
  if (done) return b('again', '다시 접수');
  return [b('note', '메모'), as && b('assign', '담당 정하기'), !as && needsDeposit(j) && b('deposit', '입금 확인'), !as && !j.regPrepAt && b('prep', '발송 준비'), b('done', as ? '처리 완료' : '발송 완료'), on && b('close', '접기')].filter(Boolean).join('');
}
function actForm(j, as, th, roots) {
  const d = open.d, m = open.mode, ors = roots.filter((r) => !rootDone(th, r.threadId));
  const area = (ph) => `<div class="f"><textarea data-d="text" maxlength="2000" aria-label="${esc(ph)}" placeholder="${esc(ph)}">${esc(d.text || '')}</textarea></div>`;
  const s = (k, map) => `<div class="f"><div class="seg" role="group">${Object.entries(map).map(([v, t]) => `<button type="button" data-dset="${k}" data-v="${esc(v)}" aria-pressed="${d[k] === v}">${esc(t)}</button>`).join('')}</div></div>`;
  let h = '';
  if (ors.length > 1) h += `<div class="f"><label>어느 요청인가요?</label><select data-d="rootId"><option value="">골라 주세요</option>${ors.map((r) => `<option value="${esc(r.threadId)}"${d.rootId === r.threadId ? ' selected' : ''}>${esc(String(r.text || '').slice(0, 60))}</option>`).join('')}</select></div>`;
  if (m === 'note') h += area('예: 부품 도착하면 다시 전화하기로 함');
  if (m === 'assign') h += `<div class="f"><select data-d="assignee" aria-label="담당">${staffOpts(d.assignee)}</select></div>`;
  if (m === 'deposit') h += '<div class="f">입금된 것을 확인했나요?</div>';
  if (m === 'prep') h += area('메모 (선택)');
  if (m === 'done' && as) h += s('how', same(AS_HOW)) + area('한 일. 예: 프린터 케이블을 다시 꽂아 정상 출력');
  if (m === 'done' && !as) {
    if (needsDeposit(j)) return '<div class="form"><div class="warn" style="margin:0">선불이라 입금을 먼저 확인해야 끝낼 수 있어요.</div></div>';
    h += s('shipBy', { direct: '우리가 보냄', vendor: '용지 업체에 발송 요청' }) + (d.shipBy === 'direct' ? s('how', same(SHIP_HOW)) : '')
      + `<div class="f two"><input type="date" data-d="date" aria-label="날짜" max="${kstDay(Date.now())}" value="${esc(d.date)}"><input type="text" inputmode="numeric" data-d="qty" aria-label="수량" placeholder="수량(${esc(j.supplyUnit || '개')})" value="${esc(d.qty)}"></div>` + area('메모 (선택)');
  }
  return `<div class="form">${h}<div class="warn" data-pw${looksSecret(d.text) ? '' : ' hidden'}>비밀번호가 들어 있는 것 같아요. 모두가 보는 기록이니 지워 주세요.</div>${open.err ? `<div class="err" role="alert">${esc(open.err)}</div>` : ''}<button type="button" class="go" data-do="act"${open.busy ? ' disabled' : ''}>${open.busy ? '저장하는 중' : { note: '메모 저장', assign: '담당 저장', deposit: '입금 확인했어요', prep: '발송 준비로 바꾸기', done: '완료로 저장' }[m]}</button></div>`;
}
async function doAct() {
  const o = open, j = o && jobById(o.id); if (!j || o.busy) return;
  const body = { op: 'act', rid: o.rid, jobId: j.id, action: o.mode, ...o.d };
  if (!body.rootId) delete body.rootId;
  o.busy = true; o.err = ''; drawAll();
  try {
    const r = await post(body);
    if (!hasRequest(r.job, o.rid)) throw new Error('저장을 확인하지 못했어요. 다시 눌러 주세요');
    putJob(r.job); keep(body); feedTag = ''; if (open === o) open = null;
  } catch (e) {
    o.busy = false; o.err = e.message;
    if (e.code === 'already_done' || e.code === 'root_closed' || e.code === 'deleted') { feedTag = ''; pollFeed(); loadFind(); if (F.store) loadJobsOf(F.store); }
  }
  drawAll();
}

// ── 누르기·적기 ─────────────────────────────────────────────────────────
function drawAll() { drawNew(); drawFind(); drawFeed(); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const { set, dset, v, act, id, at, tab } = b.dataset, go = b.dataset.do;
  if (tab) {
    document.querySelectorAll('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === 'pane' + tab));
    if (tab === 'Feed') pollFeed(); return;
  }
  if (set) { F[set] = set !== 'kind' && F[set] === v ? '' : v; formErr = ''; if (set === 'kind') saved = null; drawNew(); return; }
  if (dset) { open.d[dset] = v; if (dset === 'shipBy') open.d.how = ''; open.err = ''; drawAll(); return; }
  if (act === 'close') { open = null; drawAll(); return; }
  if (act === 'again') {
    const j = jobById(id); if (!j) return;
    F = { ...newForm(), kind: kindOf(j), from: j.id, contact: j.contactName || '', phone: j.contactPhone || '' };
    F.store = j.storeId ? (stores || []).find((s) => s.id === j.storeId) || { id: j.storeId, name: j.storeName, address: j.address || '', bizNo: j.bizNo || '' } : null;
    if (!F.store) { F.unknown = true; F.name = j.storeName || ''; } else loadJobsOf(F.store);
    if (F.kind === 'supplies' && ITEM_BY[j.type]) { F.items = [{ type: j.type, qty: comma(parseInt(j.supplyQty, 10) || ''), etcName: j.supplyEtcName || '' }]; F.mode = MODES[j.supplyMode] ? j.supplyMode : ''; }
    saved = null; open = null; drawAll(); const t = document.querySelector('[data-tab=New]'); t.click(); window.scrollTo({ top: 0 }); return;
  }
  if (act) {
    const j = jobById(id); if (!j) return;
    open = { id, at, mode: act, rid: rid(), err: '', busy: false, d: { text: '', rootId: '', assignee: whoOf(j), how: '', shipBy: '', date: kstDay(Date.now()), qty: comma(parseInt(j.supplyQty, 10) || '') } };
    drawAll(); return;
  }
  if (go === 'save') save();
  else if (go === 'act') doAct();
  else if (go === 'unstore') { F.store = null; jobsOf = null; drawNew(); $('paneNew').querySelector('[data-picker] input').focus(); }
  else if (go === 'unknown') { F.unknown = true; drawNew(); }
  else if (go === 'known') { F.unknown = false; drawNew(); }
  else if (go === 'unfind') { find = { store: null, jobs: null, err: '' }; drawFind(); $('paneFind').querySelector('input').focus(); }
  else if (go === 'additem') { if (F.items.length < 10) F.items.push({ type: ITEMS[0].type, qty: '', etcName: '' }); drawNew(); }
  else if (go === 'delitem') { F.items.splice(Number(b.dataset.i), 1); drawNew(); }
  else if (go === 'copy') { const t = saved.jobs.map(lineText).join('\n\n'); navigator.clipboard.writeText(t).then(() => { b.textContent = '복사했어요'; }, () => { b.textContent = '복사하지 못했어요'; }); }
});
document.addEventListener('input', (e) => {
  const t = e.target, { f, item, k, d } = t.dataset;
  if ((k === 'qty' || d === 'qty' || f === 'amount') && t.value !== comma(t.value)) t.value = comma(t.value);
  if (f) { F[f] = t.value; const w = $('pwWarn'); if (f === 'text' && w) w.hidden = !looksSecret(t.value); }
  if (item !== undefined) { F.items[item][k] = t.value; if (k === 'type') drawNew(); }
  if (d && open) { open.d[d] = t.value; const w = t.closest('.form') && t.closest('.form').querySelector('[data-pw]'); if (d === 'text' && w) w.hidden = !looksSecret(t.value); }
});
document.addEventListener('focusout', () => setTimeout(() => { if (later && !typing('paneNew')) { later = false; calm(drawNew); } }, 200));

// ── 로그인 ──────────────────────────────────────────────────────────────
function gate(msg) { $('app').hidden = !!msg; $('gate').hidden = !msg; $('gateMsg').textContent = msg || ''; if (!msg) $('gbtn').innerHTML = ''; }
let gsi = null;
async function showLogin(msg) {
  me = null; $('who').textContent = '';
  try { await caches.delete('nsreg-stores'); } catch (_) {}
  if (/ Line\//i.test(navigator.userAgent)) {   // LINE 안에서는 구글 로그인이 막힌다
    const u = new URL(location.href); u.searchParams.set('openExternalBrowser', '1');
    gate('LINE 안에서는 로그인할 수 없어요. 아래를 눌러 다른 브라우저로 열어 주세요.'); $('gbtn').innerHTML = `<a href="${esc(u)}">브라우저로 열기</a>`; return;
  }
  gate(msg || '회사에 등록된 구글 계정으로 로그인해 주세요.');
  try {
    const wl = await (await fetch('/api/whitelist', { cache: 'no-store' })).json();
    if (!wl.googleClientId) throw 0;
    gsi = gsi || new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { gsi = null; no(); }; document.head.append(s); });
    await gsi;
    google.accounts.id.initialize({ client_id: wl.googleClientId, auto_select: false, ux_mode: 'popup', callback: async (r) => {
      const res = await fetch('/api/auth', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: r.credential }) }).catch(() => null);
      const j = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok && j.ok) boot();
      else showLogin(j.error === 'not_allowed' ? '등록되지 않은 계정이에요. 관리자에게 권한을 요청해 주세요.' : '로그인하지 못했어요. 다시 눌러 주세요.');
    } });
    $('gbtn').innerHTML = ''; google.accounts.id.renderButton($('gbtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ko_KR' });
  } catch (_) { gate('로그인 버튼을 불러오지 못했어요. 새로고침해 주세요.'); }
}

let timers = false;
async function boot() {
  let r;
  try { r = await api(''); } catch (e) { if (!(e instanceof LoginNeeded)) gate(e.message); return; }
  if (!r.on) { gate('업무 등록 창은 아직 켜지 않았어요.'); return; }
  me = r.me; staff = r.staff; $('who').textContent = me.name; gate(''); drawAll(); loadStores(); pollFeed(); recheck();
  if (timers) return; timers = true;
  setInterval(pollFeed, 30e3); setInterval(recheck, 15e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { pollFeed(); recheck(); } });
}
boot();
