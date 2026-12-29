/**
 * 💬 업무 메신저 (2026-12-23) — 대화방, 알림, 설치, 로그인
 *   업무 등록·매장 찾기·업무 카드는 jobs.js, 서버는 functions/api/talk.js
 */
import { BIG, ROOMS, stageOf, sureStore, titleOf, worthReading } from './job-rules.js';
import { FINE, $, LoginNeeded, S, addPhotos, api, esc, forget, isIOS, isPhone, loadProducts, loadStores, photoBox, photoBtn, photoKeys, post, rid, store, thumbs, showDlg } from './base.js';
import { cache, calm, closeJob, copy, dirty, drawAll, drawFind, drawNew, findStore, hooks, loadFind, openJob, putJob, recheck, startNew, tags } from './jobs.js';
import { choices, linkTo, picking, readMsg, reading, why } from './read.js';
import { certMsg, loadSites, msgSites, onlyCert, openSite, readCertMsg, setupSites, siteReading, siteUI } from './sites.js';
import { docDirty, docsUI, forgetDocs, loadDocs, openDoc, setCount } from './docs.js';
import { IDEA_ROOM, closeIdea, openIdea, setupIdea } from './idea.js';

const wide = matchMedia('(min-width:900px)'), installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let rooms = [], last = 0, room = '', msgs = {}, vapid = '', draft = {}, busyRoom = '', touched = Date.now(), marksFrom = Infinity, only = null;   // only: 등록 안 된 글만 볼 때 그 목록
const R = (id) => rooms.find((r) => r.id === id) || {};
const hhmm = (ms) => new Date(ms).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
const dayOf = (ms) => new Date(ms).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const when = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? hhmm(ms) : new Date(ms).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }));
const cut = (s, n) => { const t = String(s || '').replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n) + '…' : t; };

