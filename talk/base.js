/**
 * 💬 업무 메신저 화면 공용 — 서버 부르기, 매장 목록, 매장 고르기 칸, 사진 올리기
 *
 * 기존 화면(index.html, m/)과 브라우저 저장을 나눠 쓰지 않는다.
 *   ns_jobs / ns_stores 와 그 ETag 를 여기서 건드리면, 같은 PC 에 열린 work 탭이
 *   "바뀐 게 없음"(304)을 받아 새 업무를 놓친다. 메신저가 쓰는 이름은 모두 nstalk 로 시작한다.
 */
import { photoUrl, searchStores } from './job-rules.js';

export const S = { me: null, docs: false, links: {}, staff: [], products: [], cats: [], onProducts: null, sitesOn: false, sites: [], raw: null, stores: null, storesErr: '', onLogin: null, onStores: null };
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rid = () => Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join('');
export const comma = (v) => { const d = String(v || '').replace(/\D/g, ''); return d ? Number(d).toLocaleString('ko-KR') : ''; };
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isPhone = isIOS || /Android/i.test(navigator.userAgent);
export const store = { get(k) { try { return JSON.parse(localStorage.getItem('nstalk_' + k)); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem('nstalk_' + k, JSON.stringify(v)); } catch (_) {} } };

export class LoginNeeded extends Error {}
export async function api(path, init) {
  let res;
  try { res = await fetch('/api/talk' + path, { credentials: 'same-origin', cache: 'no-store', ...init }); } catch (_) { throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요'); }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { if (S.onLogin) S.onLogin(); throw new LoginNeeded('다시 로그인해 주세요. 적은 내용은 남아 있어요'); }
  if (!res.ok) { const e = new Error(j.message || '저장하지 못했어요. 다시 눌러 주세요'); e.code = j.error; throw e; }
  return j;
}
export const post = (b) => api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

/** 매장 등록 창에서 등록한 매장을 work 매장 목록에 섞는다. work 에 같은 매장이 있으면 그 매장의 별명으로만 더한다 */
export function withSites() {
  if (!S.raw) return; const by = new Map(S.sites.filter((s) => s.workId).map((s) => [s.workId, s])), ids = new Set(S.raw.map((s) => s.id));
  S.stores = [...S.raw.map((s) => { const x = by.get(s.id); return x ? { ...s, aliases: [...new Set([...s.aliases, x.name, ...x.aliases])].filter((n) => n && n !== s.name) } : s; }),
    ...S.sites.filter((s) => !ids.has(s.workId)).map((s) => ({ id: s.id, name: s.name, address: s.address, bizNo: s.biz_no, ceo: s.owner_name, code: '', aliases: [...new Set([...s.aliases, s.biz_name])].filter((n) => n && n !== s.name), people: s.phones.map(([role, phone]) => ({ name: '', role, phone })) }))];
}
/** 매장 목록: 기존 /api/stores 를 그대로 받고, 찾는 데 필요한 칸만 메신저 전용 캐시에 둔다 */
export async function loadStores() {
  const KEY = '/nstalk/stores2'; let box = null, tag = '';
  const done = () => { if (S.onStores) S.onStores(); };
  try {
    box = await caches.open('nstalk-stores');
    const hit = await box.match(KEY);
    if (hit) { tag = hit.headers.get('x-tag') || ''; S.raw = await hit.json(); withSites(); done(); }
  } catch (_) { box = null; }
  try {
    const res = await fetch('/api/stores', { credentials: 'same-origin', cache: 'no-store', headers: tag && S.stores ? { 'if-none-match': tag } : {} });
    if (res.status === 304) return;
    if (!res.ok) throw new Error(String(res.status));
    const d = await res.json(), gone = new Set((d.deleted || []).map((x) => String((x && x.id) || x)));
    S.raw = (d.stores || []).filter((s) => s && s.id && !gone.has(String(s.id))).map((s) => ({
      id: String(s.id), name: s.name || s.storeName || '', address: s.address || s.addr || '', bizNo: s.bizNo || s.biz || s.bizno || '',
      ceo: s.ceo || s.ceoName || '', code: s.code || '', aliases: Array.isArray(s.aliases) ? s.aliases : [],
      people: (Array.isArray(s.contacts) ? s.contacts : []).filter((c) => c && c.phone).slice(0, 8).map((c) => ({ name: c.name || '', role: c.role || c.title || '', phone: c.phone })),
    }));
    S.storesErr = ''; withSites();
    if (box) box.put(KEY, new Response(JSON.stringify(S.raw), { headers: { 'content-type': 'application/json', 'x-tag': res.headers.get('etag') || '' } })).catch(() => {});
  } catch (_) { if (!S.stores) S.storesErr = '매장 목록을 받지 못했어요. 새로고침해 주세요'; }
  done();
}
/**
 * 상품 목록(/api/products, 화면은 /products/) — 장비 이름을 적을 때 골라 넣는다.
 * 목록이 아직 없거나 받지 못해도 직접 적을 수 있으니 조용히 넘어간다.
 */
export async function loadProducts() {
  try {
    const res = await fetch('/api/products', { credentials: 'same-origin' }); if (!res.ok) return;
    const d = await res.json(); S.cats = (d.categories || []).filter((c) => c.equipment).map((c) => c.name); const eq = new Set(S.cats);
    S.products = (d.items || []).filter((p) => p && p.name && !p.hidden && eq.has(p.category));
    if (S.onProducts) S.onProducts();
  } catch (_) { /* 직접 적는다 */ }
}
/** 분류·장비명·모델명·제조사를 띄어 써서 찾는다. cat 을 주면 그 분류 안에서만 */
export function findProducts(q, limit = 8, cat = '') {
  const flat = (s) => String(s || '').toLowerCase().replace(/[\s\-_]+/g, '');
  const ks = String(q || '').split(/\s+/).map(flat).filter(Boolean); if (!ks.length && !cat) return [];
  return S.products.filter((p) => !cat || p.category === cat).map((p) => { const n = flat(p.name), all = n + flat(p.spec) + flat(p.model) + flat(p.maker) + flat(p.category) + flat(p.code); return { p, s: ks.every((k) => all.includes(k)) ? (!ks.length ? 1 : flat(p.category).startsWith(ks[0]) ? 4 : n.startsWith(ks[0]) || flat(p.model).startsWith(ks[0]) ? 3 : n.includes(ks[0]) ? 2 : 1) : 0 }; })
    .filter((x) => x.s).sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name, 'ko')).slice(0, limit).map((x) => x.p);
}
export const forget = async () => { S.stores = S.raw = null; S.sites = []; try { await caches.delete('nstalk-stores'); } catch (_) {} };

