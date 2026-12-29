/**
 * 🏪 업무 메신저 — 매장 등록 창 (규칙은 site-rules.js, 서버는 functions/api/talk/sites.js)
 *   사업자번호를 적거나 등록증 사진을 올린다 → 이미 있으면 그 매장을 쓰고, 없으면 여기서 관제에 등록한다.
 */
import { FINE, $, S, addPhotos, esc, photoBox, photoBtn, rid, showDlg, thumbs, withSites } from './base.js';
import { FIELDS, bizOk, digits, fmtBiz, fmtPhone, mergeSite, onlyCert, saysCert } from './site-rules.js';

export const siteUI = { changed() {}, use() {} };   // use(매장): 이 매장으로 업무 등록
export const siteReading = new Set();               // 등록증을 읽는 중인 글
let D = null;   // 열린 창 { step, biz, sites, vans, f, base, id, cert, photos, work, workId, differ, note, err, busy, rid, pick }

async function call(path, body) {
  let res; try { res = await fetch('/api/talk/sites' + path, { credentials: 'same-origin', cache: 'no-store', ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }); } catch (_) { throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요'); }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401 && S.onLogin) S.onLogin();
  if (!res.ok) { const e = new Error(j.message || '저장하지 못했어요. 다시 눌러 주세요'); e.code = j.error; throw e; }
  return j;
}
/** 등록한 매장을 매장 찾기 목록에 섞는다 */
export async function loadSites() { if (!S.sitesOn) return; try { S.sites = (await call('')).sites; withSites(); siteUI.changed(); } catch (_) { /* 다음 신호 때 다시 */ } }
export const siteOf = (st) => (st ? S.sites.find((s) => s.id === st.id || (s.workId && s.workId === st.id)) : null);
const asStore = (s) => (S.stores || []).find((x) => x.id === s.id || (s.workId && x.id === s.workId)) || { id: s.id, name: s.name, address: s.address || '', bizNo: s.biz_no, ceo: s.owner_name || '', aliases: s.aliases || [], people: [] };

export async function openSite(o = {}) {
  D = { step: 'start', biz: '', sites: [], vans: [], f: {}, base: {}, id: '', cert: '', photos: [], work: [], workId: '', differ: [], note: '', err: '', busy: '', rid: rid(), pick: null, ...o };
  draw(); showDlg($('site'));
  if (D.id) await run('불러오는 중', async (d) => edit(d, (await call('?id=' + encodeURIComponent(d.id))).site));
  else if (D.cert) await readCert(D.cert);
  else if (bizOk(D.biz)) await look();
}
async function run(label, f) {
  const d = D; if (!d || d.busy) return; d.busy = label; d.err = ''; if (D === d) draw();
  try { await f(d); } catch (e) { d.err = e.message; }
  d.busy = ''; if (D === d) draw();
}
const look = () => run('찾는 중', find);
async function find(d) {
  const r = await call('', { op: 'find', biz_no: d.biz || d.f.biz_no }); Object.assign(d, { sites: r.sites, vans: r.vans, step: r.sites.length ? 'list' : 'form' }); d.f.biz_no = r.biz_no;
  // 관제에는 없지만 work 매장 목록에 있으면 그 정보로 빈칸을 채운다
  d.work = (S.raw || []).filter((s) => digits(s.bizNo) === r.biz_no); if (d.work.length === 1 && d.step === 'form') fromWork(d, d.work[0]);
}
function fromWork(d, s) {
  d.workId = s.id; const add = { address: s.address, owner_name: s.ceo }, one = s.people[0]; if (d.f.biz_name) add.sign_name = s.name; else add.biz_name = s.name;
  if (one) add[/^01/.test(digits(one.phone)) ? (/점장/.test(one.role) ? 'manager_phone' : 'owner_phone') : 'store_phone'] = one.phone;
  for (const [k, v] of Object.entries(add)) if (v && !d.f[k]) d.f[k] = v;
}
const readCert = (key) => run('AI가 등록증을 읽는 중', async (d) => {
  d.cert = key; let r; try { r = await call('', { op: 'read', key }); } catch (e) { if (d.step === 'start') d.step = 'form'; throw e; }
  if (d.id) { fill(d, r.fields); return; }
  d.f = { ...d.f, ...Object.fromEntries(Object.entries(r.fields).filter(([, v]) => v)) }; d.note = r.bad || 'AI가 읽은 내용이에요. 등록증과 같은지 보고 등록해 주세요.'; d.read = r.fields; d.biz = '';
  if (bizOk(d.f.biz_no)) await find(d); else d.step = 'form';
});
/** 있는 매장: 빈칸은 채우고, 다른 값은 고르게 한다 */
function fill(d, fields) { const m = mergeSite(d.f, fields, { auto: true, via: '', by: '', now: 0 }); d.differ = m.differ; d.f = Object.fromEntries([...Object.keys(FIELDS), 'aliases'].map((k) => [k, m.site[k] || ''])); d.note = 'AI가 읽은 내용으로 빈칸을 채웠어요. 확인하고 저장해 주세요.'; }
function edit(d, s) {
  d.id = s.id; d.site = s; d.step = 'form'; d.vans = s.vans; d.base = Object.fromEntries([...Object.keys(FIELDS).map((k) => [k, s[k] || '']), ['aliases', (s.aliases || []).join(', ')]]); d.f = { ...d.base }; d.cert = d.cert || s.cert || '';
  if (d.read) fill(d, d.read);
}
const save = () => run('저장하는 중', async (d) => {
  const f = d.id ? Object.fromEntries(Object.entries(d.f).filter(([k, v]) => v !== d.base[k])) : d.f, cert = d.cert && d.cert !== (d.site || {}).cert ? { cert: d.cert } : {};
  let r; try { r = await call('', d.id ? { op: 'put', id: d.id, ...f, ...cert } : { op: 'add', rid: d.rid, workId: d.workId, ...f, ...cert }); } catch (e) {
    if (e.code !== 'exists' || d.id || d.sites.length) throw e; d.biz = d.f.biz_no; await find(d); return;   // 그사이 등록됐거나 번호를 고쳐 적은 경우: 있는 매장을 보여 준다
  }
  d.step = 'done'; d.fresh = !d.id; d.site = r.site; d.id = r.site.id; d.read = null; d.note = ''; d.differ = []; await loadSites();
});

// ── 그리기 ─────────────────────────────────────────────────────────────
const inp = (k, o = {}) => { const v = D.f[k] || ''; return `<div class="f"><label for="s_${k}">${esc(o.label || FIELDS[k][0])}</label><input id="s_${k}" data-site="${k}" type="${o.type || 'text'}"${o.mode ? ` inputmode="${o.mode}"` : ''} autocomplete="off" maxlength="${k === 'aliases' ? 300 : FIELDS[k][1] + 10}" placeholder="${esc(o.ph || '')}" value="${esc(k === 'biz_no' ? fmtBiz(v) : /_phone$/.test(k) ? fmtPhone(v) : v)}"></div>`; };
const vanBox = () => `<div class="f"><span class="lb">TID와 VAN</span>${D.vans.length ? `<div class="pre">${D.vans.map((v) => esc([v.van.replace('_', ' '), 'TID ' + v.tid, v.serial].filter(Boolean).join(' · '))).join('\n')}</div>${D.sites.length > 1 || (D.site && D.site.sharedVan) ? '<small>사업자번호가 같은 지점들의 것을 모두 보여 줘요.</small>' : ''}` : '<small>van 사이트에 등록되면 여기에 저절로 나와요.</small>'}</div>`;
const lacks = (s) => (s.lacks.length ? `<div class="wh">남은 정보: ${esc(s.lacks.join(', '))}</div>` : '<div class="wh">정보가 모두 채워졌어요</div>');
const card = (s, btns) => `<div class="job"><div class="top"><span class="nm">${esc(s.name)}</span>${s.check ? '<span class="tag y">확인 필요</span>' : ''}</div><div class="wh">${esc([fmtBiz(s.biz_no), s.owner_name, s.address].filter(Boolean).join(' · '))}</div>${lacks(s)}<div class="acts">${btns}</div></div>`;
function draw() {
  const d = D, el = $('siteBox'); if (!d) return;
  const err = d.err ? `<div class="err" role="alert">${esc(d.err)}</div>` : '', wait = d.busy ? `<div class="warn" role="status">${esc(d.busy)}이에요</div>` : '', off = d.busy || d.photos.some((p) => p.busy) ? ' disabled' : '';
  const pic = `<div class="f"><div class="acts">${photoBtn('site', d.cert ? '등록증 다시 올리기' : '사업자등록증 사진')}</div>${d.photos.length ? photoBox(d.photos, 'site') : d.cert ? thumbs([d.cert]) : ''}</div>`;
  if (d.step === 'start') el.innerHTML = `<h2>매장 등록</h2><p>사업자번호로 먼저 찾아보고, 없으면 바로 등록해요.</p>
    <div class="f"><label for="s_find">사업자번호</label><div class="bar"><input id="s_find" data-site="biz" type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000-00-00000" value="${esc(d.biz)}"><button type="button" class="go" data-sdo="find"${off}>찾기</button></div></div>
    <div class="f"><span class="lb">또는 등록증을 찍어 올리면 AI가 읽어요</span></div>${pic}${wait}${err}`;
  else if (d.step === 'list') el.innerHTML = `<h2>이미 등록된 매장이에요</h2>${d.sites.map((s, i) => card(s, `<button type="button" class="mini on" data-sdo="use" data-i="${i}">이 매장 쓰기</button><button type="button" class="mini" data-sdo="edit" data-i="${i}">${d.read ? '등록증으로 빈칸 채우기' : '정보 보기·고치기'}</button>`)).join('')}
    <button type="button" class="link" data-sdo="branch">사업자번호가 같은 다른 지점 등록</button>${wait}${err}`;
  else if (d.step === 'done') el.innerHTML = `<h2>${esc(d.site.name)}</h2><div class="saved" role="status">${d.fresh ? '매장을 등록했어요.' : '저장했어요.'}</div>${lacks(d.site)}${vanBox()}
    <button type="button" class="go" data-sdo="use">${d.pick ? '이 매장 고르기' : '이 매장으로 업무 등록'}</button><div class="acts"><button type="button" class="mini" data-sdo="more">정보 더 적기</button><button type="button" class="mini" data-sdo="next">다른 매장 등록</button></div>${err}`;
  else {
    const same = !d.id && d.sites.length;
    el.innerHTML = `<h2>${d.id ? '매장 정보' : same ? '다른 지점 등록' : '새 매장 등록'}</h2>${d.site && d.site.check && !d.read ? '<div class="warn">AI가 등록증을 읽고 등록했어요. 등록증과 같은지 보고 저장해 주세요.</div>' : ''}${d.note ? `<div class="warn">${esc(d.note)}</div>` : ''}${pic}
    ${!d.id && d.work.length ? `<div class="f"><small>${d.work.length === 1 ? 'work에 있는 매장 정보로 빈칸을 채웠어요: ' + esc(d.work[0].name) : 'work에 사업자번호가 같은 매장이 있어요. 같은 매장이면 골라 주세요.'}</small>${d.work.length > 1 ? `<div class="pk">${d.work.slice(0, 6).map((s, i) => `<button type="button" class="mini" data-sdo="work" data-i="${i}" aria-pressed="${s.id === d.workId}">${esc([s.name, s.address].filter(Boolean).join(' · '))}</button>`).join('')}</div>` : ''}</div>` : ''}
    ${d.differ.map((x) => `<div class="warn">${esc(x.label)}: 지금은 "${esc(x.old)}", 등록증에는 "${esc(x.now)}"<div class="acts"><button type="button" class="mini" data-sdo="take" data-k="${x.k}">등록증 값으로 바꾸기</button></div></div>`).join('')}
    ${inp('biz_no', { mode: 'numeric', ph: '000-00-00000' })}${inp('biz_name', { label: '상호 (등록증에 적힌 이름)' })}
    <div class="two">${inp('owner_name')}${inp('branch_name', { label: same ? '지점명 (꼭 적어 주세요)' : '지점명', ph: '예: 노원점' })}</div>${inp('address')}
    <div class="two">${inp('store_phone', { type: 'tel' })}${inp('owner_phone', { type: 'tel' })}</div><div class="two">${inp('manager_phone', { type: 'tel' })}${inp('email', { type: 'email' })}</div>
    ${inp('sign_name', { label: '간판 이름 (상호와 다를 때)' })}${inp('aliases', { label: '매장 별명 (쉼표로 여러 개)', ph: '예: 노원 하늘, 하늘마트 2호' })}${inp('kind')}
    ${vanBox()}${wait}${err}<button type="button" class="go" data-sdo="save"${off}>${d.id ? '저장' : '매장 등록'}</button><small>사업자번호와 상호만 있으면 등록돼요. 나머지는 나중에 채워도 돼요.</small>`;
  }
}
const DO = {
  find: look, save,
  use(b) { const s = D.site && D.step === 'done' ? D.site : D.sites[Number(b.dataset.i)], pick = D.pick; $('site').close(); (pick || siteUI.use)(asStore(s)); },
  edit(b) { edit(D, D.sites[Number(b.dataset.i)]); draw(); },
  branch() { D.step = 'form'; D.f = { ...D.f, biz_name: D.f.biz_name || D.sites[0].biz_name, owner_name: D.f.owner_name || D.sites[0].owner_name }; draw(); },
  more() { edit(D, D.site); draw(); }, next() { openSite(); },
  work(b) { fromWork(D, D.work[Number(b.dataset.i)]); draw(); },
  take(b) { const x = D.differ.find((y) => y.k === b.dataset.k); D.f[x.k] = x.now; D.differ = D.differ.filter((y) => y !== x); draw(); },
};
export function setupSites() {
  const el = $('site');
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'siteX') el.close(); else if (b.dataset.sdo) DO[b.dataset.sdo](b); else if (b.dataset.unph === 'site') { D.photos = []; D.cert = (D.site || {}).cert || ''; draw(); } });
  el.addEventListener('input', (e) => { const k = e.target.dataset.site; if (!k) return; if (k === 'biz') D.biz = e.target.value; else D.f[k] = e.target.value; });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.dataset.site === 'biz') { e.preventDefault(); look(); } });
  el.addEventListener('change', async (e) => {
    if (e.target.dataset.ph !== 'site') return; const d = D, f = [...e.target.files].slice(0, 1); if (!f.length) return; d.photos = [];
    await addPhotos(f, d.photos, () => { if (D === d) draw(); }, undefined, FINE); const p = d.photos[0]; if (D === d && p && p.key) readCert(p.key);
  });
  el.addEventListener('close', () => { D = null; });
}