// ── 화면 옮기기 (주소의 # 뒤가 지금 보는 곳. 휴대폰의 뒤로 가기가 그대로 된다) ──
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('job-')) { if (!room && wide.matches) show('all'); if (!document.body.dataset.view) view('rooms'); openJob(h.slice(4)); return; }
  closeJob();
  if (S.docs && h.startsWith('doc-')) { view('docs'); openDoc(h.slice(4)); return; }
  if (h.startsWith('room-') && ROOMS[h.slice(5)]) { show(h.slice(5)); return; }
  if (['new', 'find', 'set'].includes(h) || (S.docs && h === 'docs')) { view(h); return; }
  if (wide.matches) show(room || 'all'); else { room = ''; view('rooms'); }
}
function view(v) {
  document.body.dataset.view = v;
  if (['new', 'find', 'docs', 'set'].includes(v)) document.body.dataset.side = v;
  document.querySelectorAll('[data-go]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.go === v || (v === 'room' && b.dataset.go === 'rooms'))));
  if (v === 'find') loadFind();
  if (v === 'docs') loadDocs();
  if (v === 'set') drawSet();
}
let inApp = false;   // 메신저 안에서 옮겨 온 적이 있나 (알림을 눌러 바로 열었을 때 뒤로 가면 앱 밖으로 나가 버린다)
const go = (h) => { if (location.hash === '#' + h) route(); else location.hash = h; };
hooks.go = go;
docsUI.changed = (n) => document.querySelectorAll('.docDot').forEach((d) => { d.hidden = !n; d.textContent = n; });
hooks.changed = () => { if (room) drawMsgs(true); };

// ── 방 목록 ────────────────────────────────────────────────────────────
function drawRooms() {
  $('roomList').innerHTML = rooms.map((r) => `<button type="button" class="rm" data-room="${r.id}" aria-current="${r.id === room}"><span class="dot k-${r.id}" aria-hidden="true">${esc(r.name.slice(0, 1))}</span><span class="t"><b>${esc(r.name)}${r.mute ? ' <small>알림 꺼짐</small>' : ''}</b><small>${r.last ? esc(cut((r.last.author ? r.last.author + ': ' : '') + (r.last.text || '사진'), 46)) : '아직 글이 없어요'}</small></span><span class="n">${r.last ? `<small>${when(r.last.at)}</small>` : ''}${r.unread ? `<em aria-label="안 읽은 글 ${r.unread}개">${r.unread > 99 ? '99+' : r.unread}</em>` : ''}</span></button>${r.id === IDEA_ROOM ? '<button type="button" class="rsub" data-idea>개선 요청 작성</button>' : ''}`).join('');
  const n = rooms.reduce((a, r) => a + (r.mute ? 0 : r.unread), 0);
  document.title = (n ? '(' + n + ') ' : '') + '업무 메신저';
  const left = R(room).left || 0, lb = $('left'); lb.hidden = !left && !only; lb.textContent = only ? '모든 글 보기' : '등록 안 된 글 ' + left; lb.setAttribute('aria-pressed', String(!!only));
  $('tabDot').hidden = !n; $('tabDot').textContent = n > 99 ? '99+' : n;
  try { if (n) navigator.setAppBadge(n); else navigator.clearAppBadge(); } catch (_) {}
}

// ── 대화방 ─────────────────────────────────────────────────────────────
async function show(id) {
  if (room !== id) { room = id; only = null; $('box').value = draft[id] ? draft[id].text : ''; }
  view('room'); $('roomName').textContent = ROOMS[id]; $('say').hidden = false; $('sayNew').textContent = id === IDEA_ROOM ? '개선 요청 작성' : '업무 등록'; drawRooms(); drawDraft();
  if (!msgs[id]) await older(true); else { drawMsgs(); bottom(); }
  seen();
}
async function older(first) {
  const id = room; if (busyRoom === id) return; busyRoom = id;
  const box = msgs[id] || { list: [], more: true };
  try {
    const r = await api('?room=' + id + (box.list.length ? '&before=' + box.list[0].id : ''));
    r.jobs.forEach(putJob); box.list = r.msgs.concat(box.list); box.more = r.more; box.err = ''; msgs[id] = box;
  } catch (e) { box.err = e.message; if (!(e instanceof LoginNeeded)) msgs[id] = box; }
  busyRoom = '';
  if (room !== id) return;
  const el = $('msgs'), h = el.scrollHeight - el.scrollTop; drawMsgs();
  if (first) bottom(); else el.scrollTop = el.scrollHeight - h;
}
const bottom = () => { const el = $('msgs'); el.scrollTop = el.scrollHeight; };
const atEnd = () => { const el = $('msgs'); return el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

function drawMsgs(keep) {
  const b = only || msgs[room]; if (!b) return;
  const el = $('msgs'), end = keep && atEnd(), top = el.scrollTop; let day = '', prev = null;
  el.innerHTML = (b.err ? `<div class="err">${esc(b.err)} <button type="button" class="link" data-m="retry">다시 받기</button></div>` : '')
    + (b.more && b.list.length ? '<button type="button" class="link more" data-m="older">지난 글 더 보기</button>' : '')
    + (only ? `<div class="none">업무로 등록하지 않은 글만 보고 있어요.${b.list.length ? '' : ' 남은 글이 없어요.'}</div>` : '') + (!only && !b.list.length && !b.err ? '<div class="none">아직 글이 없어요. ' + (room === IDEA_ROOM ? '아래의 개선 요청 작성을 눌러 메신저에서 불편한 점을 알려 주세요.' : '아래에서 업무를 등록하거나 글을 적어 보세요.') + '</div>' : '')
    + b.list.map((m) => {
      const d = dayOf(m.at), head = d !== day ? `<div class="day">${esc(d)}</div>` : '', who = head || !prev || prev.author !== m.author || m.at - prev.at > 300e3; day = d; prev = m;
      return head + msgHtml(m, who);
    }).join('');
  if (keep) { if (end) bottom(); else el.scrollTop = top; }
}
function msgHtml(m, who) {
  const j = m.jobId && cache.get(m.jobId), pic = thumbs(m.photos), tm = `<time>${m.line ? 'LINE ' : ''}${m.state === 'fail' ? '' : m.state ? '보내는 중' : hhmm(m.at)}</time>`;
  let body;
  if (m.kind === 'job') body = `<button type="button" class="bub jobb" data-open="${esc(m.jobId)}"><span class="top"><b>${esc((j && j.storeName) || '업무')}</b>${j ? tags(j) : ''}</span><span class="tx">${esc(cut(m.text, 300))}</span><span class="in">열어서 이어 적기</span></button>${pic}`;
  else if (m.kind === 'step') body = `<button type="button" class="bub step" data-open="${esc(m.jobId)}"><small>${esc((j && j.storeName) || '업무')}</small><span class="tx">${esc(cut(m.text, 300))}</span></button>${pic}`;
  else body = (m.text ? `<div class="bub">${link(m.text)}</div>` : '') + pic + (m.state === 'fail' ? `<div class="err">${esc(m.err)} <button type="button" class="link" data-m="again" data-rid="${m.rid}">다시 보내기</button><button type="button" class="link" data-m="drop" data-rid="${m.rid}">지우기</button></div>` : '')
    + tools(m);
  return `<div class="msg${m.mine ? ' me' : ''}">${who && !m.mine ? `<b class="au">${esc(m.author || 'work')}</b>` : ''}<div class="ln">${body}${tm}</div></div>`;
}
const whyOf = (m) => (why.has(m.id) ? `<small class="why">${esc(why.get(m.id))}</small>` : '');
/** 글 아래: 업무로 등록했는지와 할 수 있는 일 */
function tools(m) {
  if (!m.id || m.state) return '';
  const b = (a, t) => `<button type="button" class="link" data-m="${a}" data-id="${m.id}">${t}</button>`, k = m.mark, del = m.mine ? b('del', '지우기') : '';
  const box = (tag, ...l) => (tag || l.some(Boolean) ? `<span class="tools">${tag}${l.join('')}</span>` : '');
  if (m.room === IDEA_ROOM) return box('', del);
  const sites = siteHtml(m); if (!m.text) return sites + box('', del) + (sites ? whyOf(m) : ''); return sites + jobTools(m, k, b, box, del);
}
/** 사진이 등록증일 때: 등록된 매장, 또는 등록하기 */
function siteHtml(m) {
  if (!S.sitesOn || !m.photos || !m.photos.length) return '';
  if (siteReading.has(m.id)) return '<span class="tools"><span class="tag">AI가 등록증을 읽는 중</span></span>';
  if (m.sites) return `<span class="tools">${m.sites.map((s) => `<button type="button" class="tag ${s.check ? 'y' : 'g'}" data-m="site" data-id="${m.id}" data-site-id="${esc(s.id)}">${s.check ? '매장 등록 완료, 확인해 주세요' : s.fresh ? '매장 등록 완료' : '등록된 매장'} · ${esc(s.name)}</button>`).join('')}</span>`;
  return `<span class="tools"><button type="button" class="link" data-m="cert" data-id="${m.id}">사업자등록증이면 매장 등록</button></span>`;
}
function jobTools(m, k, b, box, del) {
  if (reading.has(m.id)) return box('<span class="tag">AI가 읽는 중</span>');
  if (k && k.state === 'job') { const j = cache.get(k.jobId); return box(`<button type="button" class="tag g" data-open="${esc(k.jobId)}">${j && j.aiCheck ? 'AI 등록 완료' : '등록됨'}${j ? ' · ' + esc(j.storeName) : ''}</button>`, del); }
  if (k && (k.state === 'step' || k.state === 'end')) { const j = cache.get(k.jobId); return box(`<button type="button" class="tag g" data-open="${esc(k.jobId)}">${k.state === 'end' ? 'AI 처리 완료' : 'AI 진행 기록 완료'}${j ? ' · ' + esc(j.storeName) : ''}</button>${k.note && k.state === 'step' ? `<button type="button" class="tag y" data-open="${esc(k.jobId)}">아직 완료 전</button>` : ''}`, b('undo', '잘못 연결됨')) + (k.note ? `<small class="why">${esc(k.note)}</small>` : '') + whyOf(m); }
  if (k && k.state === 'pick') { const l = picking.get(m.id); return box('<span class="tag y">어느 업무인지 골라 주세요</span>', b('pick', picking.has(m.id) ? '접기' : '업무 고르기'), b('make', '새 업무로 등록'), b('chat', '업무 아님'), del)
    + (l ? `<div class="pk">${l.map((j) => `<button type="button" class="mini" data-m="link" data-id="${m.id}" data-job="${esc(j.id)}">${esc([j.storeName, titleOf(j), stageOf(j)].join(' · '))}</button>`).join('') || '<small>진행 중인 업무가 없어요. 새 업무로 등록해 주세요.</small>'}</div>` : '') + whyOf(m); }
  if (k && k.state === 'change') return box('<span class="tag y">등록된 업무를 바꾸는 글</span>', b('findjob', '업무 찾기'), b('done', '반영했어요'), b('make', '새 업무로 등록'), del);
  if (k && k.state === 'done') return box('<span class="tag g">반영함</span>', del);
  if (k || m.at < marksFrom) return box('', b('make', '업무로 만들기'), del);
  if (m.line ? Date.now() - m.at < LINE_FRESH : !m.mine && Date.now() - m.at < FRESH) return box('<span class="tag">확인 중</span>');
  return box('<span class="tag y">아직 등록 안 됨</span>', b('ai', 'AI로 등록'), b('make', '직접 등록'), b('chat', '업무 아님'), del) + whyOf(m);
}
const LINE_FRESH = 8 * 60e3;   // LINE 글은 서버가 몇 분마다 모아서 읽는다
const FRESH = 30e3;   // 쓴 사람의 화면이 AI 에게 읽히는 동안
const redraw = () => drawMsgs(true);
async function loadLeft() { const id = room, r = await api('?left=1&room=' + id); r.jobs.forEach(putJob); if (room === id && only) { only = { list: r.msgs, more: false }; redraw(); } }
/** 다른 화면에서 매장이 등록됐다는 신호 */
function siteSync(id) { loadSites(); if (id) msgSites(id).then((l) => { for (const b of [...Object.values(msgs), only]) { const x = b && b.list.find((q) => q.id === id); if (x) x.sites = l.length ? l : undefined; } redraw(); }).catch(() => {}); }
const link = (t) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

function seen() {
  const b = msgs[room], r = R(room); if (!b || document.hidden || document.body.dataset.view !== 'room' && !wide.matches) return;
  const id = Math.max(0, ...b.list.map((m) => m.id || 0)); if (!id || !atEnd() || (r.read || 0) >= id) return;
  r.read = id; r.unread = 0; drawRooms(); post({ op: 'read', room, id }).catch(() => { r.read = 0; });
}

const D = () => (draft[room] = draft[room] || { text: '', photos: [] });
function drawDraft() { if (room) $('sayPics').innerHTML = photoBox(D().photos, 'say'); }
const kindFor = (r) => (Object.hasOwn(BIG, r) ? r : '');
function send() {
  const d = D(), text = $('box').value.trim(), photos = photoKeys(d.photos); if (!room || (!text && !photos.length) || d.photos.some((p) => p.busy)) return;
  const m = { rid: rid(), room, kind: 'text', author: S.me.name, mine: true, text, photos, at: Date.now(), state: 'send' };
  (msgs[room] = msgs[room] || { list: [], more: false }).list.push(m); draft[room] = { text: '', photos: [] }; $('box').value = ''; grow(); drawDraft(); drawMsgs(); bottom(); push(m);
}
async function push(m) {
  m.state = 'send'; drawMsgs(true);
  try {
    const r = await post({ op: 'say', rid: m.rid, room: m.room, text: m.text, photos: m.photos }), l = msgs[m.room].list;
    if (l.some((x) => x.id === r.id)) l.splice(l.indexOf(m), 1); else m.sentId = r.id;   // 진짜 글이 오면 임시 글을 치운다
    await sync(); if (room === m.room) drawMsgs(true);
    if (r.dup || m.room === IDEA_ROOM) return;
    if (certMsg(m)) { await readCertMsg({ id: r.id, text: m.text, photos: m.photos }, redraw, why); if (onlyCert(m.text)) { await post({ op: 'mark', id: r.id, state: 'chat' }).catch(() => {}); await sync().catch(() => {}); return; } }
    if (worthReading(m.text)) readMsg({ id: r.id, photos: m.photos }, redraw).then(sync).catch(() => {});
  } catch (e) { m.state = 'fail'; m.err = e.message; if (room === m.room) drawMsgs(true); }
}

// ── 새 글 받기 ─────────────────────────────────────────────────────────
//   보고 있을 때만 묻는다: 최근 3분 안에 만졌으면 4초, 아니면 15초마다. 앱을 닫았을 때는 알림이 온다.
let syncing = null, again = false;
function sync() {
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    do {
      again = false; const r = await api('?after=' + last);
      if (!r.msgs) break;
      last = r.last; r.jobs.forEach(putJob); const hit = new Set(); let paper = false;
      for (const m of r.msgs) {
        const b = msgs[m.room];
        if (m.kind === 'mark') { const k = JSON.parse(m.text); if (k.doc) { paper = true; continue; } if (k.site) { siteSync(k.msg); continue; } const x = b && b.list.find((q) => q.id === k.id); if (x) x.mark = k.state ? k : undefined; hit.add(m.room); continue; }
        if (m.kind === 'gone') { if (b) b.list = b.list.filter((x) => String(x.id) !== m.text); hit.add(m.room); continue; }
        if (b && !b.list.some((x) => x.id === m.id)) { b.list = b.list.filter((x) => x.sentId !== m.id); b.list.push(m); }
        if (m.kind === 'text' && !m.mine) setTimeout(redraw, FRESH + 500);
        R(m.room).last = { author: m.author, text: m.text, at: m.at }; hit.add(m.room);
      }
      rooms.forEach((x) => { x.unread = r.unread[x.id] || 0; x.left = r.left[x.id] || 0; });
      if (hit.has(room)) { if (only) loadLeft().catch(() => {}); drawMsgs(true); seen(); }
      if (S.docs && paper) { setCount(r.docs || 0); if (document.body.dataset.side === 'docs') loadDocs(); }
      drawRooms(); if (r.jobs.length) { calm('paneFind'); calm('sheet'); }
      if (r.msgs.length === 200) again = true;
    } while (again);
  })().finally(() => { syncing = null; });
  return syncing;
}
let timer = 0;
function loop() { clearTimeout(timer); if (!S.me) return; timer = setTimeout(async () => { if (S.me && !document.hidden) { try { await sync(); } catch (_) {} } loop(); }, Date.now() - touched < 180e3 ? 4000 : 15000); }