export function picker(host, ph, onPick) {
  host.innerHTML = `<div class="ac"><input type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-label="${esc(ph)}" placeholder="${esc(ph)}"><ul role="listbox" hidden></ul></div>`;
  const inp = host.querySelector('input'), ul = host.querySelector('ul'); let list = [], cur = -1;
  const show = () => {
    const q = inp.value.trim();
    list = q && S.stores ? searchStores(S.stores, q, 12) : []; cur = list.length ? 0 : -1;
    ul.innerHTML = list.map((s, i) => `<li role="option" data-i="${i}" aria-selected="${i === cur}"><b>${esc(s.name)}</b><small>${esc([s.address, s.ceo].filter(Boolean).join(' · '))}</small></li>`).join('')
      || (q ? `<li data-i="-1">${S.stores ? '맞는 매장이 없어요. 지역이나 대표자 이름으로도 찾아보세요' : esc(S.storesErr || '매장 목록을 받는 중이에요')}</li>` : '');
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

/** 창을 연다. PC 에서 개선 요청 창이 떠 있으면 뒤를 막지 않게 연다 (그래야 연 화면도 캡처할 수 있다) */
export function showDlg(d) { if (d.open) return; const i = $('idea'); if (i && i.open && !i.matches(':modal')) d.show(); else d.showModal(); }

// ── 사진 ───────────────────────────────────────────────────────────────
/** 등록증이 있을 수 있는 사진의 긴 변. 1600 이하에서는 AI 가 "푸른들" 을 "프론들" 로 읽었고, 같은 사진을 2100 으로 키우면 맞게 읽었다 (2026-12-29) */
export const FINE = 2100;
/** 긴 변 1600px(side) JPEG 로 줄인다 (위치 정보 같은 부가 정보도 이때 빠진다). FINE 이면 작은 사진을 키우기도 한다 */
export async function shrink(file, side = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const big = Math.max(img.naturalWidth, img.naturalHeight), k = side === FINE && big >= 900 ? side / big : Math.min(1, side / big), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82)); if (!b) throw 0; return b;
  } finally { URL.revokeObjectURL(url); }
}
/** 고른 사진을 바로 올리고 목록(list)에 넣는다. draw 는 바뀔 때마다 부른다 */
export async function addPhotos(files, list, draw, url = '/api/talk/photo', side) {
  const jobs = [...files].slice(0, 10 - list.length).map((f) => { const it = { busy: true, name: f.name }; list.push(it); return [f, it]; });
  draw();
  for (const [f, it] of jobs) {
    try {
      const b = await shrink(f, side); it.src = URL.createObjectURL(b);
      const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg' }, body: b }), j = await res.json().catch(() => ({}));
      if (!res.ok || !j.key) throw new Error(j.message || '');
      it.key = j.key;
    } catch (e) { it.err = e.message || '이 사진은 올리지 못했어요'; }
    it.busy = false; draw();
  }
}
export const photoKeys = (list) => list.filter((p) => p.key).map((p) => p.key);
export const photoBox = (list, name) => `<div class="phs">${list.map((p, i) => `<span class="ph${p.err ? ' bad' : ''}">${p.src ? `<img src="${esc(p.src)}" alt="고른 사진 ${i + 1}">` : ''}${p.busy ? '<i>올리는 중</i>' : p.err ? '<i>실패</i>' : ''}<button type="button" data-unph="${name}" data-i="${i}" aria-label="사진 ${i + 1} 빼기">×</button></span>`).join('')}</div>`;
export const photoBtn = (name, label = '사진') => `<label class="mini"><input type="file" accept="image/*" multiple data-ph="${name}">${esc(label)}</label>`;
export const thumbs = (keys) => (keys && keys.length ? `<div class="phs">${keys.map((k, i) => `<button type="button" class="ph" data-view="${esc(k)}" aria-label="사진 ${i + 1} 크게 보기"><img src="${esc(photoUrl(k))}" alt="" loading="lazy"></button>`).join('')}</div>` : '');