// ── 대화방에 올라온 등록증 ──────────────────────────────────────────────
/** 글에 "사업자등록증"이라고 적고 사진을 붙였으면 읽어서 등록한다. @return 등록증 말고 다른 내용도 있어 업무로도 읽어야 하면 true */
export const certMsg = (m) => S.sitesOn && m.photos && m.photos.length > 0 && saysCert(m.text);
export async function readCertMsg(m, draw, why) {
  const id = m.id; if (siteReading.has(id)) return; siteReading.add(id); why.delete(id); draw();
  let hit = false;
  for (const key of m.photos.slice(0, 3)) {
    try { const r = await call('', { op: 'msg', id, key }); if (!r.cert) continue; hit = true; if (r.bad) why.set(id, r.bad); else if (r.differ && r.differ.length) why.set(id, '등록된 정보와 다른 칸이 있어요: ' + r.differ.map((x) => x.label).join(', ') + '. 매장을 눌러 확인해 주세요'); } catch (e) { why.set(id, e.message); break; }
  }
  if (!hit && !why.has(id)) why.set(id, '사업자등록증 사진을 찾지 못했어요');
  siteReading.delete(id); await loadSites(); draw();
}
export const msgSites = async (id) => (await call('?msg=' + id)).sites;
export { onlyCert };