// ── 설정: 설치 · 알림 · 휴대폰 연결 ─────────────────────────────────────
let installer = null, pairCode = '', setErr = '', subbed = false;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; drawSet(); drawHint(); });
addEventListener('appinstalled', () => { installer = null; drawSet(); drawHint(); });
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const HOWTO = isIOS
  ? '<ol><li>사파리에서 이 화면을 열어요.</li><li>공유 버튼을 눌러요. 안 보이면 점 세 개(⋯) 안에 있어요.</li><li><b>홈 화면에 추가</b>를 누르고 추가를 눌러요.</li><li>홈 화면에 생긴 <b>업무 메신저</b>를 열어요.</li></ol>'
  : '<ol><li>크롬에서 이 화면을 열어요.</li><li>오른쪽 위 점 세 개(⋮)를 눌러요.</li><li><b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 눌러요.</li></ol>';

function drawSet() {
  const el = $('paneSet'); if (!S.me) return;
  const push = !canPush() ? (isIOS && !installed ? '<p>아이폰은 홈 화면에 설치한 앱에서만 알림을 켤 수 있어요. 먼저 위 순서로 설치해 주세요.</p>' : '<p>이 브라우저에서는 알림을 받을 수 없어요. 휴대폰이면 업데이트한 뒤 다시 열어 주세요(아이폰은 iOS 16.4부터).</p>')
    : Notification.permission === 'denied' ? '<p>이 기기에서 알림이 막혀 있어요. 휴대폰 설정에서 업무 메신저의 알림을 허용해 주세요.</p>'
    : subbed ? '<p>이 기기로 알림이 와요.</p><div class="acts"><button type="button" class="mini" data-s="test">알림 시험</button><button type="button" class="mini" data-s="off">이 기기 알림 끄기</button></div>'
    : '<p>앱을 닫아 둬도 새 업무와 글을 알려 드려요.</p><button type="button" class="go" data-s="on">알림 켜기</button>';
  el.innerHTML = `<h2>설정</h2>${setErr ? `<div class="err" role="alert">${esc(setErr)}</div>` : ''}
    <section><h3>앱 설치</h3>${installed ? '<p>이 기기에 설치돼 있어요.</p>' : installer ? '<p>한 번 누르면 이 기기에 설치돼요.</p><button type="button" class="go" data-s="install">앱 설치하기</button>' : HOWTO}</section>
    <section><h3>알림</h3>${push}${rooms.map((r) => `<label class="ck"><input type="checkbox" data-mute="${r.id}"${r.mute ? '' : ' checked'}> ${esc(r.name)} 방 알림</label>`).join('')}<small>담당으로 정해지면 방 알림을 꺼도 알려 드려요.</small></section>
    <section><h3>휴대폰 연결</h3><p>휴대폰 앱에서 구글 로그인이 안 되면, 여기서 번호를 만들어 앱에 적어 주세요. 번호는 5분 동안 한 번만 쓸 수 있어요. 다른 사람에게 알려 주지 마세요.</p>${pairCode ? `<div class="code">${esc(pairCode.slice(0, 4))} ${esc(pairCode.slice(4))}</div>` : ''}<button type="button" class="mini" data-s="pair">${pairCode ? '새 번호 만들기' : '번호 만들기'}</button></section>
    <section><h3>${esc(S.me.name)}</h3><button type="button" class="mini" data-s="logout">이 기기에서 로그아웃</button><small>같은 브라우저로 쓰는 work 화면도 함께 로그아웃돼요.</small></section>`;
}
/** 처음 쓰는 휴대폰에 설치와 알림을 한 줄로 권한다 */
function drawHint() {
  const h = $('hint'), need = isPhone && !installed ? 'install' : canPush() && !subbed && Notification.permission === 'default' ? 'push' : '';
  h.hidden = !need || store.get('hint_' + need) || !S.me;
  if (!h.hidden) h.innerHTML = `<span>${need === 'install' ? '홈 화면에 설치하면 앱처럼 쓰고 알림도 받을 수 있어요.' : '알림을 켜면 앱을 닫아 둬도 새 업무를 알려 드려요.'}</span><button type="button" class="mini" data-s="hint-go">${need === 'install' ? '설치 방법' : '알림 켜기'}</button><button type="button" class="x" data-s="hint-no" data-n="${need}" aria-label="닫기">×</button>`;
}
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const swReady = () => navigator.serviceWorker.ready;
async function turnOn() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('알림을 허용해야 켤 수 있어요');
  const reg = await swReady(), opt = { userVisibleOnly: true, applicationServerKey: keyBytes(vapid) };
  let sub; try { sub = await reg.pushManager.subscribe(opt); } catch (_) { const o = await reg.pushManager.getSubscription(); if (o) await o.unsubscribe(); sub = await reg.pushManager.subscribe(opt); }
  await post({ op: 'sub', sub: sub.toJSON(), label: isIOS ? '아이폰' : /Android/.test(navigator.userAgent) ? '안드로이드' : 'PC' }); subbed = true;
}
const mySub = async () => (canPush() ? (await swReady()).pushManager.getSubscription() : null);
async function checkSub() { try { const s = await mySub(); subbed = !!s && Notification.permission === 'granted'; if (subbed) await post({ op: 'sub', sub: s.toJSON(), label: isPhone ? '휴대폰' : 'PC' }); } catch (_) { subbed = false; } drawSet(); drawHint(); }

