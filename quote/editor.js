/**
 * 📄 견적서 화면 (2026-12-24) — work 의 '견적 작성' 화면(#screen-quote) 안에 그린다. 규칙은 docs/QUOTES.md
 *
 * mountQuotes(el, host) — host 는 이 화면이 밖에서 빌려 쓰는 것
 *   { api(경로, 본문?) → JSON (실패하면 message 를 담은 Error), photo(url) → Blob|null, me() → 이름,
 *     searchStores(q) → [{id,name,…}], store(id) → 매장, ac: Autocomplete, linkUrl(token) → 고객 주소, copy(글), save(blob, 이름),
 *     asked: { id, job, store, name, text } | null — 메신저 업무가 넘겨준 것,
 *     canShare(파일?) → 휴대폰 공유창을 쓸 수 있는가, share({title,text,url|files}) }
 */
import { FROM_KEYS, PARTS, blankQuote, cleanGuide, cleanQuote, live, missing, ordered, noPrice, priceKey, publicDoc, addDays, dayText, sumParts, today, totals, won, VALID_DAYS } from './core.js';
import { drawPages, fileName, pdfFile, printPages, toImage } from './pdf.js';
import { docFile, fill, fromQuote, holds, parseTemplate, readTerms, valuesOf } from './contract.js';
import { APART, INCLUDED, KIT, MONTHLY, choices, hear, kindOf, placeOf, slotOf, tidy } from './listen.js';
import { SECTIONS, SOFTS, labelOf, partOf, pickList, rowName, rowOf, secOf } from './sections.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FROM_LABEL = { name: '상호', ceo: '대표', biz: '사업자번호', address: '주소', phone: '전화', account: '입금 계좌' };
const numText = (v) => (v == null || v === '' ? '' : won(Number(String(v).replace(/[^0-9]/g, '')) || 0));

