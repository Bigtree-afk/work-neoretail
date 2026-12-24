// 📑 밴 제안서 직원 화면 — 목록 → 양식 고르기 → 채우기(옆에 바로 보임) → 보내기
import * as api from './api.js';
import { BASES, COMPANIES, EQUIP_CHIPS, FORMATS, HOWS, KEEP_DAYS, PAYS, STATES, STEP_CHIPS, SUPPORT_CHIPS, VATS, addDays, asDefaults, blank, clean, comma, defClosing, defLead, defTitle, digits, formatOf, koDate, kstToday, missing, won } from './model.js';
import { esc, renderFlow, renderPages } from './render.js';
import { canShareFiles, canShareText, isPhone as onPhone, makeFiles, save as saveFiles, share, smsHref } from './send.js';
import { sample } from './sample.js';

const $ = (id) => document.getElementById(id), app = $('app'), dlg = $('dlg');
const isPhone = onPhone || api.DEMO;   // 예시 화면에서는 휴대폰 단추까지 보여 준다
const mem = { get(k) { try { return JSON.parse(localStorage.getItem('nsprop_' + k)); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem('nsprop_' + k, JSON.stringify(v)); } catch (_) {} } };
let L = { items: [], defaults: {}, me: '', admin: false }, P = null, id = '', ver = 0, saved = '', busy = false, shape = 'paper', storeList = null;
let toastT; const toast = (m) => { $('toast').textContent = m; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').textContent = ''; }, 4500); };
const now = () => JSON.stringify(clean(P)), dirty = () => P && now() !== saved;
const when = (t) => { const d = new Date(t + 9 * 3600e3).toISOString(); return `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${d.slice(11, 16)}`; };

/* ── 목록 ── */
async function home() {
  P = null;
  try { L = await api.list(); } catch (e) {
    app.innerHTML = `<header class="top"><h1>밴 제안서</h1></header><div class="none"><p>${esc(e.message)}</p>${e.status === 401 ? '<p>work에 로그인한 뒤 이 화면을 다시 열어 주세요.</p>' : ''}<a class="b main" href="/">work로 가기</a></div>`; return;
  }
  app.innerHTML = `<header class="top"><h1>밴 제안서</h1><span class="sp"></span><a class="b" href="/">work로</a></header><main class="home">
    <h2>새 제안서</h2><div class="fmts">${FORMATS.map((f) => `<button type="button" class="fmt" data-new="${f.key}"><span class="pv" aria-hidden="true"><div data-pv="${f.key}"></div></span><span class="tx"><b>${f.name}</b><span>${f.hint}</span></span></button>`).join('')}</div>
    <h2>만든 제안서</h2>${L.items.length ? `<ul class="list">${L.items.map((x) => `<li><button type="button" class="go" data-open="${esc(x.id)}"><b>${esc(x.to || '이름 없음')}</b>${x.links ? '<span class="on">링크 있음</span>' : ''}<small>${esc([formatOf(x.type).name, x.company, when(x.at) + ' ' + x.by, x.until && x.until < kstToday() ? '유효기간 지남' : ''].filter(Boolean).join(' · '))}</small></button><button type="button" class="b" data-copy="${esc(x.id)}">복사</button></li>`).join('')}</ul>` : '<div class="list none">아직 만든 제안서가 없어요. 위에서 양식을 골라 주세요.</div>'}</main>`;
  for (const el of app.querySelectorAll('[data-pv]')) { const pg = renderPages(el, sample(el.dataset.pv)); pg.slice(1).forEach((x) => x.remove()); const s = Math.min(.24, (el.parentElement.clientWidth - 44) / 794); el.style.transform = `scale(${s}) translateX(-50%)`; }
}
const stamp = (p) => { const d = kstToday(), me = mem.get('me') || {}; return { ...p, date: d, until: addDays(d, KEEP_DAYS), staff: p.staff || me.staff || L.me || '', phone: p.phone || me.phone || '' }; };
function start(type) { edit(stamp({ ...blank(type), ...(L.defaults[type] || {}), type }), '', 0); }
async function openOne(x, copy) {
  try { const { item } = await api.read(x); copy ? edit(stamp({ ...item.data, to: '', person: '', addr: '' }), '', 0) : edit(item.data, item.id, item.version); if (copy) toast('내용을 복사했어요. 받는 곳을 새로 적어 주세요'); } catch (e) { toast(e.message); }
}

/* ── 채우기 ── */
const f = (label, inner, hint = '') => `<div class="f"><label>${label}${hint ? ` <span class="h">${hint}</span>` : ''}${inner}</label></div>`;
const T = (k, label, ph = '', hint = '', type = 'text') => f(label, `<input type="${type}" id="i-${k}" data-k="${k}" value="${esc(P[k])}" placeholder="${esc(ph)}" autocomplete="off">`, hint);
const N = (k, label, unit, hint = '') => `<div class="f"><label for="i-${k}">${label}${hint ? ` <span class="h">${hint}</span>` : ''}</label><div class="unit"><input type="text" inputmode="numeric" id="i-${k}" data-k="${k}" data-n value="${comma(P[k])}" autocomplete="off"><i>${unit}</i></div><p class="say" data-say="${k}"></p></div>`;
const A = (k, label, ph) => f(label, `<textarea id="i-${k}" data-k="${k}" placeholder="${esc(ph)}">${esc(P[k])}</textarea>`);
const seg = (k, list) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-set="${k}" data-v="${esc(v)}" aria-pressed="${P[k] === v}">${esc(t)}</button>`).join('')}</div>`;
const sel = (a, i, k, list, name) => `<select data-r="${a}.${i}.${k}" aria-label="${name}">${list.map((v) => `<option value="${v}"${P[a][i][k] === v ? ' selected' : ''}>${v || name}</option>`).join('')}</select>`;
const inp = (a, i, k, ph, n) => `<input type="text" data-r="${a}.${i}.${k}"${n ? ' inputmode="numeric"' : ''} value="${esc(P[a][i][k])}" placeholder="${ph}" aria-label="${ph}" autocomplete="off">`;
const ROW = {
  supports: (i) => inp('supports', i, 'name', '지원 내용') + inp('supports', i, 'note', '자세한 말 (선택)'),
  equips: (i) => `<div class="c2 q">${inp('equips', i, 'name', '장비 이름')}${inp('equips', i, 'qty', '수량', 1)}</div><div class="c2">${sel('equips', i, 'how', HOWS, '제공 방법')}${inp('equips', i, 'note', '비고')}</div>`,
  stores: (i) => `<div class="c2">${inp('stores', i, 'name', '매장 이름')}${inp('stores', i, 'area', '지역')}</div><div class="c2">${sel('stores', i, 'state', STATES, '상태')}${inp('stores', i, 'note', '비고')}</div>`,
  steps: (i) => `<div class="c2">${inp('steps', i, 'what', '할 일')}${inp('steps', i, 'when', '언제 (선택)')}</div>`,
};
const NEW = { supports: { name: '', note: '' }, equips: { name: '', qty: '', how: '', note: '' }, stores: { name: '', area: '', state: '', note: '' }, steps: { when: '', what: '', note: '' } };
const MAX = { supports: 12, equips: 24, stores: 60, steps: 10 };
const rowsOf = (a, chips) => `<div data-rows="${a}">${P[a].map((_, i) => `<div class="row">${ROW[a](i)}<button type="button" class="rm" data-rm="${a}.${i}" aria-label="이 줄 빼기">×</button></div>`).join('')}</div>
  <div class="chips">${(chips || []).filter((c) => !P[a].some((x) => (x.name || x.what) === c)).map((c) => `<button type="button" data-add="${a}" data-v="${esc(c)}">${esc(c)} 넣기</button>`).join('')}<button type="button" data-add="${a}" data-v="">직접 적기</button></div>`;
const G = (k, title, small, inner, on) => `<details class="g" data-g="${k}"${(opened.has(k) || (on && !touched)) ? ' open' : ''}><summary>${title}<small>${small}</small></summary><div class="in">${inner}</div></details>`;
let opened = new Set(), touched = false;

function formHtml() {
  const t = P.type, group = t === 'group', money = P.pay;
  const terms = `<div class="f"><span class="lb">지급 방법</span>${seg('pay', PAYS.map((x) => [x.key, x.name]))}<p class="segh">${esc(PAYS.find((x) => x.key === P.pay).hint)}</p></div>
    ${money === 'post' ? `<div class="two">${N('rate', '건당 지급액', '원')}${N('monthly', '한 달 승인 건수', '건', '(선택)')}</div>${T('payday', '지급하는 날', '예: 다음 달 말일')}` : ''}
    ${money === 'pre' ? `${N('support', '영업지원금', '원')}${T('paywhen', '지급 시기', '예: 계약 후 7일 안')}<div class="f"><span class="lb">정산 방식</span>${seg('base', BASES.slice(1).map((b) => [b, b]))}</div>${P.base === BASES[1] ? N('total', '약정 승인 건수', '건') : ''}${P.base === BASES[2] ? N('deduct', '1건마다 빼는 금액', '원') : ''}` : ''}
    ${money !== 'talk' ? `<div class="f"><span class="lb">부가세</span>${seg('vat', VATS.slice(1).map((v) => [v, v]))}</div>` : ''}
    <div class="two">${N('months', '계약 기간', '개월')}${N('minTicket', '평균 결제금액 기준', '원', '')}</div><div class="two">${N('under', '이 금액 이하는 제외', '원')}${T('except', '건수에서 빼는 결제', '예: 간편결제')}</div>`;
  return G('to', '받는 곳', '', `<div class="f"><label for="i-to">${group ? '그룹 이름' : '매장 이름'}</label><input type="text" id="i-to" data-k="to" value="${esc(P.to)}" autocomplete="off" placeholder="${group ? '예: ○○마트 그룹' : '두 글자부터 등록된 매장을 찾아요'}"><ul class="sug" id="sug"></ul></div>
      ${T('person', '받는 분', '예: 대표님')}
      ${t === 'open' || t === 'switch' ? `${T('addr', '매장 주소', '')}<div class="two">${t === 'open' ? N('size', '매장 크기', '평') + T('openOn', '오픈 예정', '예: 2027년 3월') : ''}${N('pos', '포스 대수', '대')}${N('tickets', '한 달 승인 건수', '건')}</div>` : ''}
      <div class="f"><span class="lb">제안하는 회사</span>${seg('company', COMPANIES.map((c) => [c, c]))}</div>`, true)
    + (group ? G('stores', '매장 목록', P.stores.length ? P.stores.length + '곳' : '', rowsOf('stores'), true) : '')
    + G('terms', '제안 조건', '', terms, true)
    + G('supports', '지원 내용', P.supports.length ? P.supports.length + '가지' : '선택', rowsOf('supports', SUPPORT_CHIPS))
    + G('equips', '장비 구성', P.equips.length ? P.equips.length + '가지' : '선택', rowsOf('equips', EQUIP_CHIPS))
    + G('steps', '진행 순서', P.steps.length ? P.steps.length + '단계' : '선택', rowsOf('steps', STEP_CHIPS[t]))
    + G('words', '제목과 글', '비우면 기본 문구', `${A('title', '제목', defTitle(P))}${A('lead', '첫머리 글', t === 'one' ? '비우면 넣지 않아요' : defLead(P))}${A('about', '회사 소개', '비우면 넣지 않아요')}${A('closing', '맺음 글', defClosing(P))}`)
    + G('staff', '날짜와 담당자', '', `<div class="two">${T('date', '제안 날짜', '', '', 'date')}${T('until', '유효기간', '', '', 'date')}</div><div class="two">${T('staff', '담당자', '')}${T('phone', '전화번호', '받는 분이 누르면 걸려요', '', 'tel')}</div>`, true)
    + `${L.admin ? '<button type="button" class="lnk" data-do="defaults">이 조건과 문구를 이 양식의 기본값으로 저장</button><br>' : ''}${id ? '<button type="button" class="lnk" data-do="hide">이 제안서를 목록에서 빼기</button>' : ''}`;
}
function edit(p, i, v) {
  P = { ...blank(p.type), ...clean(p) }; id = i; ver = v; saved = i ? now() : ''; opened = new Set(); touched = false; shape = 'paper'; spotted = '';
  app.innerHTML = `<header class="top"><button type="button" class="b" data-do="home">목록</button><h1>${esc(formatOf(P.type).name)}</h1><span class="sp"></span><button type="button" class="b" data-do="save">저장</button><button type="button" class="b main" data-do="send">보내기</button></header>
    <div class="tabs" role="tablist"><button type="button" role="tab" data-tab="form" aria-selected="true">내용 쓰기</button><button type="button" role="tab" data-tab="view" aria-selected="false">미리 보기</button></div>
    <main class="ed" data-tab="form"><form class="form" id="form" autocomplete="off"></form><section class="view" id="view" aria-label="미리 보기"></section></main>`;
  drawForm(); drawView(); window.scrollTo(0, 0);
}
function drawForm() { const el = $('form'), y = el.scrollTop; el.innerHTML = formHtml(); el.scrollTop = y; touched = true; opened = new Set([...el.querySelectorAll('details[open]')].map((d) => d.dataset.g)); says(); }
function says() {
  const s = { support: won(P.support), monthly: Number(P.rate) && Number(P.monthly) ? `한 달 약 ${won(P.rate * P.monthly)}` : '', months: Number(P.months) >= 12 && Number(P.months) % 12 === 0 ? P.months / 12 + '년' : '',
    total: Number(P.total) && Number(P.months) ? `한 달 평균 약 ${comma(Math.round(P.total / P.months))}건` : '' };
  for (const el of document.querySelectorAll('[data-say]')) el.textContent = s[el.dataset.say] || '';
}
const narrow = () => matchMedia('(max-width:860px)').matches;
function drawView() {
  const v = $('view'); if (!v) return;
  const p = clean(P), y = v.scrollTop, flow = narrow() || shape === 'phone';
  v.innerHTML = `<div class="vtop"><div class="seg">${[['paper', '종이(PDF)'], ['phone', '휴대폰 화면']].map(([k, t]) => `<button type="button" data-shape="${k}" aria-pressed="${shape === k}">${t}</button>`).join('')}</div></div>${flow ? `<div class="phone">${renderFlow(p)}</div>` : '<div class="paper"><div></div></div>'}`;
  if (!flow) { const box = v.querySelector('.paper'), host = box.firstElementChild; renderPages(host, p); fit(box, host); }
  v.scrollTop = y;
}
function fit(box, host) { const s = Math.min(1, (box.parentElement.clientWidth - 48) / 794); host.style.transform = `scale(${s})`; box.style.width = 794 * s + 'px'; box.style.height = host.offsetHeight * s + 'px'; }
let viewT; const later = () => { clearTimeout(viewT); viewT = setTimeout(drawView, 220); };

/* ── 등록된 매장 찾기 ── */
const tight = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
async function suggest(q) {
  const ul = $('sug'); if (!ul) return;
  if (tight(q).length < 2 || P.type === 'group') { ul.innerHTML = ''; return; }
  if (!storeList) { storeList = []; try { storeList = await api.stores(); } catch (_) { storeList = null; return; } }
  if (!P || !$('sug') || $('i-to').value !== q) { if ($('sug') && $('i-to').value) suggest($('i-to').value); return; }
  const w = tight(q), hit = storeList.filter((s) => tight(s.name).includes(w)).sort((a, b) => tight(a.name).indexOf(w) - tight(b.name).indexOf(w)).slice(0, 6);
  $('sug').innerHTML = hit.length === 1 && hit[0].name === q ? '' : hit.map((s) => `<li><button type="button" data-store="${storeList.indexOf(s)}">${esc(s.name)}<small>${esc(s.addr)}</small></button></li>`).join('');
}

/* ── 저장 ── */
async function save(quiet) {
  if (busy) return false; busy = true;
  try {
    const body = now(), r = await api.post({ op: 'save', id, version: ver, data: JSON.parse(body) });
    id = r.id; ver = r.version; saved = body; mem.set('me', { staff: P.staff, phone: P.phone });
    if (!quiet) toast('저장했어요'); return true;
  } catch (e) { toast(e.message); return false; } finally { busy = false; }
}

/* ── 보내기 ── */
let S = null;
async function send() {
  const p = clean(P), miss = missing(p);
  S = { p, miss, err: '', link: '', text: '', to: '', files: null, step: '', pct: 0 };
  drawSend(); dlg.showModal();
  if (miss.length) return;
  const s = S;
  if ((!id || dirty()) && !(await save(true))) { s.err = '저장하지 못해서 링크를 만들 수 없어요. 창을 닫고 다시 눌러 주세요'; return drawSend(); }
  api.post({ op: 'link', id, version: ver }).then((r) => {
    s.link = api.linkOf(r.token);
    s.text = `${p.to} 밴 제안서 보내 드립니다.\n${s.link}\n유효기간: ${koDate(p.until)}까지\n${p.company} ${p.staff} ${p.phone}`;
  }).catch((e) => { s.err = e.message; }).finally(() => { if (S === s) drawSend(); });
  makeFiles(p, (i, n) => { s.step = `파일 만드는 중 ${i}/${n}`; s.pct = Math.round((i - .5) / n * 100); if (S === s && !s.typing) drawFiles(); })
    .then((x) => { s.files = x; }).catch((e) => { s.ferr = e.message; }).finally(() => { if (S === s) drawFiles(); });
}
function drawSend() {
  const s = S;
  dlg.innerHTML = `<div class="dl"><button type="button" class="x" data-do="close" aria-label="닫기">×</button><h2 id="dlgT">${esc(s.p.to || '제안서')} 보내기</h2>` + (s.miss.length
    ? `<div class="err">먼저 넣어 주세요: ${esc(s.miss.join(', '))}</div><div class="acts"><button type="button" class="b main wide" data-do="close">돌아가서 채우기</button></div></div>`
    : `${s.err ? `<div class="err" role="alert">${esc(s.err)}</div>` : ''}
    <h3>링크로 보내기</h3><p>받는 분이 누르면 제안서 한 장만 열려요. ${esc(koDate(s.p.until))}까지 열려 있어요.</p>
    <div class="f"><label for="s-text">보낼 말</label><textarea id="s-text" rows="5" style="min-height:158px"${s.link ? '' : ' disabled'}>${esc(s.link ? s.text : '링크를 만드는 중이에요')}</textarea></div>
    ${isPhone ? `<div class="f"><label for="s-to">문자 받을 번호 <span class="h">(비워도 돼요)</span></label><input type="tel" id="s-to" value="${esc(s.to)}"></div>` : ''}
    <div class="acts">${(canShareText() || api.DEMO) ? `<button type="button" class="b main" data-do="sharelink"${s.link ? '' : ' disabled'}>카톡으로 보내기</button>` : ''}${isPhone ? `<a class="b main" id="s-sms" ${s.link && !api.DEMO ? `href="${esc(smsHref(s.to, s.text))}"` : 'role="button" tabindex="0"'}>문자로 보내기</a>` : ''}<button type="button" class="b${isPhone ? '' : ' main'}" data-do="copy"${s.link ? '' : ' disabled'}>보낼 말 복사</button><button type="button" class="b" data-do="peek"${s.link ? '' : ' disabled'}>받는 분 화면 보기</button></div>
    <h3>파일로 보내기</h3><div id="s-files"></div>
    ${s.link ? '<button type="button" class="lnk" data-do="unlink" style="margin-top:12px">보낸 링크 닫기</button>' : ''}</div>`);
  drawFiles();
}
function drawFiles() {
  const el = $('s-files'); if (!el || !S) return; const s = S;
  if (s.ferr) { el.innerHTML = `<div class="err">${esc(s.ferr)}</div>`; return; }
  if (!s.files) { el.innerHTML = `<p>${esc(s.step || '파일 만드는 중')}</p><div class="prog"><i style="width:${s.pct}%"></i></div>`; return; }
  const can = canShareFiles(s.files.pdf) || api.DEMO;
  el.innerHTML = `<p>${can ? '누르면 카톡이나 문자를 고르는 창이 떠요. 문자는 용량이 작은 링크가 잘 가요.' : isPhone ? '이 브라우저는 바로 보내기가 안 돼요. 저장한 뒤 카톡에서 붙여 주세요.' : 'PC에서는 저장한 파일을 카톡 대화창에 끌어 놓으면 돼요.'}</p>
    <div class="acts">${can ? '<button type="button" class="b main" data-do="sharepdf">PDF 보내기</button><button type="button" class="b main" data-do="sharepic">사진으로 보내기</button>' : ''}<button type="button" class="b" data-do="savepdf">PDF 저장</button><button type="button" class="b" data-do="savepic">사진 저장</button></div>`;
}
function ask(title, text, yes, go) {
  dlg.innerHTML = `<div class="dl"><h2 id="dlgT">${esc(title)}</h2><p>${esc(text)}</p><div class="acts"><button type="button" class="b" data-do="close">그만두기</button><button type="button" class="b main" id="yes">${esc(yes)}</button></div></div>`;
  if (!dlg.open) dlg.showModal(); $('yes').onclick = () => { dlg.close(); go(); };
}
const DO = {
  home: () => (dirty() && (id || P.to) ? ask('저장하지 않은 내용이 있어요', '저장하지 않고 나가면 지금 고친 내용이 사라져요.', '저장하고 나가기', async () => { if (await save(true)) home(); }) : home()),
  save: () => save(), send, close: () => dlg.close(),
  copy: async () => { try { await navigator.clipboard.writeText(S.text); toast('복사했어요. 카톡 대화창에 붙여 넣어 주세요'); } catch (_) { $('s-text').select(); toast('글을 골라 두었어요. 길게 눌러 복사해 주세요'); } },
  peek: () => api.DEMO ? api.peek(S.link) : window.open(S.link, '_blank', 'noopener'),
  sharelink: () => share({ text: S.text }).catch((e) => toast(e.message)),
  sharepdf: () => share({ files: S.files.pdf }).catch((e) => toast(e.message)),
  sharepic: () => share({ files: S.files.photos }).catch((e) => toast(e.message)),
  savepdf: () => saveFiles(S.files.pdf), savepic: () => saveFiles(S.files.photos),
  unlink: () => ask('이 제안서의 링크를 모두 닫을까요?', '이미 보낸 링크도 더는 열리지 않아요. 나중에 새 링크를 만들 수 있어요.', '링크 닫기', async () => { try { await api.post({ op: 'unlink', id }); toast('링크를 닫았어요'); } catch (e) { toast(e.message); } }),
  hide: () => ask('목록에서 뺄까요?', '이 제안서와 보낸 링크가 더는 보이지 않아요.', '목록에서 빼기', async () => { try { await api.post({ op: 'hide', id }); home(); } catch (e) { toast(e.message); } }),
  defaults: () => ask('기본값으로 저장할까요?', `앞으로 "${formatOf(P.type).name}"을 새로 만들 때 지금 조건, 지원 내용, 장비, 글이 미리 들어가요. 받는 곳과 날짜, 담당자는 빼고 저장해요.`, '기본값으로 저장', async () => { try { await api.post({ op: 'defaults', type: P.type, data: clean(P) }); L.defaults[P.type] = asDefaults(P); toast('기본값으로 저장했어요'); } catch (e) { toast(e.message); } }),
};

const DEMO_SEND = ['sharelink', 'sharepdf', 'sharepic', 'savepdf', 'savepic'], demoSay = () => toast('예시 화면이라 실제로 보내거나 저장하지는 않아요');
/* 고치는 칸에 맞춰 옆 화면도 그 자리로 */
const SPOT = { stores: '매장 현황', terms: '제안 조건', supports: '지원 내용', equips: '장비 구성', steps: '진행 순서' };
function spot(g) {
  const v = $('view'); if (!v || narrow() || shape !== 'paper') return;
  const h = SPOT[g] && [...v.querySelectorAll('.nd-h')].find((x) => x.textContent.includes(SPOT[g]));
  v.scrollTop = h ? v.scrollTop + h.getBoundingClientRect().top - v.getBoundingClientRect().top - 80 : g === 'to' || g === 'words' ? 0 : v.scrollTop;
}
let spotted = '';
document.addEventListener('focusin', (e) => { const g = e.target.closest && e.target.closest('details.g'); if (g && g.dataset.g !== spotted) { spotted = g.dataset.g; spot(spotted); } });

/* ── 누르기와 적기 ── */
document.addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('click', (e) => {
  if (api.DEMO && e.target.id === 's-sms') return demoSay();
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (api.DEMO && DEMO_SEND.includes(d.do)) return demoSay();
  if (d.do) return DO[d.do]();
  if (d.new) return start(d.new);
  if (d.open) return openOne(d.open); if (d.copy) return openOne(d.copy, true);
  if (d.tab) { document.querySelector('.ed').dataset.tab = d.tab; for (const x of document.querySelectorAll('.tabs button')) x.setAttribute('aria-selected', x === b); if (d.tab === 'view') drawView(); window.scrollTo(0, 0); return; }
  if (d.shape) { shape = d.shape; drawView(); $('view').scrollTop = 0; return; }
  if (d.set) { P[d.set] = P[d.set] === d.v && ['base', 'vat'].includes(d.set) ? '' : d.v; drawForm(); return drawView(); }
  if (d.add) { if (P[d.add].length >= MAX[d.add]) return toast(`${MAX[d.add]}줄까지 넣을 수 있어요`); P[d.add].push({ ...NEW[d.add], [d.add === 'steps' ? 'what' : 'name']: d.v }); drawForm(); drawView(); const r = document.querySelector(`[data-rows="${d.add}"] .row:last-child`); if (r && !d.v) r.querySelector('input').focus(); return; }
  if (d.rm) { const [a, i] = d.rm.split('.'); P[a].splice(+i, 1); drawForm(); return drawView(); }
  if (d.store) { const s = storeList[d.store]; P.to = s.name; if (!P.addr) P.addr = s.addr; drawForm(); return drawView(); }
});
document.addEventListener('toggle', (e) => { const g = e.target.dataset && e.target.dataset.g; if (g) e.target.open ? opened.add(g) : opened.delete(g); }, true);
document.addEventListener('input', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 's-text' || t.id === 's-to') { S[t.id === 's-to' ? 'to' : 'text'] = t.value; const a = $('s-sms'); if (a && a.hasAttribute('href')) a.href = smsHref(S.to, S.text); return; }
  if (!P) return;
  if (d.k) {
    if ('n' in d) { const at = t.value.length - t.selectionEnd; P[d.k] = digits(t.value); t.value = comma(P[d.k]); const x = Math.max(0, t.value.length - at); t.setSelectionRange(x, x); } else P[d.k] = t.value;
    if (d.k === 'to') suggest(t.value); says();
  } else if (d.r) { const [a, i, k] = d.r.split('.'); P[a][i][k] = t.value; } else return;
  later();
});
addEventListener('beforeunload', (e) => { if (!api.DEMO && dirty() && (id || P.to)) e.preventDefault(); });
let sizeT; addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(() => { if (P && document.activeElement?.tagName !== 'INPUT') drawView(); }, 250); });
document.fonts.ready.then(() => { if (P) drawView(); });
home();