const SET = {
  async install() { installer.prompt(); await installer.userChoice; installer = null; },
  on: turnOn,
  async off() { const s = await mySub(); if (s) { await post({ op: 'unsub', endpoint: s.endpoint }); await s.unsubscribe(); } subbed = false; },
  async test() { const s = await mySub(); await post({ op: 'test', endpoint: s && s.endpoint }); },
  async pair() { pairCode = (await post({ op: 'pair' })).code; setTimeout(() => { pairCode = ''; drawSet(); }, 300e3); },
  async logout() { try { await SET.off(); } catch (_) {} await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {}); await forget(); msgs = {}; rooms = []; showLogin(); },
  async 'hint-go'() { if (isPhone && !installed) go('set'); else await turnOn(); },
  async 'hint-no'(b) { store.set('hint_' + b.dataset.n, 1); },
};

// ── 누르기 ─────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  touched = Date.now();
  const b = e.target.closest('button'); if (!b) return;
  const { go: g, room: r, open: o, m, s, view: v, unph } = b.dataset;
  if (g) { go(g === 'rooms' ? '' : g); return; }
  if (r) { go('room-' + r); return; }
  if (o) { go('job-' + o); return; }
  if (v) { $('viewImg').src = '/api/file?key=' + encodeURIComponent(v); showDlg($('viewer')); return; }
  if (unph === 'say') { D().photos.splice(Number(b.dataset.i), 1); drawDraft(); return; }
  if (b.id === 'back') { go(''); return; }
  if (b.id === 'left') { only = only ? null : { list: [], more: false }; drawRooms(); drawMsgs(); if (only) { try { await loadLeft(); } catch (err) { if (only) only.err = err.message; drawMsgs(); } } bottom(); return; }
  if (b.id === 'jobX') { $('job').close(); return; }
  if (b.id === 'viewX') { $('viewer').close(); return; }
  if (b.id === 'sayGo') { send(); return; }
  if (b.id === 'sayNew' && room === IDEA_ROOM) { openIdea(); return; }
  if (b.id === 'sayNew') { startNew({ kind: kindFor(room), text: $('box').value.trim(), photos: D().photos }); draft[room] = { text: '', photos: [] }; $('box').value = ''; grow(); drawDraft(); return; }
  if (m) {
    const l = only || msgs[room], x = l && l.list.find((q) => (b.dataset.rid ? q.rid === b.dataset.rid : String(q.id) === b.dataset.id));
    if (m === 'older') older(); else if (m === 'retry') older(true);
    else if (m === 'again') push(x); else if (m === 'drop') { l.list.splice(l.list.indexOf(x), 1); drawMsgs(true); } else if (m === 'make') startNew({ kind: kindFor(room), text: x.text, msgId: x.id });
    else if (m === 'ai') readMsg(x, redraw).then(sync).catch(() => {});
    else if (m === 'site') openSite({ id: b.dataset.siteId });
    else if (m === 'cert') openSite({ cert: x.photos[0] });
    else if (m === 'pick') choices(x, redraw);
    else if (m === 'link' || m === 'undo') { b.disabled = true; linkTo(m === 'link' ? 'report' : 'undo', x.id, b.dataset.job).then(sync).then(redraw).catch(redraw); }
    else if (m === 'findjob') { const s = sureStore(S.stores || [], x.mark.note); if (s) findStore(s); else go('find'); }
    else if (m === 'chat' || m === 'done') { b.disabled = true; try { await post({ op: 'mark', id: x.id, state: m }); await sync(); } catch (err) { b.disabled = false; b.textContent = err.message; } }
    else if (m === 'del') { b.disabled = true; try { await post({ op: 'del', id: x.id }); await sync(); } catch (err) { b.disabled = false; b.textContent = err.message; } }
    return;
  }
  if (s && SET[s]) { b.disabled = true; setErr = ''; try { await SET[s](b); } catch (err) { setErr = err.message || '하지 못했어요'; if (s === 'hint-go') go('set'); } drawSet(); drawHint(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.ph === 'say') { addPhotos(t.files, D().photos, drawDraft, undefined, FINE); t.value = ''; }
  if (t.dataset.mute) { const r = R(t.dataset.mute); r.mute = !t.checked; drawRooms(); try { await post({ op: 'mute', room: r.id, on: r.mute }); } catch (err) { r.mute = !r.mute; setErr = err.message; drawSet(); } }
});
const grow = () => { const t = $('box'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; };
$('box').addEventListener('input', () => { D().text = $('box').value; grow(); });
$('box').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isPhone) { e.preventDefault(); send(); } });
$('msgs').addEventListener('scroll', seen, { passive: true });
for (const d of ['job', 'viewer', 'idea']) $(d).addEventListener('click', (e) => { if (e.target === $(d) && $(d).matches(':modal')) $(d).close(); });
// 뒤를 막지 않고 띄운 창은 브라우저가 Esc 로 닫아 주지 않는다
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.isComposing || document.querySelector('dialog:modal')) return; const d = ['viewer', 'site', 'job', 'idea'].map($).find((x) => x && x.open); if (d) d.close(); });
$('job').addEventListener('close', () => { if (location.hash.startsWith('#job-')) { if (inApp) history.back(); else go(''); } });
$('sayPic').innerHTML = photoBtn('say');
setupSites(); siteUI.changed = () => { calm('paneFind'); calm('paneNew'); }; siteUI.use = (s) => startNew({ store: s });
setupIdea(() => { go('room-' + IDEA_ROOM); sync().then(() => { if (room === IDEA_ROOM) bottom(); }).catch(() => {}); });

