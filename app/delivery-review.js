/* ═══════════════════════════════════════════════════════════════════════
 * 🚚 택배 발송 확인 (PC, 소모품 화면) — 2026-12-22
 *   택배방 발송완료 메시지를 줄마다 매장·품목·수량으로 풀어 보여 주고,
 *   담당 직원이 한 번 확인하면 소모품 작업을 완료(또는 완료로 새 등록)한다.
 *     - 코드가 확신한 줄: 미리 체크됨
 *     - AI 가 고른 줄:    매장은 채워지지만 직원이 체크해야 함
 *     - 못 고른 줄:       직원이 매장을 고름
 *   계산: app/delivery-match.js   서버: functions/api/delivery.js
 *   LINE 으로는 아무것도 보내지 않는다.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  const M = window.DeliveryMatch;
  const SHOW_DAYS = 3;                       // 이보다 오래된 발송완료는 이미 손으로 등록했을 것이라 보여 주지 않음
  const REFRESH_MS = 5 * 60 * 1000;
  const E = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const toast = (m) => { try { showToast(m); } catch (_) {} };
  const KIND = { pos: '3" POS용지', van: '2" 단말용지', tag: '프라이스텍' };
  const MODES = { support: '🎁 지원', prepaid: '💰 선불', postpaid: '📌 후불' };
  const PLAN = { finish: ['등록된 작업 완료', '#15803d'], new: ['새로 등록 + 완료', '#1d4ed8'], already: ['이미 완료됨', '#6b7280'], pick: ['매장 고르기', '#b45309'] };

  let _data = null, _rows = [], _requests = [], _loadedAt = 0, _loading = null, _aiNote = '', _asking = false, _saving = false;
  let _index = null, _indexSrc = '';
  const _state = {};                          // rowKey → 직원이 바꾼 값 { on, storeId, kind, qty, mode }

  const hhmm = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ');
  const isDone = (j) => (window._isJobEffectivelyDone || window._isJobDone || (() => false))(j);

  function index() {
    const stores = getStores() || [];
    const sig = stores.length + '|' + (window._bigGet ? (window._bigGet('ns_stores') || '').length : 0);
    if (!_index || sig !== _indexSrc) { _index = M.buildIndex(stores); _indexSrc = sig; }
    return _index;
  }

  // 화면 동기화(20~30초)마다 다시 불리므로, 작업·매장·답이 그대로면 계산을 건너뛴다
  let _lastJobs = null, _dirty = true;
  function rebuild(onlyIfChanged) {
    if (!_data) return;
    const raw = window._bigGet ? window._bigGet('ns_jobs') : null;
    if (onlyIfChanged && !_dirty && raw === _lastJobs) return;
    _lastJobs = raw; _dirty = false;
    const handled = new Set(_data.handled || []);
    const picks = Object.assign({}, _data.picks);
    const o = { messages: _data.messages, index: index(), jobs: getJobs() || [], names: _data.names, handled, picks, isDone, sinceMs: Date.now() - SHOW_DAYS * 86400000 };
    _rows = M.buildRows(o);
    _requests = M.openRequests({ messages: _data.messages, index: o.index, sinceMs: Date.now() - 7 * 86400000 }, _rows);
    // 직원이 바꾼 값 다시 얹기 → 처리 방법도 다시 계산
    const supplies = o.jobs.filter((j) => j && M.jobKind(j)), claimed = new Set();
    for (const r of _rows) {
      const s = _state[r.key] || {};
      if (s.storeId) { r.storeId = s.storeId; r.how = 'staff'; }
      if (s.kind) r.kind = s.kind;
      if (s.qty != null) r.qty = s.qty;
      Object.assign(r, M.planFor(r, supplies, isDone, claimed));
      r.mode = s.mode || 'support';
      const sureNow = (r.how === 'sure' && r.clear) || (r.how === 'staff');
      r.on = s.on != null ? s.on : (sureNow && r.qty > 0 && !!r.storeId);
      if (!r.storeId || !(r.qty > 0)) r.on = false;
    }
  }

  async function load(force) {
    if (!M || typeof getStores !== 'function') return;
    if (!force && _data && Date.now() - _loadedAt < REFRESH_MS) { rebuild(true); renderBanner(); return; }
    if (_loading) return _loading;
    _loading = (async () => {
      try {
        const r = await fetch('/api/delivery');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        _data = await r.json(); _loadedAt = Date.now();
        rebuild();
      } catch (e) { console.warn('[택배 확인] 불러오기 실패', e); }
      finally { _loading = null; }
      renderBanner();
    })();
    return _loading;
  }

  function renderBanner() {
    const host = $('supplieshubFilters') && $('supplieshubFilters').closest('.hub-actbar');
    if (!host) return;
    let el = $('deliveryBanner');
    if (!el) { el = document.createElement('div'); el.id = 'deliveryBanner'; host.parentNode.insertBefore(el, host); }
    const n = _rows.length, need = _rows.filter((r) => !r.on).length;
    const sig = n + '|' + need + '|' + _requests.length;
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.innerHTML = !n ? '' : `<div style="display:flex;align-items:center;gap:10px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:10px;padding:10px 14px;margin-bottom:12px">
      <span style="font-size:13px;font-weight:800;color:#1e3a8a">🚚 택배방 발송완료 ${n}줄이 확인을 기다려요</span>
      <span style="font-size:11.5px;color:#475569">${need ? `${need}줄은 매장이나 수량을 봐 주세요` : '매장과 상품을 모두 찾았어요'}</span>
      <span style="flex:1"></span>
      <button class="btn btn-primary btn-sm" onclick="openDeliveryReview()" style="font-size:12px;padding:6px 14px;font-weight:800">확인하기</button></div>`;
  }

  // ── AI 에게 묻기: 코드가 못 정했고 아직 답이 없는 줄만 ──
  async function askAI() {
    if (_asking) return;
    const todo = _rows.filter((r) => r.how === 'none' && r.cands.length && !(r.key in (_data.picks || {})));
    if (!todo.length) return;
    _asking = true; _aiNote = `AI가 매장 ${todo.length}줄을 찾는 중이에요…`; renderBody();
    try {
      for (let i = 0; i < todo.length; i += 12) {
        const rows = todo.slice(i, i + 12).map((r) => ({
          key: r.key, written: r.written,
          cands: r.cands.slice(0, 8).map((c, k) => ({ id: c.id, name: c.name, addr: c.addr, open: c.open, used: r.used[k] })),
          examples: r.examples.map((x) => ({ written: x.written, storeName: x.storeName })),
        }));
        const res = await fetch('/api/delivery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'match', rows }) });
        const d = await res.json().catch(() => ({}));
        if (!d.ok) { _aiNote = (d.message || 'AI 답을 받지 못했습니다.') + ' 매장을 직접 골라 주세요.'; return; }
        Object.assign(_data.picks, d.picks);
      }
      _aiNote = '';
    } catch (e) { _aiNote = 'AI 답을 받지 못했습니다. 매장을 직접 골라 주세요.'; }
    finally { _asking = false; rebuild(); renderBody(); renderBanner(); }
  }

  // ── 화면 ──
  function ensureModal() {
    if ($('deliveryModal')) return;
    const w = document.createElement('div');
    w.innerHTML = `<div class="modal-overlay" id="deliveryModal">
      <div class="modal" style="max-width:980px;width:97%;max-height:92vh;display:flex;flex-direction:column;padding:0;overflow:hidden">
        <div style="display:flex;align-items:center;gap:8px;padding:13px 16px;border-bottom:1px solid var(--gray-200)">
          <span style="font-size:15px;font-weight:800">🚚 택배 발송 확인</span>
          <span id="deliverySub" style="font-size:12px;color:var(--gray-500)"></span><span style="flex:1"></span>
          <button class="modal-close" onclick="closeModal('deliveryModal')" style="position:static;font-size:18px;background:transparent;border:none;cursor:pointer;color:var(--gray-500)">✕</button>
        </div>
        <div id="deliveryBody" style="overflow:auto;flex:1;padding:12px 16px;min-height:260px"></div>
        <div style="display:flex;align-items:center;gap:10px;padding:12px 16px;border-top:1px solid var(--gray-200)">
          <span id="deliveryNote" style="font-size:12px;color:var(--gray-600);flex:1"></span>
          <button class="btn btn-outline" onclick="closeModal('deliveryModal')" style="height:40px">나중에</button>
          <button class="btn btn-primary" id="deliveryOk" onclick="deliveryConfirm()" style="height:40px;font-weight:800;padding:0 20px">확인하고 완료</button>
        </div>
      </div></div>`;
    document.body.appendChild(w.firstElementChild);
    if (window.Autocomplete) window.Autocomplete.register('dlvStore', {
      search: (q) => (q && window._searchStores ? window._searchStores(q, 8) : []),
      renderItem: (s) => `<div style="padding:7px 10px"><div style="font-size:12.5px;font-weight:700">${E(s.name || s.storeName)}</div><div style="font-size:11px;color:var(--gray-500)">${E((s.addr || s.address || '').slice(0, 44))}</div></div>`,
      onPick: (s, key) => { const r = _rows[Number(key)]; if (r) set(r, { storeId: s.id, on: true, search: false }); },
      emptyMessage: '맞는 매장이 없어요. 2글자 이상 적어 주세요',
    });
    $('deliveryBody').addEventListener('change', onChange);
    $('deliveryBody').addEventListener('click', onClick);
  }

  function set(r, patch) { _state[r.key] = Object.assign({}, _state[r.key], patch); rebuild(); renderBody(); renderBanner(); }
  function onChange(ev) {
    const t = ev.target, r = _rows[Number(t.dataset.i)]; if (!r || !t.dataset.f) return;
    if (t.dataset.f === 'on') set(r, { on: t.checked });
    else if (t.dataset.f === 'store') { if (t.value === '?') set(r, { search: true }); else set(r, { storeId: t.value, on: !!t.value }); }
    else if (t.dataset.f === 'qty') set(r, { qty: Math.max(0, parseInt(t.value, 10) || 0) });
    else set(r, { [t.dataset.f]: t.value });
  }
  function onClick(ev) {
    const b = ev.target.closest('[data-skip]'); if (!b) return;
    const r = _rows[Number(b.dataset.skip)];
    if (r && confirm(`이 줄을 택배 등록에서 뺄까요?\n\n${r.line}`)) save([Object.assign({}, r, { result: 'skip' })]);
  }

  function rowHtml(r, i) {
    const store = _index.find((s) => s.id === r.storeId);
    const tag = { sure: ['자동으로 찾음', '#15803d', '#DCFCE7'], ai: ['AI 추천 · 확인해 주세요', '#6d28d9', '#EDE9FE'], staff: ['직접 고름', '#1d4ed8', '#DBEAFE'], none: ['매장을 골라 주세요', '#b45309', '#FEF3C7'] }[r.how];
    const opts = r.cands.slice(0, 8).slice(); if (store && !opts.some((c) => c.id === store.id)) opts.unshift(store);
    const searching = (_state[r.key] || {}).search;
    const [planTxt, planColor] = PLAN[r.plan];
    const qtyDiff = r.plan === 'finish' && r.jobQty && r.jobQty !== r.qty ? `<div style="font-size:10.5px;color:#b45309">등록은 ${r.jobQty}, 발송은 ${r.qty}</div>` : '';
    const storeCell = searching
      ? `<div style="position:relative"><input id="dlvStoreInput-${i}" autocomplete="off" placeholder="매장명, 지역으로 찾기" style="width:100%;height:32px;padding:0 8px;border:1px solid var(--gray-300);border-radius:6px;font-size:12.5px"
           oninput="Autocomplete.live('dlvStore','${i}',this)" onfocus="Autocomplete.live('dlvStore','${i}',this)" onkeydown="Autocomplete.key('dlvStore','${i}',event)" onblur="setTimeout(()=>Autocomplete.hide('dlvStore','${i}'),200)">
         <div id="dlvStoreSuggest-${i}" style="display:none;background:#fff;border:1px solid var(--gray-300);border-radius:6px;max-height:240px;overflow-y:auto;margin-top:2px"></div></div>`
      : `<select data-i="${i}" data-f="store" style="width:100%;height:32px;padding:0 8px;font-size:12.5px;font-weight:700">
           <option value="" ${r.storeId ? '' : 'selected'}>매장을 골라 주세요</option>
           ${opts.map((c) => `<option value="${E(c.id)}" ${c.id === r.storeId ? 'selected' : ''}>${E(c.name)}</option>`).join('')}
           <option value="?">🔍 다른 매장 찾기…</option></select>`;
    return `<tr style="border-bottom:1px solid var(--gray-100);background:${r.on ? '#fff' : '#FFFDF5'}">
      <td style="padding:8px 6px;text-align:center"><input type="checkbox" data-i="${i}" data-f="on" ${r.on ? 'checked' : ''} ${r.storeId && r.qty > 0 ? '' : 'disabled'} style="width:17px;height:17px" aria-label="이 줄 확인"></td>
      <td style="padding:8px 6px;font-size:12.5px"><div style="font-weight:700">${E(r.line)}</div><div style="font-size:11px;color:var(--gray-500)">${E(hhmm(r.ts))} ${E(r.sender)}${r.via ? ' · ' + E(r.via) : ''}</div></td>
      <td style="padding:8px 6px;min-width:230px">${storeCell}<span style="display:inline-block;margin-top:3px;font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:9px;color:${tag[1]};background:${tag[2]}">${tag[0]}</span>${store && store.addr ? ` <span style="font-size:10.5px;color:var(--gray-500)">${E(store.addr.slice(0, 24))}</span>` : ''}</td>
      <td style="padding:8px 6px;white-space:nowrap"><select data-i="${i}" data-f="kind" style="width:112px;height:32px;padding:0 6px;font-size:12px">${Object.keys(KIND).map((k) => `<option value="${k}" ${k === r.kind ? 'selected' : ''}>${E(KIND[k])}</option>`).join('')}</select>
        <input data-i="${i}" data-f="qty" inputmode="numeric" value="${r.qty || ''}" aria-label="수량" style="width:44px;height:32px;padding:0 6px;text-align:right;border:1.5px solid var(--gray-200);border-radius:8px;font-size:12.5px"> <span style="font-size:11.5px">${E(r.unit)}</span>
        ${r.plan === 'new' ? `<select data-i="${i}" data-f="mode" style="width:84px;height:32px;padding:0 6px;font-size:12px">${Object.keys(MODES).map((k) => `<option value="${k}" ${k === r.mode ? 'selected' : ''}>${MODES[k]}</option>`).join('')}</select>` : ''}</td>
      <td style="padding:8px 6px;font-size:11.5px;font-weight:700;color:${planColor}">${planTxt}${qtyDiff}</td>
      <td style="padding:8px 4px"><button type="button" data-skip="${i}" title="택배 등록에서 빼기" style="border:1px solid var(--gray-200);background:#fff;border-radius:6px;font-size:11px;color:var(--gray-500);cursor:pointer;padding:4px 7px">빼기</button></td></tr>`;
  }

  function renderBody() {
    const el = $('deliveryBody'); if (!el || !$('deliveryModal').classList.contains('show')) return;
    const on = _rows.filter((r) => r.on).length;
    $('deliverySub').textContent = _rows.length ? `${_rows.length}줄 · 확인된 줄 ${on}` : '';
    $('deliveryNote').textContent = _aiNote || '매장과 발송 상품이 맞는지 보고 한 번만 눌러 주세요.';
    const ok = $('deliveryOk'); ok.disabled = !on || _saving; ok.textContent = _saving ? '저장 중…' : `${on}줄 확인하고 완료`;
    const head = ['', 'LINE에 적힌 발송완료', '매장', '상품', '처리', ''].map((h) => `<th style="padding:6px;text-align:left;font-size:11px;color:var(--gray-500)">${h}</th>`).join('');
    el.innerHTML = (_rows.length ? `<table style="width:100%;border-collapse:collapse"><thead><tr style="border-bottom:1px solid var(--gray-200)">${head}</tr></thead><tbody>${_rows.map(rowHtml).join('')}</tbody></table>`
      : '<div style="padding:50px;text-align:center;color:var(--gray-500);font-size:13px">확인할 발송완료가 없어요 ✅</div>')
      + (_requests.length ? `<div style="margin-top:16px;padding:11px 13px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:9px"><div style="font-size:12.5px;font-weight:800;color:#92400e;margin-bottom:5px">요청은 있는데 발송완료에서 못 찾은 것 ${_requests.length}건</div>
        ${_requests.map((q) => `<div style="font-size:12px;color:var(--gray-700);padding:2px 0">${E(hhmm(q.ts))} ${E(q.sender)}: ${E(q.text.replace(/\s*\n\s*/g, ' ').slice(0, 90))}</div>`).join('')}</div>` : '');
    const i = _rows.findIndex((r) => (_state[r.key] || {}).search);
    if (i >= 0) { const inp = $('dlvStoreInput-' + i); if (inp && document.activeElement !== inp) inp.focus(); }
  }

  window.openDeliveryReview = async function () {
    ensureModal(); showModal('deliveryModal');
    $('deliveryBody').innerHTML = '<div style="padding:50px;text-align:center;color:var(--gray-500);font-size:13px">불러오는 중…</div>';
    await load(true); renderBody(); askAI();
  };

  // ── 저장: 서버에 먼저 "내가 확인함"을 남기고(두 번 등록 방지) 작업을 고친다 ──
  async function save(rows) {
    if (_saving || !rows.length) return;
    if (window._storageHydrated && !window._storageHydrated()) { toast('작업 목록을 아직 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요'); return; }
    _saving = true; renderBody();
    const who = (window._currentUserName && window._currentUserName()) || '';
    try {
      const res = await fetch('/api/delivery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'confirm', by: who,
        rows: rows.map((r) => ({ key: r.key, written: r.written, storeId: r.storeId, storeName: (_index.find((s) => s.id === r.storeId) || {}).name || '', result: r.result || 'done' })) }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.message || ('HTTP ' + res.status));
      const ok = new Set(d.accepted);
      const mine = rows.filter((r) => ok.has(r.key) && r.result !== 'skip');
      if (mine.length) applyJobs(mine, who);
      _data.handled = (_data.handled || []).concat(rows.map((r) => r.key));
      const taken = (d.taken || []).length;
      toast(rows[0].result === 'skip' ? '택배 등록에서 뺐어요' : `✅ 택배 ${mine.length}건 완료${taken ? ` · ${taken}건은 다른 직원이 먼저 확인했어요` : ''}`);
    } catch (e) { toast('저장하지 못했어요. 다시 눌러 주세요 (' + String(e.message || e).slice(0, 60) + ')'); }
    finally { _saving = false; rebuild(); renderBody(); renderBanner(); }
  }
  window.deliveryConfirm = () => save(_rows.filter((r) => r.on));

  function applyJobs(rows, who) {
    const jobs = getJobs() || [], now = new Date().toISOString();
    const ts = typeof window._kstDateTimeStr === 'function' ? window._kstDateTimeStr() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
    rows.forEach((r, n) => {
      if (r.plan === 'already') return;                                    // 이미 끝난 작업은 그대로 둔다
      const doneText = `발송완료${r.via ? ' (' + r.via + ')' : ''} · LINE ${hhmm(r.ts)} ${r.sender}`.trim();
      const rid = 'TR-dlv-' + Date.now().toString(36) + '-' + n + Math.random().toString(36).slice(2, 5);
      let job = r.plan === 'finish' ? jobs.find((j) => j.id === r.jobId) : null;
      if (job) {
        job = Object.assign({}, job);
        const th = window._threadMigrate ? window._threadMigrate((job.thread || []).slice()) : (job.thread || []).slice();
        const roots = th.filter((e) => e.parentId == null);
        const openRoots = roots.filter((x) => !th.some((e) => e.parentId === x.threadId && e.status === '완료'));
        if (openRoots.length) openRoots.forEach((x, k) => th.push({ ts, author: who, status: '완료', text: doneText, threadId: rid + '-d' + k, parentId: x.threadId }));
        else if (!roots.length) th.push({ ts, author: who, status: '요청접수', text: r.line, threadId: rid, parentId: null }, { ts, author: who, status: '완료', text: doneText, threadId: rid + '-d', parentId: rid });
        job.thread = th;
        if (r.qty !== r.jobQty) job.supplyQty = r.qty;
        jobs[jobs.findIndex((j) => j.id === job.id)] = job;
      } else {
        const s = (getStores() || []).find((x) => x.id === r.storeId) || {};
        const summary = `${KIND[r.kind]} ${MODES[r.mode]} ${r.qty}${r.unit}`;
        job = {
          id: 'JOB-' + Date.now().toString(36).toUpperCase() + n + Math.random().toString(36).slice(2, 4).toUpperCase(),
          type: M.TYPE[r.kind], category: 'supplies', storeName: s.name || '', store: s.name || '', storeId: r.storeId, unregistered: false, address: s.addr || s.address || '',
          contactName: '', contactRole: '', contactPhone: '', supplyMode: r.mode, amount: 0, supplyQty: r.qty, supplyUnit: r.unit,
          arDueDate: r.mode === 'postpaid' ? '' : undefined,
          thread: [{ ts, author: who, status: '요청접수', text: summary, threadId: rid, parentId: null }, { ts, author: who, status: '완료', text: doneText, threadId: rid + '-d', parentId: rid }],
          notes: '', createdAt: Date.now(), createdBy: who,
        };
        jobs.unshift(job);
      }
      Object.assign(job, { status: '완료', completed: true, completedAt: now, doneAt: now, completedBy: who, shipDate: r.day, deliveryKey: r.key, lineRaw: job.lineRaw || r.line });
    });
    saveJobs(jobs);
    try { if (typeof pushJobsToCloud === 'function') pushJobsToCloud({ toast: false }); } catch (_) {}
    try { window.renderSuppliesHub(); } catch (_) {}
    try { hydrateDashboardJobs(); } catch (_) {}
  }

  // ── 소모품 화면을 열 때 불러오기 ──
  const prev = window.renderSuppliesHub;
  if (typeof prev === 'function') window.renderSuppliesHub = function () { const r = prev.apply(this, arguments); const s = $('screen-supplieshub'); if (s && s.offsetParent !== null) load(false); return r; };
})();