export async function mountQuotes(el, host) {
  const S = { list: [], presets: [], preset: null, items: [], words: [], hear: '', heard: '', undo: null, pick: null, mic: null, terms: '', termSay: '', suppliers: [], templates: [], guide: [], kept: {}, admin: false, q: blankQuote(), version: 0, link: null, dirty: false, tab: 'quote', find: '', tpl: '', typed: {}, cdirty: false, next: null, busy: false, fail: '', file: null };
  const isPhone = /Android|iPhone|iPad/i.test(navigator.userAgent), phone = () => isPhone || window.innerWidth <= 640;
  const by = new Map(), pics = new Map(), $ = (s) => el.querySelector(s);
  const photoOk = (id) => { const x = by.get(id); return !!(x && x.photo && x.photo.out); };
  const doc = () => publicDoc({ ...S.q, items: S.q.items.map((x) => (x.name ? x : { ...x, name: x.kind })) }, photoOk);   // 아직 고르지 않은 줄은 말한 이름으로 미리 보여 준다 (그대로는 내보낼 수 없다)

  el.classList.add('qt');
  el.innerHTML = '<p class="qt-say">불러오는 중이에요</p>';
  try { take(await host.api('/api/quotes')); } catch (e) { el.innerHTML = `<p class="qt-say">${esc(e.message)}</p>`; return; }
  function take(r) {
    for (const k of ['list', 'items', 'words', 'presets', 'suppliers', 'guide', 'admin']) if (k in r) S[k] = r[k];
    if (r.templates) { S.src = r.templates; S.templates = r.templates.map(parseTemplate).filter(Boolean); }
    if (r.items) { by.clear(); r.items.forEach((x) => by.set(x.ref, x)); }
  }
  const fresh = () => { const q = blankQuote(); q.staff.name = host.me() || ''; if (S.suppliers.length === 1) q.from = { ...S.suppliers[0] }; return q; };   // 회사가 여럿이면 직원이 고른다
  function open(r) {
    S.q = r ? cleanQuote(r.quote) : fresh();
    // 줄 이름이 없거나 예전 이름인 품목을 지금의 표에 맞춘다. 같은 줄이 이미 있으면 따로 둔다
    for (const x of S.q.items) { const k = rowName(x.kind || kindOf(x.name), x.kind || x.name), t = rowOf(k); if (k && (!t || !!t.month === !!x.month) && k !== x.kind) x.kind = k; } S.version = r ? r.version : 0; S.link = r ? r.link : null;
    const c = (r && r.contract) || {}; S.tpl = c.tpl || (S.templates[0] ? S.templates[0].name : ''); S.typed = c.values || {};
    S.dirty = S.cdirty = false; S.next = S.file = S.undo = S.pick = S.preset = null; S.kept = {}; S.fail = ''; S.sw = ''; S.open = {}; S.posQ = null; S.hear = S.heard = S.terms = S.termSay = ''; if (!r) S.tab = 'quote'; draw();
  }

  // ── 고르기: 줄마다 말한 것(kind)에 맞는 상품을 찾아 둔다. 목록에 있는 것만 후보가 된다 ──
  const side = new WeakMap();   // 줄 → { cands, key, notes, said(가격을 말했다) }. 저장하지 않고 다시 찾는다
  const info = (x) => { if (!side.has(x)) { const f = x.kind ? choices(x.kind, x.used, S.items, S.words) : { cands: [], key: '' }; side.set(x, { cands: f.cands, key: f.key, one: f.state === 'one' ? f.item : null, notes: f.note ? [f.note] : [] }); } return side.get(x); };
  function put(x, ref, learn) {
    const it = by.get(ref), n = info(x), r = rowOf(x.kind); if (!it) return;
    // 용도로 나눈 줄(정육용 저울, 전동 계산대)은 그 이름을 두고 모델을 규격에 적는다
    const name = tidy(it.name).replace(/^신\)\s*/, ''), model = r && r.as ? [r.cat === '전자저울' || !it.spec ? name : '', it.spec].filter(Boolean).join(' ') : '';
    Object.assign(x, { ref, name: model ? r.as : name, spec: model || it.spec, photo: it.photo ? ref : null, used: x.used || it.cond === '중고' }); if (x.inc) x.price = 0; else if (!n.said) { x.price = it.price; x.free = false; }
    if (learn && n.key) { S.words = [{ w: n.key, ref }, ...S.words.filter((p) => p.w !== n.key || p.ref !== ref)]; host.api('/api/quotes', { op: 'word', w: n.key, ref }).catch(() => {}); }
  }
  const line = (kind, qty, used) => ({ ref: '', name: '', spec: '', qty, price: null, free: false, photo: null, kind, used: !!used, ...(MONTHLY.has(kind) ? { month: true } : {}) });
  /** 관리자가 적어 둔 대략 가격. 용도로 나눈 줄은 따로 적은 것이 없으면 함께 쓰는 옛 줄의 값 */
  const guideOf = (kind) => { const r = rowOf(kind) || {}, g = (k) => k && S.guide.find((y) => y.kind === k); return g(kind) || g(r.base); };
  /** 표의 줄을 채운다. 상품이 정해지지 않아도 이름은 줄 이름으로 둔다 */
  function fillRow(x) {
    if (x.name) return; const r = rowOf(x.kind); seek(x, true); if (!r) return;
    if (!x.ref) x.name = r.as || x.name || r.t || x.kind; if (x.inc) x.price = 0;
  }
  const swNow = () => S.sw || (S.q.items.some((x) => x.qty > 0 && (rowOf(x.kind) || {}).sw === SOFTS[1]) ? SOFTS[1] : SOFTS[0]);
  /** 표에 늘 보이는 줄을 채우고, 표의 차례대로 놓는다. 수량 0 인 줄은 저장하지 않는다 */
  function ensure() {
    const sw = swNow(), had = new Set(S.q.items.map((x) => x.kind));
    S.q.items = S.q.items.filter((x) => x.qty > 0 || !(rowOf(x.kind) || {}).sw || rowOf(x.kind).sw === sw);
    for (const sec of SECTIONS) for (const r of sec.rows) if (!r.more && !had.has(r.k) && (!r.sw || r.sw === sw)) { const x = line(r.k, 0, false); if (INCLUDED.has(r.k)) x.inc = true; S.q.items.push(x); fillRow(x); }
    const at = (x) => { const i = partOf(x), k = SECTIONS[i].rows.findIndex((r) => r.k === x.kind); return i * 1000 + (k < 0 ? 900 : k); };
    S.q.items = S.q.items.map((x, i) => [at(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((o) => o[2]);
  }
  /** 줄의 이름과 가격을 채운다. 프리셋(kit)은 관리자가 적어 둔 대략 가격(guide)이 먼저, 말한 장비는 하나로 정해진 상품이 먼저다. 중고는 값이 달라 guide 를 쓰지 않는다 */
  const flatly = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
  function seek(x, kit) {
    const n = info(x), g = !x.used && guideOf(n.slot || x.kind); if (x.name) return;
    if (n.one && !(kit && g)) { put(x, n.one); return; } if (!g) return;
    x.name = g.name || g.kind; x.spec = g.spec; if (x.inc) x.price = 0; else if (!n.said) { x.price = g.price; x.free = false; } n.guide = g;
    const pic = g.model && S.items.find((y) => y.photo && flatly(`${y.name} ${y.model || ''}`).includes(flatly(g.model))); if (pic) x.photo = pic.ref;
  }
  /** 포스 n대 구성을 깐다. 이미 깔려 있으면 수량만 바꾼다 */
  function layKit(n, used, price) {
    const sw = swNow();
    for (const [kind, f] of KIT) {
      const r = rowOf(kind), body = kind === '포스', qty = kind === '토마토 포스' ? n : f(n); if (!qty || (r.sw && r.sw !== sw)) continue;
      let x = S.q.items.find((y) => y.kind === kind);
      if (x) x.qty = qty; else { x = line(kind, qty, used && body); if (INCLUDED.has(kind)) x.inc = true; S.q.items.push(x); }
      if (body && used && !x.used) Object.assign(x, { used: true, ref: '', name: '', spec: '', photo: null, price: null });
      fillRow(x); if (body && price != null) { info(x).said = true; x.price = price; x.free = !price; }
    }
  }
  function takeHeard(text) {
    const r = hear(text, S.items, S.words), done = [];
    keepUndo(text); S.laid = false;
    r.lines.sort((a, b) => !!b.kit - !!a.kit);
    for (const l of r.lines) {
      if (l.kit) { layKit(l.qty, l.used, l.price); done.push(null); continue; }
      const fee = /프로그램.*사용료|사용료.*프로그램|토마토|투게더/.test(l.say), at = rowName(fee ? (/서버|관리|MGR/i.test(l.say) ? '서버 프로그램 사용료' : '포스 프로그램 사용료') : slotOf(l.w), l.say), old = at && S.q.items.find((y) => y.kind === at && !done.includes(y)), x = old || line('', 0, false);
      if (!old) S.q.items.push(x);
      const row = rowOf(at); if (row && row.sw) S.sw = row.sw;
      if (l.price != null) delete x.inc;
      Object.assign(x, { ref: '', name: '', spec: '', photo: null, kind: at || l.say.slice(0, 60), used: !!l.used, qty: l.qtySaid || !x.qty ? l.qty : x.qty, price: l.price, free: l.price === 0 });
      side.set(x, { cands: l.cands, key: l.key, one: l.item, slot: fee || !l.w.codes.length && (flatly(at).includes(flatly(l.say)) || (row && row.base)) ? at : '', notes: l.notes.filter((s) => l.qtySaid || !/수량을 말하지/.test(s) || x.qty === 1), said: l.price != null });
      if (row ? row.month : /사용료|매달|매월|월\s*\d/.test(l.say)) x.month = true; else delete x.month;
      seek(x); if (row && !x.ref && (!x.name || row.as)) x.name = row.as || row.t || at; done.push(x);
    }
    // "저울은 빼고", "계산대는 따로", "포스 다이는 업체에 직접 결제": 깔아 둔 구성표에서 뺀다
    if (r.lines.some((l) => l.kit)) {
      const said = (w, tail) => new RegExp([...w.replace(/\s/g, '')].join('\\s*') + '\\s*(?:은|는|이|가|도|을|를|만)?\\s*' + tail, 'i').test(text), off = '(?:빼|뺀|제외|필요\\s*없|없이)', self = '(?:매장|업체|업자|직접|에서|에|이|가|한테|\\s)*직접\\s*(?:결제|구매|계약|납품)';
      for (const [g, names] of Object.entries({ 계산대: ['계산대', '포스 다이', '다이'], 저울: ['저울'] })) if (names.some((w) => said(w, self))) setApart(g, 'direct'); else if (names.some((w) => said(w, `(?:${off}|따로|별도)`))) setApart(g, 'apart');
      for (const x of S.q.items) if (KIT.some(([k]) => k === x.kind) && !done.includes(x) && (said(x.kind, off) || said(labelOf(x.kind).replace(/\s*\(.*/, ''), off))) x.qty = 0;
    }
    // 구성표로 깔아 둔 것과 다른 종류를 말했으면 말한 것만 남긴다: 토마토 ↔ 투게더, 무전동 ↔ 전동
    const heard = new Set(done.filter(Boolean).map((x) => x.kind)), sws = new Set([...heard].map((k) => (rowOf(k) || {}).sw).filter(Boolean));
    if (sws.size === 1) S.q.items = S.q.items.filter((x) => { const w = (rowOf(x.kind) || {}).sw; return !w || sws.has(w); });
    if (heard.has('무전동 포스 다이') && !heard.has('포스 다이') && r.lines.some((l) => l.kit)) for (const x of S.q.items) if (x.kind === '포스 다이') x.qty = 0;
    if (/(부가세|vat)\s*포함/i.test(text)) S.q.vat = '포함'; else if (/(부가세|vat)\s*별도/i.test(text)) S.q.vat = '별도';
    const at = S.q.to.name ? null : placeOf(text, r.rest, host.searchStores); if (at) { S.q.to.name = at.store ? at.store.name : at.name; S.q.storeId = at.store ? String(at.store.id || '') : ''; }
    if (!S.q.job.text.includes(text)) S.q.job.text = [S.q.job.text, text].filter(Boolean).join('\n').slice(0, 2000);
    const rest = r.rest.filter((w) => !S.q.to.name.replace(/\s/g, '').includes(w.replace(/\s/g, ''))), pickN = live(S.q).filter((x) => !x.name).length;
    S.heard = !r.lines.length ? '장비를 찾지 못했어요. 장비 이름과 수량을 적어 주세요' : `${r.lines.length}가지를 넣었어요.${pickN ? ` ${pickN}가지는 상품을 골라 주세요.` : ''}${at ? ` 받는 분은 ‘${S.q.to.name}’${at.store ? '' : ' (등록하지 않은 매장)'}이에요.` : ''}${rest.length ? ` 넣지 않은 말: ${rest.slice(0, 8).join(', ')}` : ''}`;
    if (r.lines.length) S.hear = ''; else S.undo = null;
    S.dirty = true; S.posQ = null; S.pick = live(S.q).find((x) => !x.name) || null; draw();
  }

  // ── 말하기: 브라우저의 받아쓰기를 쓴다. 말소리는 브라우저를 만든 회사로 가서 글이 되어 돌아온다 (work 서버로는 글만 온다) ──
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function mic() {
    if (S.mic) { S.mic.on = false; S.mic.r.stop(); return; }
    let r; try { r = new SR(); } catch (_) { say('이 화면에서는 말하기를 쓸 수 없어요. 자판의 마이크로 말해 주세요', true); return; }
    const phone = isPhone, m = { r, on: true, base: S.hear.trim() }; S.mic = m;
    r.lang = 'ko-KR'; r.interimResults = true; r.continuous = !phone;   // 휴대폰은 한 마디씩 끊기므로 멈출 때까지 다시 켠다
    const show = () => { const b = $('[data-do=mic]'); if (b) { b.textContent = S.mic ? '■ 말하기 끝' : '🎤 말하기'; b.setAttribute('aria-pressed', !!S.mic); } };
    r.onresult = (e) => {
      const said = [...e.results].map((x) => x[0].transcript).join(' ').replace(/\s+/g, ' ').trim(); S.hear = [m.base, said].filter(Boolean).join(' ');
      if (phone && e.results[e.results.length - 1].isFinal) m.base = S.hear; const b = $('#qtHear'); if (b) b.value = S.hear;
    };
    r.onerror = (e) => { if (e.error === 'no-speech' || e.error === 'aborted') return; m.on = false; say(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크를 쓸 수 없어요. 브라우저의 마이크 허용을 확인하거나 자판의 마이크로 말해 주세요' : '말소리를 글로 바꾸지 못했어요. 다시 누르거나 적어 주세요', true); };
    r.onend = () => { if (m.on && phone && $('#qtHear')) { m.base = S.hear.trim(); try { r.start(); return; } catch (_) { /* 끝낸다 */ } } S.mic = null; show(); };
    try { r.start(); show(); } catch (_) { S.mic = null; show(); }
  }

  // ── 자동완성 (work 공용 Autocomplete) ──
  /** 등록 매장 + "적은 이름 그대로". 적은 말이 등록 매장과 다 맞지 않으면 그대로 쓰기가 먼저다 → Enter 를 눌러도 비슷한 다른 매장으로 바뀌지 않는다 */
  const flat = (s) => String(s || '').toLowerCase().replace(/\s/g, '');
  function storeHits(text) {
    const name = text.trim(); if (!name) return [];
    const hits = host.searchStores(name).slice(0, 7), w = name.toLowerCase().split(/[\s/,·;|]+/).filter(Boolean), fits = (s) => { const all = flat([s.name, s.addr || s.address, s.bizNo || s.biz, s.ceo, s.code, ...(Array.isArray(s.aliases) ? s.aliases : [])].join(' ')); return w.every((t) => all.includes(t)); };
    const good = hits.filter(fits), rest = hits.filter((s) => !fits(s)), asis = hits.some((s) => flat(s.name) === flat(name)) ? [] : [{ asis: true, name }];
    return [...good, ...asis, ...rest];
  }
  const storeText = () => (!S.q.to.name.trim() ? '등록하지 않은 매장도 이름만 적으면 돼요' : S.q.storeId ? '등록 매장이에요' : '등록하지 않은 매장이에요. 이대로 견적서와 계약서를 낼 수 있어요');
  const storeNote = () => { const n = $('#qtStoreNote'); if (n) n.textContent = storeText(); };
  host.ac.register('quoteStore', {
    search: storeHits, emptyMessage: '매장 이름을 적어 주세요. 등록하지 않은 매장도 돼요',
    renderItem: (s) => (s.asis ? `<div class="qt-opt"><span><b>‘${esc(s.name)}’ 그대로 쓰기</b><small>등록하지 않은 매장도 견적서를 낼 수 있어요</small></span></div>` : `<div class="qt-opt"><span><b>${esc(s.name)}</b><small>${esc(s.addr || s.address || '')}</small></span></div>`),
    onPick: (s) => { S.q.to.name = s.name || ''; S.q.storeId = s.asis ? '' : String(s.id || ''); $('#quoteStoreInput-q').value = S.q.to.name; host.ac.hide('quoteStore', 'q'); storeNote(); touch(); },
  });
  const find = (q, onlyPhoto) => {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    return S.items.filter((x) => (!onlyPhoto || x.photo) && w.every((t) => `${x.name} ${x.spec} ${x.category} ${x.maker || ''} ${x.model || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => (b.price != null) - (a.price != null) || !!b.photo - !!a.photo);
  };
  const thumb = (x) => (x && x.photo ? `<img data-pic="${esc(x.photo.url)}" alt="">` : '<i></i>');
  const opt = (x) => `<div class="qt-opt">${thumb(x)}<span><b>${esc(x.name)}</b><small>${esc([x.category, x.spec].filter(Boolean).join(' · '))}</small></span><em>${x.price == null ? '판매가 없음' : won(x.price) + '원'}</em></div>`;
  host.ac.register('quoteItem', {
    search: (q) => find(q), renderItem: opt, maxItems: 30, emptyMessage: '찾는 장비가 없어요. 직접 입력을 눌러 주세요',
    onPick: (x) => { const k = rowName(kindOf(x.name), `${x.name} ${x.spec}`), empty = k && S.q.items.find((y) => y.kind === k && !(y.qty > 0)), l = empty || line(k, 1, false); l.qty = 1; delete l.inc; if (!empty) S.q.items.push(l); info(l).said = false; put(l, x.ref); S.open[partOf(l)] = true; $('#quoteItemInput-q').value = ''; host.ac.hide('quoteItem', 'q'); rows(); touch(); },
  });
  host.ac.register('quoteSwap', {
    search: (q) => find(q), renderItem: opt, maxItems: 30, emptyMessage: '찾는 장비가 없어요',
    onPick: (x, i) => { const it = S.q.items[i]; if (it) { put(it, x.ref, true); S.pick = null; } rows(); touch(); },
  });
  host.ac.register('quotePhoto', {
    search: (q) => find(q, true), renderItem: opt, maxItems: 30, emptyMessage: '사진이 있는 상품이 없어요. 상품 목록에서 먼저 올려 주세요',
    onPick: (x, i) => { const it = S.q.items[i]; if (it) it.photo = x.ref; rows(); touch(); },
  });

  // ── 그리기 ──
  function draw() {
    const q = S.q, today_ = today();
    el.innerHTML = `
    <div class="qt-bar"><button class="btn btn-primary btn-sm" data-do="new">새 견적</button>
      <button class="btn btn-outline btn-sm" data-do="tab" data-tab="list" aria-pressed="${S.tab === 'list'}">저장한 견적 ${S.list.length}</button>
      <button class="btn btn-outline btn-sm" data-do="tab" data-tab="quote" aria-pressed="${S.tab === 'quote'}">견적서</button>
      <button class="btn btn-outline btn-sm" data-do="tab" data-tab="contract" aria-pressed="${S.tab === 'contract'}">계약서</button>
      ${S.admin ? `<button class="btn btn-outline btn-sm" data-do="tab" data-tab="set" aria-pressed="${S.tab === 'set'}">회사·계약서 양식</button>` : ''}
      <b class="qt-now">${q.no ? `${esc(q.no)} ${esc(q.to.name)}` : '새 견적'}</b></div>
    <div id="qtSay" class="qt-say" role="status"></div>
    ${S.tab === 'list' ? listHtml(today_) : S.tab === 'contract' ? contractHtml() : S.tab === 'set' ? setHtml() : quoteHtml()}`;
    if (S.tab === 'quote') { rows(); preview(); } else if (S.tab === 'contract') contractView();
    later();
  }
  const listHtml = (d) => `<div class="card qt-pad"><input type="search" id="qtFind" placeholder="매장, 견적번호, 담당 검색" value="${esc(S.find)}"><div id="qtList">${listRows(d)}</div></div>`;
  function listRows(d) {
    const w = S.find.trim().toLowerCase(), hit = S.list.filter((x) => `${x.to} ${x.no} ${x.by}`.toLowerCase().includes(w));
    return hit.length ? hit.map((x) => `<button class="qt-li" data-do="open" data-id="${esc(x.id)}"><b>${esc(x.to || '받는 분 없음')}</b><span>${esc(x.no)}</span><span>${esc(x.date)} 견적</span>
      <span class="${x.valid < d ? 'off' : ''}">${x.valid < d ? '유효기간 지남' : esc(x.valid) + '까지'}</span><span>${x.link ? '고객 링크 열림' : ''}</span><span>${esc(x.by)}</span><strong>${won(x.total)}원</strong></button>`).join('') : '<p class="qt-none">저장한 견적이 없어요</p>';
  }
  function quoteHtml() {
    const q = S.q;
    const f = (id, label, v, w, more = '') => `<label style="width:${w}">${label}<input id="${id}" value="${esc(v)}" ${more}></label>`;
    return `<div class="qt-two"><div>
      <div class="card qt-pad"><div id="qtFrom">${fromHtml()}</div>
      <div class="qt-f">
        <label class="qt-ac" style="flex:1 1 220px">받는 분<input id="quoteStoreInput-q" autocomplete="off" placeholder="매장 이름. 거래 전인 곳도 그대로 적기" aria-describedby="qtStoreNote" value="${esc(q.to.name)}" data-ac="quoteStore"><span id="quoteStoreSuggest-q" class="qt-sug" style="display:none"></span><small id="qtStoreNote">${esc(storeText())}</small></label>
        ${f('qtPerson', '받는 분 성함', q.to.person, '110px')}${f('qtStaff', '담당', q.staff.name, '90px')}${f('qtStaffTel', '담당 전화', q.staff.phone, '130px', 'inputmode="tel"')}</div>
      <details class="qt-more"><summary>견적일 <span id="qtDates">${dayText(q.date)}, ${dayText(q.valid)}까지</span></summary><div class="qt-f">${f('qtDate', '견적일', q.date, '140px', 'type="date"')}${f('qtValid', `유효기간 (${VALID_DAYS}일 기본)`, q.valid, '150px', 'type="date"')}
        <label style="width:140px">부가세<select id="qtVat"><option value="별도">단가에 더하기</option><option value="포함" ${q.vat === '포함' ? 'selected' : ''}>단가에 들어 있음</option></select></label></div></details>
      ${presetHtml()}
      <details class="qt-more" ${S.hear || (S.heard && !S.laid) ? 'open' : ''}><summary>말하거나 쭉 적어서 넣기</summary><div class="qt-hear">
        <textarea id="qtHear" rows="2" aria-label="쭉 적기" placeholder="예: 포스 두 대 견적, 돈통 두 개 팔만 원씩, 라벨 프린터 중고로 하나">${esc(S.hear)}</textarea>
        <div class="qt-btns"><button class="btn btn-primary btn-sm" data-do="hear">장비 찾아 넣기</button>${SR ? `<button class="btn btn-outline btn-sm" data-do="mic" aria-pressed="${!!S.mic}">${S.mic ? '■ 말하기 끝' : '🎤 말하기'}</button>` : ''}</div>
        <small>${SR ? '말하기를 누르면 말소리가 브라우저 회사의 서버로 갈 수 있어요. 고객 개인정보는 말하지 말아 주세요.' : '휴대폰에서는 자판의 마이크를 눌러 말해도 돼요.'}</small></div></details>
      ${S.heard ? `<p class="qt-heard" role="status">${esc(S.heard)} ${S.undo ? '<button class="btn btn-outline btn-sm" data-do="unhear">되돌리기</button>' : ''}</p>` : ''}
      ${q.job.text ? `<details class="qt-more"><summary>받은 요청 (직원만 봐요)</summary><p class="qt-asked">${esc(q.job.text)}</p></details>` : ''}</div>
      <nav id="qtNav" class="qs-nav" aria-label="섹션"></nav>
      <div id="qtRows"></div>
      <div class="card qt-pad"><div class="qt-add"><span class="qt-ac"><input id="quoteItemInput-q" autocomplete="off" placeholder="표에 없는 장비를 이름이나 모델로 찾기" aria-label="장비 검색" data-ac="quoteItem"><span id="quoteItemSuggest-q" class="qt-sug" style="display:none"></span></span></div>
      <label class="qt-memo">비고 (고객에게 보여요)<textarea id="qtMemo" rows="3" placeholder="예: 설치비 포함, 설치는 계약 후 7일 안">${esc(q.memo)}</textarea></label></div>
    </div>
    <div class="qt-side"><div class="card qt-pad" id="qtSend"><div id="qtAct"></div></div><details class="card qt-pad qt-prev" ${phone() ? '' : 'open'}><summary>고객이 받을 견적서 미리보기</summary><div id="qtOut" class="qt-btns"></div><div id="qtPages" class="qt-pages" aria-label="견적서 미리보기"></div></details></div></div>
    <div class="qt-dock"><span id="qtDock"></span><button class="btn btn-primary" data-do="tosend">보내기</button></div>`;
  }
  /** 고른 회사 정보에서 견적서에 나오는 것과 비어 있는 것 */
  const holesHtml = () => { const f = S.q.from, no = ['ceo', 'biz', 'address', 'phone', 'account'].filter((k) => !f[k]).map((k) => FROM_LABEL[k]); return `<small>${esc([f.ceo && '대표 ' + f.ceo, f.biz && '사업자번호 ' + f.biz, f.address].filter(Boolean).join(' · '))}</small>${no.length ? `<p class="qt-gap">견적서에 안 나와요: ${esc(no.join(', '))}. ${S.admin ? '<button class="btn btn-outline btn-sm" data-do="tab" data-tab="set">회사 정보 채우기</button>' : '관리자가 회사·계약서 양식에서 적으면 나와요'}</p>` : ''}`; };
  /** 견적 내는 회사. 고르지 않으면 내보낼 수 없다. 전에 저장한 회사가 지금 목록에 없으면 그 이름도 보여 준다 */
  const fromHtml = () => { const n = S.q.from.name, l = S.suppliers.map((s) => s.name); return `<div class="qt-from ${n ? '' : 'todo'}"><b>견적 내는 회사</b><div class="qt-btns" role="group" aria-label="견적 내는 회사">${[...l, ...(n && !l.includes(n) ? [n] : [])].map((s) => `<button class="btn btn-outline btn-sm" data-do="from" data-name="${esc(s)}" aria-pressed="${s === n}">${esc(s)}</button>`).join('') || '<small>등록된 회사가 없어요</small>'}</div>${n ? holesHtml() : ''}${n || !l.length ? '' : '<small>먼저 골라 주세요. 고른 회사 이름으로 견적서와 계약서가 나가요</small>'}</div>`; };
  // ── 프리셋: 포스 n대 세트(정해 둔 구성)와 직원이 저장한 구성. 누르면 장비가 한 번에 깔린다 ──
  function presetHtml() {
    const p = S.preset;
    return `<div class="qt-pre"><div class="qt-btns"><b>포스 대수로 한 번에 채우기</b>${[1, 2, 3, 4].map((n) => `<button class="btn btn-primary btn-sm" data-do="kit" data-n="${n}">${n}대</button>`).join('')}
        <span class="qt-kitn"><input id="qtKitN" inputmode="numeric" value="${S.kitN || 5}" aria-label="포스 대수">대 <button class="btn btn-outline btn-sm" data-do="kit">채우기</button></span></div>
      <div class="qt-btns">${S.presets.map((x) => (p && p.tidy ? `<button class="btn btn-outline btn-sm qt-del" data-do="preoff" data-id="${esc(x.id)}">${p.sure === x.id ? `‘${esc(x.name)}’ 지우기, 한 번 더` : `✕ ${esc(x.name)}`}</button>` : `<button class="btn btn-outline btn-sm" data-do="preset" data-id="${esc(x.id)}">${esc(x.name)}</button>`)).join('')}
      ${p && p.name != null ? `<input id="qtPreName" maxlength="40" placeholder="이름. 예: 소형 마트 기본" aria-label="저장할 구성 이름" value="${esc(p.name)}"><button class="btn btn-primary btn-sm" data-do="presave">${p.over ? '같은 이름을 이 구성으로 바꾸기' : '저장'}</button><button class="btn btn-outline btn-sm" data-do="preclose">그만두기</button>`
    : `<button class="qt-a" data-do="prenew">지금 구성 저장해 두기</button>${S.presets.length ? `<button class="qt-a" data-do="pretidy">${p && p.tidy ? '정리 끝' : '저장한 구성 정리'}</button>` : ''}`}</div></div>`;
  }
  // ── 계산대와 저울: 이 견적에 넣기 | 따로 견적 | 업체에 직접 결제 (비고에 적는다) ──
  const GROUP = { 계산대: '계산대', 저울: '저울' };
  const DIRECT = { 계산대: '계산대는 매장에서 업체에 직접 결제하시는 금액이라 이 견적에 들어 있지 않습니다.', 저울: '저울은 매장에서 저울 업체에 직접 결제하시는 금액이라 이 견적에 들어 있지 않습니다.' };
  const ofGroup = (g) => S.q.items.filter((x) => APART[g].includes(x.kind)), modeOf = (g) => (ofGroup(g).some((x) => x.qty > 0) ? 'in' : S.q.memo.includes(DIRECT[g]) ? 'direct' : 'apart');
  const apartHtml = (g) => { const m = modeOf(g) === 'apart' && !S.kept[g] ? '' : modeOf(g); return `<div class="qt-apart" data-ap="${g}"><span class="qt-seg" role="group" aria-label="${GROUP[g]} 견적 방법">${[['in', '이 견적에 넣기'], ['apart', '따로 견적'], ['direct', '업체에 직접 결제']].map(([k, t]) => `<button data-do="apart" data-g="${g}" data-m="${k}" aria-pressed="${m === k}">${t}</button>`).join('')}</span>${m === 'apart' ? `<button class="btn btn-outline btn-sm" data-do="split" data-g="${g}">${GROUP[g]} 견적서 만들기</button>` : ''}</div>`; };
  const posN = () => (S.q.items.find((x) => x.kind === '포스') || {}).qty || 1;
  function setApart(g, m) {
    const l = ofGroup(g), on = l.some((x) => x.qty > 0); if (on) S.kept[g] = l.map((x) => [x.kind, x.qty]);
    const was = new Map(S.kept[g] || []); S.q.memo = S.q.memo.split('\n').filter((s) => s !== DIRECT[g]).join('\n');
    if (m === 'in') { if (!on) for (const [kind, f] of KIT) if (APART[g].includes(kind)) { let x = l.find((y) => y.kind === kind); if (!x) S.q.items.push(x = line(kind, 0, false)); x.qty = was.size ? was.get(kind) || 0 : f(posN()); fillRow(x); } }
    else l.forEach((x) => { x.qty = 0; });
    if (m === 'direct') S.q.memo = [S.q.memo.trim(), DIRECT[g]].filter(Boolean).join('\n');
  }
  const redraw = () => { const b = $('.qt-pre'); if (b) b.outerHTML = presetHtml(); };
  const keepUndo = (text = '') => { S.undo = { items: structuredClone(S.q.items), vat: S.q.vat, to: { ...S.q.to }, storeId: S.q.storeId, memo: S.q.memo, text }; };
  function laid(msg) { S.posQ = null; S.heard = msg; S.laid = true; S.dirty = true; S.preset = null; S.pick = live(S.q).find((x) => !x.name) || null; S.open = {}; draw(); }
  const posQty = () => S.q.items.filter((x) => x.kind === '포스').reduce((s, x) => s + x.qty, 0);
  /** 세트에 포함된 장비는 포스 대수를 따라간다. 포스를 빼면 함께 빠진다 (직원이 수량을 달리 적은 줄은 그대로) */
  function follow() {
    const n = posQty(), was = S.posQ; S.posQ = n;
    if (was != null && was !== n) for (const x of S.q.items) if (x.inc && x.qty === was) x.qty = n;
  }
  // ── 섹션별 표 ──
  const isOpen = (i) => (i in S.open ? S.open[i] : !phone() || S.q.items.some((x) => x.qty > 0 && partOf(x) === i) || i < 2);
  const sumOf = (i) => { const l = live(S.q).filter((x) => partOf(x) === i); return { n: l.length, sum: l.reduce((s, x) => s + (x.price || 0) * x.qty, 0) }; };
  const amount = (x) => (!(x.qty > 0) ? '' : x.inc ? '세트에 포함' : x.free ? '무상' : x.price == null ? '' : won(x.price * x.qty));
  function rows() {
    const box = $('#qtRows'); if (!box) return; ensure(); follow();
    box.innerHTML = SECTIONS.map((s, i) => {
      const l = S.q.items.map((x, at) => [x, at]).filter(([x]) => partOf(x) === i), on = isOpen(i); let g = '';
      const body = l.map(([x, at]) => { const t = (rowOf(x.kind) || {}).g || '', h = t && t !== g ? `<h4>${esc(t)}</h4>` : ''; if (t) g = t; return h + rowHtml(x, at); }).join('');
      const more = s.rows.filter((r) => r.more || (!r.sw && !r.job && !INCLUDED.has(r.k)));
      return `<section class="qs card" id="qs-${i}"><h3><button data-do="fold" data-s="${i}" aria-expanded="${on}"><i></i>${esc(s.name)}${s.month ? '<em>매달</em>' : ''}<small data-cnt="${i}"></small></button><b data-sum="${i}"></b></h3>
        ${on ? `<div class="qs-in">${s.month ? `<div class="qt-apart"><span class="qt-seg" role="group" aria-label="프로그램 회사">${SOFTS.map((w) => `<button data-do="soft" data-sw="${w}" aria-pressed="${swNow() === w}">${w}</button>`).join('')}</span></div>` : ''}${s.key === 'desk' ? apartHtml('계산대') : s.key === 'scale' ? apartHtml('저울') : ''}
        <div class="qs-head" aria-hidden="true"><span>품목</span><span>세부 품목</span><span>${s.month ? '한 달 단가' : '단가'}</span><span>${s.month ? '카피 수' : '수량'}</span><span>금액</span><span></span></div>${body}
        <select class="qs-add" data-k="add" data-s="${i}" aria-label="${esc(s.name)}에 품목 더하기"><option value="">+ 품목 더하기</option>${more.map((r) => `<option value="${esc(r.k)}">${esc(r.t || r.k)}${r.more ? '' : ' 한 줄 더'}</option>`).join('')}<option value="*">직접 적기</option></select></div>` : ''}</section>`;
    }).join('');
    thumbs(box); sync();
  }
  /** 적는 동안에는 표를 다시 그리지 않고 금액과 합계만 고친다 → 커서가 그대로 있다 */
  function sync() {
    follow(); const at = document.activeElement;
    el.querySelectorAll('#qtRows .qt-row').forEach((r) => {
      const x = S.q.items[+r.dataset.i]; if (!x) return; const q = r.querySelector('[data-k=qty]'), p = r.querySelector('[data-k=price]');
      if (q !== at) q.value = x.qty ? won(x.qty) : ''; r.classList.toggle('on', x.qty > 0); p.classList.toggle('need', x.qty > 0 && noPrice(x));
      if (p !== at) { p.value = x.price == null || x.inc ? '' : won(x.price); p.placeholder = x.inc ? '포함' : '단가'; } r.querySelector('strong').textContent = amount(x);
    });
    el.querySelectorAll('#qtRows [data-ap]').forEach((b) => {
      const g = b.dataset.ap, memo = $('#qtMemo'); if (modeOf(g) === 'in' && S.q.memo.includes(DIRECT[g])) { S.q.memo = S.q.memo.split('\n').filter((s) => s !== DIRECT[g]).join('\n'); if (memo) memo.value = S.q.memo; }
      const h = apartHtml(g); if (b.__h !== h) { const t = document.createElement('div'); t.innerHTML = h; b.replaceChildren(...t.firstElementChild.childNodes); b.__h = h; }
    });
    const nav = $('#qtNav'), all = SECTIONS.map((_, i) => sumOf(i));
    all.forEach((a, i) => { const n = $(`[data-cnt="${i}"]`), b = $(`[data-sum="${i}"]`); if (n) n.textContent = a.n ? `${a.n}가지` : ''; if (b) b.textContent = a.n ? won(a.sum) + '원' : ''; });
    if (nav) nav.innerHTML = SECTIONS.map((s, i) => `<button data-do="goto" data-s="${i}" class="${all[i].n ? 'on' : ''}">${esc(s.name)}${all[i].n ? `<small>${won(all[i].sum)}</small>` : ''}</button>`).join('');
  }
  const first = (s) => String(s || '').split('\n')[0];
  /** 세부 품목으로 고를 것: 관리자가 적어 둔 기본값, 그 줄에 맞는 상품 */
  function optionsOf(x) {
    const r = rowOf(x.kind) || {}, g = guideOf(x.kind), l = [];
    if (g && (g.spec || g.name)) l.push({ v: 'g', t: [r.as || flatly(g.name) === flatly(x.kind) ? '' : g.name, first(g.spec)].filter(Boolean).join(', ') || (r.job ? '기본 단가' : '기본 모델'), price: g.price });
    for (const it of (pickList(x.kind, S.items, tidy) || (r.job ? [] : info(x).cands.map((c) => by.get(c)))).filter(Boolean).slice(0, 80)) {
      const name = tidy(it.name).replace(/^신\)\s*/, ''); l.push({ v: it.ref, t: (r.as && it.spec && r.cat !== '전자저울' ? it.spec + (/중고/.test(name) ? ' (중고)' : '') : [name, first(it.spec)].filter(Boolean).join(' ')) + (it.cond === '중고' && !/중고/.test(name) ? ' (중고)' : ''), price: it.price });
    }
    return l;
  }
  const isGuide = (x) => { const g = guideOf(x.kind); return !!g && !x.ref && !x.used && x.spec === g.spec; };
  function pickHtml(x) {
    const l = optionsOf(x), now = x.ref && l.some((o) => o.v === x.ref) ? x.ref : isGuide(x) ? 'g' : '', r = rowOf(x.kind) || {}, own = now ? '' : x.ref || x.spec || (x.name && x.name !== (r.as || r.t || x.kind)) ? [r.as === x.name ? '' : x.name, first(x.spec)].filter(Boolean).join(' ') : '';
    if (l.length < 2 && !own) return `<button class="qs-t" data-do="choose" title="눌러서 고치기">${esc(l[0] ? l[0].t : r.job ? '값만 적으면 돼요' : '눌러서 모델 적기')}</button>`;
    return `<select data-k="pick" aria-label="${esc(labelOf(x.kind) || x.name)} 세부 품목">${now ? '' : `<option value="">${esc(own || '세부 품목 고르기')}</option>`}${l.map((o) => `<option value="${esc(o.v)}" ${o.v === now ? 'selected' : ''}>${esc(o.t)}${o.price ? `, ${won(o.price)}원` : ''}</option>`).join('')}<option value="*">직접 적기</option></select>`;
  }
  function pickOption(x, v) {
    if (!v) return; const n = info(x); n.said = false; n.guide = null;
    if (v === '*') { S.pick = x; rows(); const b = $('.qt-row.open [data-k=name]'); if (b) b.focus(); return; }
    x.used = false; x.free = false; if (v === 'g') { Object.assign(x, { ref: '', name: '', spec: '', photo: null, price: null }); side.delete(x); fillRow(x); } else { const it = by.get(v); x.used = !!it && (it.cond === '중고' || /중고/.test(it.name)); put(x, v, true); }
    if (!x.qty && x.kind !== '포스') x.qty = 1; rows(); touch(); const b = $(`.qt-row[data-i="${S.q.items.indexOf(x)}"] [data-k=qty]`); if (b && !isPhone) b.focus();
  }
  function addRow(i, k) {
    const x = line(k === '*' ? SECTIONS[i].name : k, 1, false); if (SECTIONS[i].month) x.month = true;
    S.q.items.push(x); if (k !== '*') fillRow(x); if (!x.name || k === '*' || (!x.ref && x.price == null && !(rowOf(k) || {}).job)) S.pick = x; S.open[i] = true; rows(); touch();
    const b = $(`.qt-row[data-i="${S.q.items.indexOf(x)}"] [data-k=${k === '*' ? 'name' : 'qty'}]`); if (b) b.focus();
  }
  function rowHtml(x, i) {
    const n = info(x), src = x.ref && by.get(x.ref), open_ = S.pick === x, own = secOf(x.kind) >= 0, ask = !x.name && x.kind && !own, on = x.qty > 0;
    const old = n.guide && !x.free && x.price === n.guide.price && !src && /20(?:1\d|2[0-3])/.test(n.guide.at || '') ? `${n.guide.at}값` : '';
    const notes = on ? [...n.notes.filter((s) => !(isGuide(x) && /꼭 맞는/.test(s))), old && `단가가 ${old}이에요`, src && src.price != null && !x.inc && !x.free && src.price !== x.price && `저장된 판매가는 ${won(src.price)}원이에요`].filter(Boolean) : [];
    return `<div class="qt-row ${on ? 'on' : ''} ${ask ? 'ask' : ''} ${open_ ? 'open' : ''}" data-i="${i}"><span class="qs-a">${esc(x.kind && !own ? labelOf(x.kind) : x.name || '직접 적은 품목')}${x.used ? ' <em>중고</em>' : ''}</span>
      <span class="qs-b">${ask ? '<button class="qs-t" data-do="choose">상품을 골라 주세요</button>' : pickHtml(x)}</span>
      <input data-k="price" inputmode="numeric" aria-label="단가" value=""><input data-k="qty" inputmode="numeric" aria-label="수량" placeholder="0" value=""><strong></strong>
      <button class="qs-m" data-do="choose" aria-expanded="${open_}" aria-label="${esc(x.name || x.kind || '품목')} 자세히">⋯</button>
      ${notes.length ? `<small class="qs-w">${notes.map(esc).join('. ')}</small>` : ''}${open_ ? detailHtml(x, i, n, ask) : ''}</div>`;
  }
  /** ⋯ 를 눌렀을 때만 보이는 것: 이름과 규격, 사진, 중고, 무상, 다른 상품 */
  function detailHtml(x, i, n, ask) {
    const p = x.photo && by.get(x.photo), hold = p && p.photo && !p.photo.out;
    return `<div class="qs-d">
      <div class="qt-ph qt-ac"><button data-do="pic" title="사진 바꾸기" aria-label="사진 바꾸기">${p && p.photo ? thumb(p) : '<span>사진<br>고르기</span>'}</button>
        <span class="qt-pick" hidden><input id="quotePhotoInput-${i}" autocomplete="off" placeholder="사진 있는 상품 검색" data-ac="quotePhoto" data-key="${i}">${x.photo ? '<button class="btn btn-outline btn-sm" data-do="nopic">사진 빼기</button>' : ''}<span id="quotePhotoSuggest-${i}" class="qt-sug" style="display:none"></span></span></div>
      <div>${ask ? `<p class="qt-gap">‘${esc(x.kind)}’, ${n.cands.length ? '어느 상품인지 골라 주세요' : `${x.used ? '중고 상품이 ' : ''}목록에 없어요`} <button class="btn btn-outline btn-sm" data-do="asis">이름만 넣기</button></p>` : `<label>견적서에 적을 이름<input data-k="name" value="${esc(x.name)}" placeholder="품목 이름"></label><label>모델과 규격<textarea data-k="spec" rows="${Math.min(8, Math.max(1, String(x.spec || '').split('\n').length))}" placeholder="규격이나 설명">${esc(x.spec)}</textarea></label>`}
        ${hold ? '<small class="warn">써도 되는지 확인하지 못한 사진이라 고객 견적서에는 빠져요</small>' : ''}
        <span class="qt-tools"><span class="qt-seg" role="group" aria-label="신품 중고"><button data-do="cond" data-u="" aria-pressed="${!x.used}">신품</button><button data-do="cond" data-u="1" aria-pressed="${!!x.used}">중고</button></span>
          ${x.free ? '<button class="btn btn-outline btn-sm" data-do="unfree" aria-pressed="true">무상 취소</button>' : x.inc ? '' : '<button class="btn btn-outline btn-sm" data-do="nofree">무상</button>'}
          ${x.inc || INCLUDED.has(x.kind) ? `<button class="btn btn-outline btn-sm" data-do="inc">${x.inc ? '값 따로 적기' : '세트에 포함으로'}</button>` : ''}
          ${rowOf(x.kind) ? '' : `<button class="btn btn-outline btn-sm" data-do="month" aria-pressed="${!!x.month}">매달 내는 돈</button>`}
          ${rowOf(x.kind) && !rowOf(x.kind).more && S.q.items.filter((y) => y.kind === x.kind).length < 2 ? '' : '<button class="btn btn-outline btn-sm" data-do="del">이 줄 지우기</button>'}<button class="btn btn-primary btn-sm" data-do="choose">닫기</button></span>
        ${ask ? n.cands.slice(0, S.more ? 60 : 6).map((c) => by.get(c)).filter(Boolean).map((c) => `<button class="qs-c" data-do="put" data-ref="${esc(c.ref)}">${opt(c)}</button>`).join('') + (n.cands.length > 6 && !S.more ? `<button class="btn btn-outline btn-sm" data-do="more">나머지 ${n.cands.length - 6}개 보기</button>` : '') : ''}
        <span class="qt-ac"><input id="quoteSwapInput-${i}" autocomplete="off" placeholder="상품 목록 전체에서 다른 모델 찾기" aria-label="다른 모델 찾기" data-ac="quoteSwap" data-key="${i}"><span id="quoteSwapSuggest-${i}" class="qt-sug" style="display:none"></span></span></div></div>`;
  }
  function actions() {
    const box = $('#qtAct'); if (!box) return;
    const gap = missing(cleanQuote(S.q)), t = totals(S.q), off = S.busy ? 'disabled' : '', l = S.link;
    const live_ = l && l.until > Date.now(), names = (a) => esc(a.slice(0, 4).map((x) => x.name || x.kind || '이름 없는 줄').join(', ') + (a.length > 4 ? ` 외 ${a.length - 4}개` : ''));
    const blank = live(S.q).filter((x) => !x.name), free = live(S.q).filter((x) => x.name && noPrice(x)), rest = gap.filter((s) => !/^(고르지 않은 장비|가격\(|가격 확인)/.test(s));
    const src = live(S.q).map((x) => [x, by.get(x.ref)]), diff = src.filter(([x, y]) => !x.inc && y && y.price != null && y.price !== x.price).map(([x]) => x), about = src.filter(([x, y]) => !y && !x.free && info(x).guide && info(x).guide.price === x.price).map(([x]) => x), unknown = src.filter(([x, y]) => !x.free && !x.inc && (!y || y.price == null) && !about.includes(x)).map(([x]) => x);
    const parts = sumParts(publicDoc(S.q, () => false));
    const dock = $('#qtDock'); if (dock) dock.innerHTML = `<small>장비 대금</small> <b>${won(t.total)}원</b>${t.month ? `<br><small>매달</small> ${won(t.month.total)}원` : ''}`;
    // 미리보기 위: 가격 확인만 남았으면 단추 하나로 확인과 함께 한다
    const out = $('#qtOut'), check = gap.length === 1 && gap[0] === '가격 확인', no = off || (gap.length && !check) ? 'disabled' : '', pre = check ? '가격 확인하고 ' : '';
    if (out) out.innerHTML = `${phone() ? '' : `<button class="btn btn-primary btn-sm" data-do="print" ${no}>${pre}인쇄</button>`}<button class="btn btn-outline btn-sm" data-do="pdfnow" ${no}>${pre}PDF 저장</button>${gap.length && !check ? '<small>비어 있는 것을 채우면 인쇄하고 저장할 수 있어요</small>' : ''}`;
    box.innerHTML = `<div class="qt-pay"><section><h4>장비 대금 <small>한 번</small></h4><b>${won(t.total)}원</b><p>${parts.length > 1 ? parts.map((p) => `<span>${esc(p.name)}<i>${won(p.sum)}</i></span>`).join('') : ''}<span>공급가액<i>${won(t.supply)}</i></span><span>부가세<i>${won(t.vat)}</i></span></p></section>
      <section><h4>프로그램 사용료 <small>매달</small></h4><b>${won(t.month ? t.month.total : 0)}원</b>${t.month ? `<p><span>공급가액<i>${won(t.month.supply)}</i></span><span>부가세<i>${won(t.month.vat)}</i></span></p>` : '<p>넣은 프로그램이 없어요</p>'}</section></div>
      ${rest.length ? `<p class="qt-gap">아직 비어 있어요: ${esc(rest.join(', '))}</p>` : ''}
      ${blank.length ? `<div class="qt-check"><p><b>고르지 않은 장비 ${blank.length}개</b> ${names(blank)}</p><button class="btn btn-outline btn-sm" data-do="dropblank">모두 견적서에서 빼기</button></div>` : ''}
      ${free.length ? `<div class="qt-check"><p><b>가격이 없거나 0원인 품목 ${free.length}개</b> ${names(free)}</p><button class="btn btn-outline btn-sm" data-do="dropfree">모두 견적서에서 빼기</button> <button class="btn btn-outline btn-sm" data-do="allfree">무상으로 넣기</button></div>` : ''}
      ${gap.includes('가격 확인') ? `<div class="qt-check"><p><b>내보내기 전에 가격을 확인해 주세요</b> ${diff.length ? `저장된 판매가와 다른 것: ${names(diff)}. ` : ''}${about.length ? `예전 견적으로 채운 대략 가격: ${names(about)}. ` : ''}${unknown.length ? `저장된 판매가가 없던 것: ${names(unknown)}.` : ''}${diff.length || unknown.length || about.length ? '' : '모두 저장된 판매가 그대로예요.'}</p><button class="btn btn-primary btn-sm" data-do="oklink" ${off} ${gap.length > 1 ? 'disabled' : ''}>${live_ ? '가격 확인하고 링크에 반영' : '가격 확인하고 고객 링크 만들기'}</button> <button class="btn btn-outline btn-sm" data-do="priceok">확인만 하기</button></div>` : ''}
      <div class="qt-btns"><span class="qt-state" role="status">${stateHtml()}</span>
        <button class="btn btn-outline" data-do="pdf" ${off} ${gap.length ? 'disabled' : ''}>PDF 파일 만들기</button>
        ${live_ ? '' : `<button class="btn btn-primary" data-do="link" ${off} ${gap.length ? 'disabled' : ''}>고객 링크 만들기</button>`}
        <button class="btn btn-outline" data-do="tocontract" ${off} ${gap.length ? 'disabled' : ''}>계약서 만들기</button>
        ${S.q.id ? `<button class="btn btn-outline qt-end" data-do="remove" ${off}>${S.sure === 'remove' ? '한 번 더 누르면 지워요' : '지우기'}</button>` : ''}</div>
      ${S.file ? `<div class="qt-link"><b>${esc(S.file.name)}</b><div class="qt-btns">${host.canShare(S.file) ? '<button class="btn btn-primary btn-sm" data-do="sendfile">카톡·문자로 파일 보내기</button>' : ''}<button class="btn btn-outline btn-sm" data-do="savefile">이 기기에 저장</button></div></div>` : ''}
      ${l ? `<div class="qt-link"><b>${live_ ? '고객 링크가 열려 있어요' : '유효기간이 지나 고객 링크가 닫혔어요'}</b><small>${live_ ? `주소를 아는 사람은 누구나 ${dayText(today(l.until))}까지 볼 수 있어요` : '날짜를 고치고 새 링크를 만들어 주세요'}</small>
        ${live_ ? `<input readonly value="${esc(host.linkUrl(l.token))}" aria-label="고객 링크 주소">` : ''}
        ${live_ && (l.stale || S.dirty) ? '<p class="qt-gap">고친 내용은 아직 링크에 없어요. 고객은 전에 보낸 내용을 봐요.</p>' : ''}
        <div class="qt-btns">${live_ ? `${host.canShare() ? '<button class="btn btn-primary btn-sm" data-do="send">카톡으로 보내기</button>' : ''}<button class="btn ${host.canShare() ? 'btn-outline' : 'btn-primary'} btn-sm" data-do="copymsg">카톡용 글 복사</button>${phone() ? `<a class="btn btn-outline btn-sm" data-do="sms" href="sms:?&body=${encodeURIComponent(linkText() + '\n' + host.linkUrl(l.token))}">문자</a>` : ''}<a class="btn btn-outline btn-sm" data-do="mail" href="mailto:?subject=${encodeURIComponent(`견적서 - ${S.q.to.name}`)}&body=${encodeURIComponent(linkText() + '\n\n' + host.linkUrl(l.token))}">이메일</a><button class="btn btn-outline btn-sm" data-do="copy">주소 복사</button>${l.stale || S.dirty ? `<button class="btn btn-outline btn-sm" data-do="link" ${off} ${gap.length ? 'disabled' : ''}>고친 내용을 링크에 반영</button>` : ''}` : ''}
        <button class="btn btn-outline btn-sm" data-do="unlink" ${off}>${S.sure === 'unlink' ? '한 번 더 누르면 끊어요' : '링크 끊기'}</button></div></div>` : ''}`;
  }
  let timer = 0;
  const preview = () => { actions(); clearTimeout(timer); timer = setTimeout(paint, 200); };
  async function photos(d) {
    const on = ordered(S.q);
    return Promise.all(d.items.map((x, i) => {
      if (!x.photo) return null; const u = by.get(on[i].photo).photo.url;
      if (!pics.has(u)) pics.set(u, host.photo(u).then(toImage, () => null)); return pics.get(u);
    }));
  }
  async function paint() {
    const d = doc(), im = await photos(d), box = $('#qtPages'); if (!box) return;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const pages = drawPages(d, im); pages.forEach((c, i) => { c.setAttribute('role', 'img'); c.setAttribute('aria-label', `견적서 ${i + 1}쪽`); }); box.replaceChildren(...pages);
  }
  function thumbs(root) { root.querySelectorAll('img[data-pic]').forEach(async (im) => { const u = im.dataset.pic; im.removeAttribute('data-pic'); const b = await host.photo(u).catch(() => null); if (b) im.src = URL.createObjectURL(b); else im.replaceWith(document.createElement('i')); }); }

  // ── 계약서 ──
  const tplNow = () => S.templates.find((t) => t.name === S.tpl) || S.templates[0];
  function auto() {
    const s = (S.q.storeId && host.store && host.store(S.q.storeId)) || {}, biz = String(s.bizNo || s.biz || '');
    return { ...fromQuote(S.q, totals(S.q).total), 오늘: today(), 갑_사업자번호: biz, 갑_대표: s.ceo || '', 갑_주소: s.address || s.addr || '', 갑_전화: s.tel || s.phone || '',
      갑_구분: /^\d{3}-?8\d/.test(biz) ? '법인' : '' };
  }
  function contractHtml() {
    if (!S.q.id) return `<div class="card qt-pad"><p class="qt-none">${S.fail ? esc('견적을 저장하지 못했어요. ' + S.fail) : '견적서에 장비를 넣으면 그 내용으로 계약서를 만들 수 있어요'}</p></div>`;
    if (!S.templates.length) return `<div class="card qt-pad"><p class="qt-none">등록된 계약서 양식이 없어요. 관리자가 회사·계약서 양식에서 넣을 수 있어요</p></div>`;
    const t = tplNow(), v = valuesOf(t, auto(), S.typed);
    return `<div class="qt-two"><div class="card qt-pad"><div class="qt-f"><label style="flex:1 1 200px">계약서 종류<select id="qtTpl">${S.templates.map((x) => `<option ${x === t ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>
      <div class="qt-hear"><label for="qtTerms"><b>계약 조건을 쭉 적으면 칸에 넣어요</b></label><textarea id="qtTerms" rows="3" placeholder="예: 선불 500만원, 건당 40원씩 차감, 끝나면 다시 지급, 3년, 5,000원 미만 제외">${esc(S.terms)}</textarea>
        <div class="qt-btns"><button class="btn btn-primary btn-sm" data-do="terms">조건 넣기</button></div>${S.termSay ? `<p class="qt-heard">${esc(S.termSay)}</p>` : ''}</div>
      <div class="qt-f" id="qtFields">${t.fields.filter((f) => holds(f.when, v)).map((f) => `<label style="width:${f.type === '긴글' || /주소/.test(f.label) ? '100%' : '172px'}">${esc(f.label)}${f.options ? `<select data-c="${esc(f.key)}">${f.options.map((o) => `<option ${o === v[f.key] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
        : f.type === '긴글' ? `<textarea data-c="${esc(f.key)}" rows="2">${esc(v[f.key])}</textarea>` : `<input data-c="${esc(f.key)}" ${f.type === '날짜' ? 'type="date"' : f.type === '숫자' ? 'inputmode="numeric" data-n' : ''} value="${esc(f.type === '숫자' ? numText(v[f.key]) : v[f.key])}">`}</label>`).join('')}</div>
      ${t.notes.length ? `<div class="qt-note"><b>직원만 보는 확인할 점</b><ul>${t.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}</div>
      <div class="card qt-pad"><div id="qtCAct"></div><div id="qtPaper" class="qt-paper"></div></div></div>`;
  }
  const contract = () => { const t = tplNow(); return { t, ...fill(t, valuesOf(t, auto(), S.typed)) }; };
  function contractView() {
    const box = $('#qtPaper'); if (!box) return;
    const { t, blocks, empty, wrong } = contract();
    $('#qtCAct').innerHTML = `${wrong.length ? `<p class="qt-gap">${esc(wrong.join(', '))}</p>` : ''}${empty.length ? `<p class="qt-gap">빈칸으로 나가요: ${esc(empty.join(', '))}</p>` : ''}
      <div class="qt-btns"><span class="qt-state" role="status">${stateHtml()}</span><button class="btn btn-primary" data-do="cdoc" ${S.busy || wrong.length ? 'disabled' : ''}>계약서 파일 받기 (.doc)</button></div>`;
    let h = t.draft ? `<p class="qt-draft">${esc(t.draft)}</p>` : '', tr = '';
    for (const b of blocks) {
      if (tr && b.t !== tr) { h += '</table>'; tr = ''; }
      if (b.t === 'tr' || b.t === 'bx') { if (!tr) { h += `<table class="${b.t}">`; tr = b.t; } h += `<tr>${b.cells.map((c, i) => `<td${i === b.cells.length - 1 && i < 3 ? ` colspan="${4 - i}"` : ''}>${esc(c)}</td>`).join('')}</tr>`; }
      else h += b.t === 'title' ? `<h3>${esc(b.s)}</h3>` : b.t === 'h' ? `<h4>${esc(b.s)}</h4>` : `<p class="${b.t}">${esc(b.s)}</p>`;
    }
    box.innerHTML = h + (tr ? '</table>' : '');
  }

  // ── 관리자: 견적 내는 회사, 계약서 양식 ──
  const setHtml = () => `<div class="card qt-pad"><h3>견적 내는 회사</h3><div id="qtSup">${[...S.suppliers, {}].map((s) => `<div class="qt-f qt-supr">${FROM_KEYS.map((k) => `<label style="width:${k === 'address' || k === 'account' ? '260px' : '150px'}">${FROM_LABEL[k]}<input data-s="${k}" value="${esc(s[k])}"></label>`).join('')}</div>`).join('')}</div>
      <p class="qt-none">상호를 지우고 저장하면 그 회사가 빠져요. 이미 저장한 견적은 그대로예요.</p>
      <h3>프리셋의 대략 가격</h3><details class="qt-guide"><summary>장비 ${S.guide.length}가지의 이름, 규격, 단가</summary><p class="qt-none">견적 표에 이 값이 먼저 채워져요. 이름과 단가를 모두 비우면 빠져요. 모델을 적어 두면 상품 목록의 그 모델 사진을 써요.</p>
        ${KIT.map(([k]) => { const g = guideOf(k) || {}; return `<div class="qt-f qt-gd" data-kind="${esc(k)}"><b>${esc(PARTS[partOf({ kind: k, month: MONTHLY.has(k) })])}<br>${esc(labelOf(k))}</b>${[['name', '견적서에 적을 이름', 170], ['spec', '규격', 230], ['model', '모델', 100], ['price', '단가', 100], ['at', '언제 값', 110]].map(([f, t, w]) => f === 'spec' ? `<label style="width:${w}px">${t}<textarea data-gd="spec" rows="2">${esc(g.spec)}</textarea></label>` : `<label style="width:${w}px">${t}<input data-gd="${f}" ${f === 'price' ? 'inputmode="numeric" data-n' : ''} value="${esc(f === 'price' ? numText(g.price) : g[f])}"></label>`).join('')}</div>`; }).join('')}</details>
      <h3>계약서 양식</h3><div id="qtTpls">${[...(S.src || []), ''].map((t, i) => `<details ${t ? '' : 'class="add"'}><summary>${esc(t ? (parseTemplate(t) || { name: '읽지 못한 양식' }).name : '양식 더하기')}</summary><textarea data-t rows="16" spellcheck="false" aria-label="계약서 양식 ${i + 1}">${esc(t)}</textarea></details>`).join('')}</div>
      <div class="qt-btns"><button class="btn btn-primary" data-do="setsave">저장</button><label class="btn btn-outline qt-file">설정 파일 불러오기<input type="file" id="qtSetFile" accept=".json,application/json"></label></div></div>`;

  const dates = () => { const b = $('#qtDates'); if (b) b.textContent = `${dayText(S.q.date)}, ${dayText(S.q.valid)}까지`; };
  // ── 움직임 ──
  const say = (s, bad) => { const b = $('#qtSay'); if (b) { b.textContent = s; b.classList.toggle('bad', !!bad); } };
  function touch() { S.dirty = true; S.file = null; S.sure = ''; later(); preview(); }
  async function run(fn, done) {
    if (S.busy) return; S.busy = true; S.sure = ''; actions(); say('');
    let m = done, bad = false; try { const r = await fn(); if (typeof r === 'string') m = r; } catch (e) { m = e.message || '저장하지 못했어요. 다시 눌러 주세요'; bad = true; }
    S.busy = false; if (S.tab === 'contract') contractView(); else actions(); say(m || '', bad);
  }
  const got = (r) => { S.q.id = r.quote.id; S.q.no = r.quote.no; S.version = r.version; S.link = r.link; };
  // ── 자동 저장: 적기를 멈추면 저장한다. 저장은 한 번에 하나씩 차례로 (겹치면 같은 견적이 두 개 생긴다) ──
  const worth = () => S.dirty && !!(S.q.id || live(S.q).length), unsaved = () => worth() || (S.cdirty && !!S.q.id);
  const stateHtml = () => (S.fail && unsaved() ? `<b>저장하지 못했어요</b> ${esc(S.fail)} <button class="btn btn-outline btn-sm" data-do="save">다시 저장</button>` : unsaved() ? '저장하는 중이에요' : S.q.id ? '✓ 저장됐어요' : '장비를 넣으면 저절로 저장돼요');
  const showState = () => el.querySelectorAll('.qt-state').forEach((b) => { b.innerHTML = stateHtml(); });
  let wait = 0, chain = Promise.resolve();
  const inTurn = (fn) => (chain = chain.catch(() => {}).then(fn)), save = () => inTurn(saveNow), csave = () => inTurn(csaveNow);
  function later(ms = 1200) { clearTimeout(wait); if (unsaved()) wait = setTimeout(flush, ms); showState(); }
  async function flush() {
    clearTimeout(wait); const q = S.q; if (S.busy) { later(); return; }   // 링크를 만드는 사이에 판 번호가 바뀌지 않게
    try { if (worth()) await save(); if (S.cdirty && S.q.id && S.q === q) await csave(); S.fail = ''; if (unsaved()) later(); }
    catch (e) { S.fail = e.message || '잠시 뒤에 다시 눌러 주세요'; }
    showState();
  }
  // 창을 닫거나 다른 앱으로 넘어갈 때 남은 것을 바로 저장한다
  document.addEventListener('visibilitychange', () => { if (document.hidden && unsaved()) flush(); });
  window.addEventListener('beforeunload', (e) => { if (unsaved()) { flush(); e.preventDefault(); e.returnValue = ''; } });
  async function saveNow() {
    if (!S.dirty && S.q.id) return;
    const isNew = !S.q.id, sent = JSON.stringify(S.q), was = S.q, r = await host.api('/api/quotes', { op: 'save', quote: { ...S.q, items: live(S.q) }, version: S.version });
    if (S.q !== was) return;
    S.dirty = JSON.stringify(S.q) !== sent; got(r); $('.qt-now').textContent = `${S.q.no} ${S.q.to.name}`; if (isNew) preview();
    const q = r.quote, mine = { ...S.list.find((x) => x.id === q.id), id: q.id, no: q.no, to: q.to.name, date: q.date, valid: q.valid, total: totals(q).total, by: q.staff.name, link: !!(r.link && r.link.until > Date.now()) };
    S.list = [mine, ...S.list.filter((x) => x.id !== q.id)]; const b = el.querySelector('[data-tab=list]'); if (b) b.textContent = '저장한 견적 ' + S.list.length;
  }
  /** 다른 견적으로 넘어가기 전에 남은 것을 저장한다. 저장하지 못했을 때만 묻는다 */
  const leave = async (go) => { if (unsaved()) await flush(); if (!unsaved()) { S.fail = ''; return go(); } S.next = go; const b = $('#qtSay'); b.className = 'qt-say bad'; b.innerHTML = '저장하지 못한 내용이 있어요 <button class="btn btn-primary btn-sm" data-do="keep">저장하고 넘어가기</button> <button class="btn btn-outline btn-sm" data-do="drop">버리고 넘어가기</button>'; };
  const priced = () => { const k = priceKey(cleanQuote(S.q)); if (S.q.priceOk !== k) { S.q.priceOk = k; S.dirty = true; } };
  const linkText = () => `${S.q.to.name} 견적서예요. ${dayText(today(S.link.until))}까지 볼 수 있어요. ${S.q.from.name}`;
  const share = (how, d) => host.share(d).then(() => sent(how), (e) => { if (!e || e.name !== 'AbortError') say('보내기 창을 열지 못했어요. 주소 복사나 저장을 눌러 주세요', true); });
  // 보내기를 누른 것만 안다. 고객이 받았는지는 알 수 없다
  const sent = (how) => { if (S.q.id) host.api('/api/quotes', { op: 'sent', id: S.q.id, how }).catch(() => {}); };
  async function csaveNow() { const c = { tpl: tplNow().name, values: S.typed }, was = JSON.stringify(c), r = await host.api('/api/quotes', { op: 'contract', id: S.q.id, contract: c }); S.cdirty = JSON.stringify({ tpl: tplNow().name, values: S.typed }) !== was; return r; }

  const DO = {
    new: () => leave(() => open(null)),
    open: (b) => leave(async () => { try { const r = await host.api('/api/quotes?id=' + encodeURIComponent(b.dataset.id)); S.tab = 'quote'; open(r); } catch (e) { say(e.message, true); } }),
    tab: async (b) => { if (b.dataset.tab !== S.tab && unsaved()) await flush(); S.tab = b.dataset.tab; draw(); if (S.tab === 'list') host.api('/api/quotes').then((x) => { S.list = x.list; const l = $('#qtList'); if (l) l.innerHTML = listRows(today()); }, () => {}); },
    keep: () => run(async () => { if (S.cdirty) await csave(); await save(); const go = S.next; S.next = null; S.dirty = false; if (go) setTimeout(go); }),
    drop: () => { const go = S.next; S.dirty = S.cdirty = false; S.next = null; if (go) go(); },
    del: (b, i) => { S.q.items.splice(i, 1); S.pick = null; rows(); touch(); },
    fold: (b) => { const i = b.dataset.s; S.open[i] = b.getAttribute('aria-expanded') !== 'true'; rows(); }, goto: (b) => { S.open[b.dataset.s] = true; rows(); $(`#qs-${b.dataset.s}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    soft: (b) => {
      if (swNow() === b.dataset.sw) return; const of = (k) => S.q.items.find((x) => x.kind === k), to = b.dataset.sw, pair = ['투게더 OPR', '토마토 포스'], n = (of(to === SOFTS[1] ? pair[0] : pair[1]) || {}).qty || 0;
      S.q.items = S.q.items.filter((x) => { const r = rowOf(x.kind); return !r || !r.sw; }); S.sw = to; ensure(); of(to === SOFTS[1] ? pair[1] : pair[0]).qty = n; if (n && to === SOFTS[0]) { of('투게더 MGR').qty = 1; of('투게더 가격 비교').qty = 1; } rows(); touch();
    },
    tosend: () => $('#qtSend').scrollIntoView({ behavior: 'smooth', block: 'start' }),
    hear: () => { const t = S.hear.trim(); if (S.mic) { S.mic.on = false; S.mic.r.stop(); } if (!t) { say('먼저 말하거나 적어 주세요', true); $('#qtHear').focus(); return; } takeHeard(t); },
    mic, unhear: () => { const u = S.undo; if (!u) return; Object.assign(S.q, { items: u.items, vat: u.vat, to: u.to, storeId: u.storeId, memo: u.memo }); if (!S.laid) S.hear = u.text; S.undo = S.pick = null; S.heard = '넣기 전으로 되돌렸어요'; S.posQ = null; S.dirty = true; draw(); },
    kit: (b) => { const n = Math.min(99, Number(b.dataset.n || String($('#qtKitN').value).replace(/\D/g, '')) || 0); if (!n) { say('포스 대수를 적어 주세요', true); return; } if (!b.dataset.n) S.kitN = n; keepUndo(); layKit(n, false, null); S.kept = {}; laid(`포스 ${n}대 매장에 들어가는 수량을 채웠어요. 단가는 예전 견적의 대략값이니 확인해 주세요.`); },
    preset: (b) => {
      const p = S.presets.find((x) => x.id === b.dataset.id); if (!p) return; keepUndo(); S.q.items = cleanQuote({ items: p.items }).items; for (const x of S.q.items) x.kind = rowName(x.kind, x.kind); S.sw = ''; if (p.memo && !S.q.memo) S.q.memo = p.memo;
      // 저장해 둔 가격을 쓰되, 그사이 상품 목록의 판매가가 달라졌으면 그 줄에 알려 준다
      for (const x of S.q.items) { const it = by.get(x.ref), n = info(x); n.said = x.price != null; if (it && it.price != null && x.price != null && !x.free && it.price !== x.price) n.notes = [...n.notes, `지금 상품 목록의 판매가는 ${won(it.price)}원이에요`]; if (x.photo && !by.has(x.photo)) x.photo = null; }
      laid(`‘${p.name}’ 구성을 채웠어요.`);
    },
    apart: (b) => { if (modeOf(b.dataset.g) === b.dataset.m) return; setApart(b.dataset.g, b.dataset.m); $('#qtMemo').value = S.q.memo; rows(); touch(); },
    split: (b) => { const g = b.dataset.g; run(async () => {
      const from = S.q, was = new Map(S.kept[g] || []); await save(); const q = fresh(), n = posN();
      Object.assign(q, { to: { ...from.to }, storeId: from.storeId, from: { ...from.from }, staff: { ...from.staff }, date: from.date, valid: from.valid, vat: from.vat, items: KIT.filter(([k]) => APART[g].includes(k)).map(([k, f]) => { const old = from.items.find((x) => x.kind === k); return { ...(old ? structuredClone(old) : line(k, 0, false)), qty: was.size ? was.get(k) || 0 : f(n) }; }).filter((x) => x.qty > 0) });
      setTimeout(() => { open(null); S.q = q; q.items.forEach((x) => { side.delete(x); fillRow(x); }); S.posQ = null; S.dirty = true; draw(); say(`먼저 만든 견적 ${from.no}은 저장했어요. 이건 같은 매장의 ${GROUP[g]} 견적서예요`); });
    }); },
    inc: (b, i) => { const x = S.q.items[i]; if (x.inc) { const g = guideOf(x.kind), it = by.get(x.ref); delete x.inc; x.price = it && it.price != null ? it.price : g ? g.price : null; } else { x.inc = true; x.price = 0; x.free = false; } rows(); touch(); },
    from: (b) => { const s = S.suppliers.find((x) => x.name === b.dataset.name); if (!s) return; S.q.from = { ...s }; $('#qtFrom').innerHTML = fromHtml(); touch(); },
    month: (b, i) => { const x = S.q.items[i]; if (x.month) delete x.month; else x.month = true; S.open[partOf(x)] = true; rows(); touch(); },
    nofree: (b, i) => { Object.assign(S.q.items[i], { free: true, price: 0 }); rows(); touch(); },
    prenew: () => { if (!live(S.q).length) { say('먼저 장비를 넣고 저장해 주세요', true); return; } S.preset = { name: '' }; redraw(); $('#qtPreName').focus(); },
    preclose: () => { S.preset = null; redraw(); }, pretidy: () => { S.preset = S.preset && S.preset.tidy ? null : { tidy: true }; redraw(); },
    presave: () => run(async () => {
      const name = $('#qtPreName').value.trim(); if (!name) throw new Error('프리셋 이름을 적어 주세요');
      if (S.presets.some((x) => x.name === name) && S.preset.over !== name) { S.preset = { name, over: name }; redraw(); return '같은 이름의 프리셋이 있어요. 한 번 더 누르면 이 구성으로 바꿔요'; }
      take(await host.api('/api/quotes', { op: 'preset', name, items: live(cleanQuote(S.q)), memo: S.q.memo, over: !!S.preset.over })); S.preset = null; redraw(); return `‘${name}’ 프리셋을 저장했어요. 다른 직원에게도 보여요`;
    }),
    preoff: (b) => { if (!S.preset || S.preset.sure !== b.dataset.id) { S.preset = { tidy: true, sure: b.dataset.id }; redraw(); return; } run(async () => { take(await host.api('/api/quotes', { op: 'unpreset', id: b.dataset.id })); S.preset = S.presets.length ? { tidy: true } : null; redraw(); return '프리셋을 지웠어요. 이미 만든 견적은 그대로예요'; }); },
    choose: (b, i) => { const x = S.q.items[i]; S.pick = S.pick === x ? null : x; S.more = false; rows(); }, more: () => { S.more = true; rows(); },
    put: (b, i) => { put(S.q.items[i], b.dataset.ref, true); S.pick = live(S.q).find((x) => !x.name && x.kind) || null; S.more = false; rows(); touch(); },
    asis: (b, i) => { const x = S.q.items[i]; x.name = x.kind; S.pick = null; rows(); touch(); },
    cond: (b, i) => { const x = S.q.items[i], u = !!b.dataset.u, said = info(x).said; if (x.used === u) return; x.used = u; if (x.kind && x.kind !== x.name) { Object.assign(x, { ref: '', name: '', spec: '', photo: null }); if (!said) x.price = null; side.delete(x); info(x).said = said; if (rowOf(x.kind)) { fillRow(x); if (x.inc && u) delete x.inc; } else seek(x); if (!x.name) S.pick = x; } rows(); touch(); },
    unfree: (b, i) => { Object.assign(S.q.items[i], { free: false, price: null }); rows(); touch(); },
    dropblank: () => { live(S.q).filter((x) => !x.name).forEach((x) => { x.qty = 0; }); rows(); touch(); }, dropfree: () => { live(S.q).filter((x) => x.name && noPrice(x)).forEach((x) => { x.qty = 0; }); rows(); touch(); },
    allfree: () => { live(S.q).filter((x) => x.name && noPrice(x)).forEach((x) => { x.price = 0; x.free = true; }); rows(); touch(); },
    // 가격을 보고 누르는 단추 하나로 확인과 링크 만들기를 함께 한다
    oklink: () => { S.q.priceOk = priceKey(cleanQuote(S.q)); S.dirty = true; S.file = null; DO.link(); },
    priceok: () => { S.q.priceOk = priceKey(cleanQuote(S.q)); touch(); },
    terms: () => { const r = readTerms(S.terms, S.templates); if (!r.tpl) { S.termSay = '선불인지 후불인지 함께 적어 주세요'; draw(); return; } S.tpl = r.tpl; Object.assign(S.typed, r.values); S.cdirty = true; S.termSay = `${r.tpl}에 넣은 것: ${r.read.join(', ')}${r.miss.length ? `. 넣지 못한 것: ${r.miss.join(', ')}` : ''}`; draw(); },
    pic: (b) => { const p = b.nextElementSibling; p.hidden = !p.hidden; if (!p.hidden) p.querySelector('input').focus(); }, nopic: (b, i) => { S.q.items[i].photo = null; rows(); touch(); },
    save: () => { S.fail = ''; showState(); flush(); },
    // 공유창은 누른 그 순간에만 열 수 있다(사파리) → 파일을 먼저 만들어 두고, 보내기는 따로 누른다
    pdf: () => run(async () => { await save(); const d = doc(); S.file = new File([await pdfFile(drawPages(d, await photos(d)))], fileName(d), { type: 'application/pdf' }); return '파일을 만들었어요. 보내거나 저장해 주세요'; }),
    print: () => run(async () => { priced(); await save(); const d = doc(); await printPages(drawPages(d, await photos(d)), fileName(d).replace(/\.pdf$/, '')); return '인쇄 창을 열었어요'; }),
    pdfnow: () => run(async () => { priced(); await save(); const d = doc(), f = new File([await pdfFile(drawPages(d, await photos(d)))], fileName(d), { type: 'application/pdf' }), m = await host.save(f, f.name); sent('file'); return m || 'PDF 파일을 저장했어요. 다운로드 폴더에 있어요'; }),
    sendfile: () => share('file', { files: [S.file], title: S.file.name }),
    savefile: () => run(async () => { const m = await host.save(S.file, S.file.name); sent('file'); return m || '이 기기에 저장했어요'; }),
    send: () => share('link', { title: '견적서', text: linkText(), url: host.linkUrl(S.link.token) }),
    link: () => run(async () => { await save(); const had = S.link; got(await host.api('/api/quotes', { op: 'link', id: S.q.id, version: S.version })); preview(); return had && had.until > Date.now() ? '고친 내용을 링크에 반영했어요' : '고객 링크를 만들었어요. 아래에서 보내 주세요'; }),
    sms: () => sent('link'), mail: () => sent('link'),
    copymsg: () => run(async () => { await host.copy(linkText() + '\n' + host.linkUrl(S.link.token)); sent('copy'); return '안내 글과 주소를 복사했어요. 카톡 대화창에 붙여 넣어 주세요'; }),
    copy: () => run(async () => { await host.copy(host.linkUrl(S.link.token)); sent('copy'); return '주소를 복사했어요'; }),
    unlink: () => { if (S.sure !== 'unlink') { S.sure = 'unlink'; actions(); return; } run(async () => { const r = await host.api('/api/quotes', { op: 'unlink', id: S.q.id }); S.link = r.link; }, '링크를 끊었어요. 그 주소로는 이제 못 열어요'); },
    remove: () => { if (S.sure !== 'remove') { S.sure = 'remove'; actions(); return; } run(async () => { await host.api('/api/quotes', { op: 'remove', id: S.q.id }); S.list = S.list.filter((x) => x.id !== S.q.id); setTimeout(() => { open(null); say('견적을 지우고 고객 링크도 끊었어요'); }); }); },
    tocontract: () => run(async () => { await save(); S.tab = 'contract'; setTimeout(draw); }),
    cdoc: () => run(async () => { await csave(); const { t, blocks } = contract(), d = today().replace(/-/g, '').slice(2); return (await host.save(docFile(blocks, t.draft), `${S.q.to.name}_${d}.doc`.replace(/[\\/:*?"<>|\s]+/g, '_'))) || '계약서 파일을 만들었어요. 워드나 한글로 열어 확인해 주세요'; }),
    setsave: () => run(async () => {
      const suppliers = [...el.querySelectorAll('.qt-supr')].map((r) => Object.fromEntries([...r.querySelectorAll('[data-s]')].map((i) => [i.dataset.s, i.value])));
      const templates = [...el.querySelectorAll('[data-t]')].map((x) => x.value).filter((x) => x.trim()); const bad = templates.find((x) => !parseTemplate(x));
      if (bad) throw new Error('읽지 못한 계약서 양식이 있어요. 첫 줄의 @이름과 --- 줄을 확인해 주세요');
      const guide = cleanGuide([...el.querySelectorAll('.qt-gd')].map((r) => ({ kind: r.dataset.kind, ...Object.fromEntries([...r.querySelectorAll('[data-gd]')].map((i) => [i.dataset.gd, i.value])) })));
      take(await host.api('/api/quotes', { op: 'settings', suppliers, templates, guide })); if (!S.q.from.name && S.suppliers.length === 1) S.q.from = { ...S.suppliers[0] };
      const now = S.suppliers.find((s) => s.name === S.q.from.name); if (now && JSON.stringify(now) !== JSON.stringify(S.q.from)) { S.q.from = { ...now }; S.dirty = true; }   // 열어 둔 견적에도 새 정보를 넣는다
      setTimeout(() => { draw(); say('저장했어요'); });
    }),
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (!b || !el.contains(b) || b.disabled) return; const r = b.closest('.qt-row'); DO[b.dataset.do](b, r ? +r.dataset.i : -1); });
  for (const ev of ['input', 'focusin']) el.addEventListener(ev, (e) => { const k = e.target.dataset.ac; if (k) { host.ac.live(k, e.target.dataset.key || 'q', e.target); thumbs(el); } });
  el.addEventListener('keydown', (e) => { const k = e.target.dataset.ac; if (k === 'quoteStore' && e.key === 'Tab') host.ac.hide(k, 'q');   // Tab 은 다음 칸으로 갈 뿐이다. 적은 이름을 목록의 첫 매장으로 바꾸지 않는다
    else if (k && !e.isComposing) { host.ac.key(k, e.target.dataset.key || 'q', e); thumbs(el); } });
  // 엑셀처럼: Enter 와 위아래 화살표로 같은 칸의 다음 줄로 간다. 칸에 들어가면 적힌 값이 골라져 바로 덮어쓸 수 있다
  el.addEventListener('keydown', (e) => {
    const k = e.target.dataset.k; if ((k !== 'qty' && k !== 'price') || e.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault(); const l = [...el.querySelectorAll(`#qtRows [data-k=${k}]`)], to = l[l.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1)]; if (to) to.focus();
  });
  el.addEventListener('focusin', (e) => { if (e.target.dataset.k === 'qty' || e.target.dataset.k === 'price') e.target.select(); });
  el.addEventListener('focusout', (e) => { const k = e.target.dataset.ac; if (k) setTimeout(() => host.ac.hide(k, e.target.dataset.key || 'q'), 200); });
  el.addEventListener('input', (e) => {
    const t = e.target, q = S.q, v = t.value, r = t.closest('.qt-row');
    if (t.dataset.n !== undefined || t.dataset.k === 'qty' || t.dataset.k === 'price') t.value = numText(v);
    if (t.id === 'qtHear') { S.hear = v; return; } if (t.id === 'qtTerms') { S.terms = v; return; } if (t.id === 'qtKitN' || t.dataset.k === 'pick' || t.dataset.k === 'add') return;
    if (t.id === 'qtFind') { S.find = v; $('#qtList').innerHTML = listRows(today()); return; }
    if (t.dataset.c) {
      S.typed[t.dataset.c] = t.dataset.n !== undefined ? v.replace(/[^0-9]/g, '') : v; S.cdirty = true;
      if (t.tagName === 'SELECT') { draw(); const s = $(`[data-c="${t.dataset.c}"]`); if (s) s.focus(); } else { later(); contractView(); } return;
    }
    if (r && t.dataset.k) {
      const x = q.items[+r.dataset.i], k = t.dataset.k, n = v.replace(/[^0-9]/g, '');
      x[k] = k === 'price' ? (n === '' ? null : Number(n)) : k === 'qty' ? Math.min(9999, Number(n)) : v;
      if (k === 'price') { x.free = false; if (x.price) delete x.inc; info(x).said = true; }
      if (k === 'qty' && x.inc && x.qty && !posQty()) { const g = guideOf(x.kind); delete x.inc; x.price = g ? g.price : null; r.querySelector('[data-k=price]').value = numText(x.price); }   // 포스 없이 따로 파는 것
      sync(); touch(); return;
    }
    const set = { 'quoteStoreInput-q': () => { q.to.name = v; q.storeId = ''; storeNote(); }, qtPerson: () => { q.to.person = v; }, qtStaff: () => { q.staff.name = v; }, qtStaffTel: () => { q.staff.phone = v; }, qtMemo: () => { q.memo = v; },  qtVat: () => { q.vat = v; },
      qtValid: () => { if (v) q.valid = v; dates(); },
      qtDate: () => { if (!v) return; q.date = v; q.valid = addDays(v, VALID_DAYS); $('#qtValid').value = q.valid; dates(); } }[t.id];
    if (set) { set(); touch(); }
  });
  el.addEventListener('change', async (e) => {
    const t = e.target, r = t.closest('.qt-row'), x = r && S.q.items[+r.dataset.i];
    if (x && t.dataset.k === 'pick') { pickOption(x, t.value); return; }
    if (t.dataset.k === 'add' && t.value) { addRow(+t.dataset.s, t.value); return; }
    if (e.target.id === 'qtTpl') { S.tpl = e.target.value; S.cdirty = true; draw(); }
    if (e.target.id === 'qtSetFile' && e.target.files[0]) {
      try { const j = JSON.parse(await e.target.files[0].text()); if (Array.isArray(j.suppliers)) S.suppliers = j.suppliers; if (Array.isArray(j.templates)) S.src = j.templates; if (Array.isArray(j.guide)) S.guide = cleanGuide(j.guide); draw(); say('파일을 읽었어요. 확인하고 저장을 눌러 주세요'); } catch (_) { say('읽지 못한 파일이에요', true); }
    }
  });
  const a = host.asked;
  if (!a) { open(null); return; }
  // 메신저 업무에서 왔다: 그 업무의 견적이 이미 있으면 새로 만들지 않고 연다
  try {
    const had = a.id ? a.id : a.job ? ((await host.api('/api/quotes?job=' + encodeURIComponent(a.job))).quotes[0] || {}).id : '';
    if (had) { open(await host.api('/api/quotes?id=' + encodeURIComponent(had))); if (!a.id) say('이 업무로 만들어 둔 견적을 열었어요'); return; }
  } catch (e) { open(null); say(e.message, true); return; }
  open(null); const s = a.store && host.store(a.store);
  S.q.job = { id: a.job, text: '' }; S.q.storeId = a.store; S.q.to.name = (s && (s.name || s.storeName)) || a.name;
  S.hear = a.text; if (a.text) { takeHeard(a.text); if (S.undo) S.undo = null; } else draw();
}