// ── 로그인 ─────────────────────────────────────────────────────────────
function gate(msg) { $('app').hidden = !!msg; $('gate').hidden = !msg; $('gateMsg').textContent = msg || ''; if (!msg) { $('gbtn').innerHTML = ''; $('pairBox').hidden = true; } }
let gsi = null;
async function showLogin(msg) {
  S.me = null; clearTimeout(timer); forget(); forgetDocs(); closeJob(); closeIdea(); $('site').close();
  if (/ Line\/|KAKAOTALK/i.test(navigator.userAgent)) {   // LINE·카톡 안에서는 구글 로그인과 설치가 막힌다
    const u = new URL(location.href); u.searchParams.set('openExternalBrowser', '1');
    const kakao = /KAKAOTALK/i.test(navigator.userAgent);
    gate('이 화면은 ' + (isIOS ? '사파리' : '크롬') + '에서 열어야 로그인하고 설치할 수 있어요.');
    $('gbtn').innerHTML = `<a class="go" href="${esc(kakao ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) : u)}">브라우저로 열기</a>`; return;
  }
  gate(msg || '회사에 등록된 구글 계정으로 로그인해 주세요.'); $('pairBox').hidden = false;
  try {
    const wl = await (await fetch('/api/whitelist', { cache: 'no-store' })).json();
    if (!wl.googleClientId) throw 0;
    gsi = gsi || new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { gsi = null; no(); }; document.head.append(s); });
    await gsi; if (S.me) return;
    google.accounts.id.initialize({ client_id: wl.googleClientId, auto_select: false, ux_mode: 'popup', callback: async (r) => {
      const res = await fetch('/api/auth', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: r.credential }) }).catch(() => null), j = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok && j.ok) boot(); else showLogin(j.error === 'not_allowed' ? '등록되지 않은 계정이에요. 관리자에게 권한을 요청해 주세요.' : '로그인하지 못했어요. 다시 눌러 주세요.');
    } });
    $('gbtn').innerHTML = ''; google.accounts.id.renderButton($('gbtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ko_KR' });
  } catch (_) { if (!S.me) $('gbtn').textContent = '구글 로그인 버튼을 불러오지 못했어요.'; }
}
$('pairBox').addEventListener('submit', async (e) => {
  e.preventDefault(); const er = $('pairErr'); er.hidden = true;
  const res = await fetch('/api/auth/pair', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('pairCode').value }) }).catch(() => null), j = res ? await res.json().catch(() => ({})) : {};
  if (res && res.ok) { $('pairCode').value = ''; boot(); } else { er.textContent = j.message || '인터넷 연결을 확인하고 다시 눌러 주세요'; er.hidden = false; }
});

let started = false;
async function boot() {
  let r; try { r = await api(''); } catch (e) { if (!(e instanceof LoginNeeded)) gate(e.message + '. 새로고침해 주세요.'); return; }
  if (!r.on) { gate('업무 메신저는 아직 켜지 않았어요.'); return; }
  S.me = r.me; S.staff = r.staff; S.links = r.links || {}; S.sitesOn = !!r.sites; S.docs = r.docs !== undefined; document.querySelectorAll('[data-go=docs]').forEach((b) => { b.hidden = !S.docs; }); setCount(r.docs || 0); rooms = r.rooms; last = r.last; vapid = r.vapid; marksFrom = r.marksFrom; $('who').textContent = r.me.name;
  gate(''); drawRooms(); drawAll(); drawSet(); if (!document.body.dataset.side) document.body.dataset.side = 'new'; route(); loadStores(); loadSites(); loadProducts(); recheck(); checkSub(); drawHint(); loop();
  if (started) return; started = true;
  setInterval(recheck, 15e3);
}
S.onLogin = showLogin;
S.onStores = () => document.querySelectorAll('[data-picker]').forEach((h) => h._show && h._show());
addEventListener('hashchange', () => { inApp = true; if (S.me) route(); });
wide.addEventListener('change', () => { if (S.me) route(); });
// ── 저절로 새로고침 ─────────────────────────────────────────────────────
//   10분 동안 만지지 않았으면 화면을 새로 받아 새 기능이 바로 보이게 한다. 보던 방은 주소에 남아 그대로 열린다.
//   적던 글·사진, 열어 둔 개선 요청 창이 있으면 미룬다. 서버가 답하지 않을 때도 그대로 둔다.
const REST = 600e3, born = Date.now(); let refreshing = false;
for (const x of ['pointerdown', 'keydown', 'input', 'wheel']) addEventListener(x, () => { touched = Date.now(); }, { passive: true, capture: true });
const writing = () => $('idea').open || $('site').open || !!$('box').value.trim() || Object.values(draft).some((d) => d.text.trim() || d.photos.length) || reading.size > 0 || docDirty() || Object.values(msgs).some((b) => b.list.some((m) => m.state)) || dirty();
async function freshen() {
  if (refreshing || !S.me || Date.now() - touched < REST || Date.now() - born < REST || writing()) return;
  refreshing = true;
  try {
    await api('?after=' + last);   // 인터넷이 끊기면 sw.js 가 저장해 둔 화면을 주므로, 서버가 정말 답하는지 먼저 본다
    const r = await fetch('/talk/', { cache: 'no-store', credentials: 'same-origin' }), ok = r.ok && (await r.text()).includes('/talk/app.js');
    if (ok && Date.now() - touched >= REST && !writing()) { location.reload(); return; }
  } catch (_) { /* 다음에 다시 */ }
  refreshing = false;
}
setInterval(freshen, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) freshen(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) { sync().catch(() => {}); seen(); recheck(); loop(); } });
// 아이폰은 자판이 올라와도 화면 높이를 줄이지 않는다 → 보이는 만큼만 쓰게 해서 글 쓰는 칸이 가려지지 않게
if (isIOS && window.visualViewport) {
  const fit = () => { const v = window.visualViewport, a = $('app').style, end = atEnd(); a.height = v.height + 'px'; a.top = v.offsetTop + 'px'; a.bottom = 'auto'; if (end) bottom(); };
  for (const x of ['resize', 'scroll']) window.visualViewport.addEventListener(x, fit);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/talk/sw.js', { scope: '/talk/' }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { const d = e.data || {}; if (d.type === 'new' && S.me) sync().catch(() => {}); if (d.type === 'go' && typeof d.hash === 'string') go(d.hash); });
}
boot();
