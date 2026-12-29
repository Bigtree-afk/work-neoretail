// 📦 상품 목록 화면 — 규칙은 functions/_shared/products.js, 공용 함수는 products-core.js
import { label, loadProducts, photoHtml, readProductFile, searchProducts } from './products-core.js';

const $ = (id) => document.getElementById(id), LIMIT = 300;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let D = { items: [], categories: [], canImport: false, makers: [] }, cat = '', table = false;
const when = (f) => (f.at ? `${f.at.slice(0, 4)}년 ${Number(f.at.slice(5))}월` : '날짜 모름');
const won = (n) => (n == null ? '' : n.toLocaleString('ko-KR'));

let toastT; const toast = (m) => { $('toast').textContent = m; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').textContent = ''; }, 5000); };
async function api(url, opt) {
  let r; try { r = await fetch(url, { credentials: 'same-origin', ...opt }); } catch (_) { throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || '처리하지 못했어요. 다시 눌러 주세요');
  return j;
}
const post = (body) => api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const replace = (it) => { const i = D.items.findIndex((x) => x.id === it.id); if (i >= 0) D.items[i] = it; };

/* ── 목록 ── */
// 보기: 안 쓰는 장비를 뺀 목록(기본), 아직 안 정한 것, 안 쓰는 것
const SHOW = { live: (x) => !x.hidden, todo: (x) => !x.use, off: (x) => x.hidden, all: () => true };
const base = (category) => searchProducts(D.items, $('q').value, { category, equipmentOnly: true, categories: D.categories, includeHidden: true })
  .filter(SHOW[$('show').value]).filter((x) => !$('nophoto').checked || !x.photo);
const card = (x) => `<li><button type="button" class="card${x.hidden ? ' off' : ''}" data-id="${esc(x.id)}"><span class="pic">${photoHtml(x)}</span><b>${esc(label(x))}</b><span class="sub">${esc([x.cond, x.category, x.maker, x.use === '안 씀' ? '안 쓰는 장비' : ''].filter(Boolean).join(' · '))}</span>${x.sale != null ? `<span class="price">${won(x.sale)}원</span>${x.saleFrom ? `<span class="sub${x.saleFrom.old ? ' oldp' : ''}">${x.saleFrom.old ? '오래된 가격, ' : ''}${esc(when(x.saleFrom))} 견적</span>` : ''}` : ''}</button></li>`;
const line = (x) => { const n = esc(label(x)); return `<tr data-row="${esc(x.id)}"><td><button type="button" class="link" data-id="${esc(x.id)}">${n}</button><small>${esc([x.category, x.model, x.cond].filter(Boolean).join(' · '))}</small></td>
  <td><div class="seg" role="group" aria-label="${n} 사용 여부">${['사용', '안 씀'].map((u) => `<button type="button" data-use="${u}" aria-pressed="${x.use === u}">${u}</button>`).join('')}</div></td>
  ${['cost', 'sale'].map((k) => `<td><input inputmode="numeric" data-won="${k}" aria-label="${n} ${k === 'cost' ? '원가' : '판매가'}" value="${won(x[k])}">${k === 'sale' && x.saleFrom ? `<small class="${x.saleFrom.old ? 'oldp' : ''}">${x.saleFrom.old ? '오래된 가격, ' : ''}${esc(when(x.saleFrom))} 견적</small>` : ''}</td>`).join('')}</tr>`; };
function draw() {
  const n = {}; for (const c of D.categories) n[c.name] = base(c.name).length;
  const btn = (v, t, k) => `<button type="button" data-c="${esc(v)}" aria-pressed="${v === cat}">${esc(t)}<small>${k}</small></button>`;
  $('cats').innerHTML = btn('', '장비 전체', base('').length) + D.categories.filter((c) => n[c.name] || c.name === cat).map((c) => btn(c.name, c.name, n[c.name])).join('');
  const list = base(cat), withPic = list.filter((x) => x.photo).length, todo = list.filter((x) => !x.use).length;
  $('count').textContent = D.items.length ? `${list.length}개, 사진 있는 것 ${withPic}개, 사용 여부를 안 정한 것 ${todo}개` + (list.length > LIMIT ? ` (앞의 ${LIMIT}개만 보여요. 분류나 찾기로 좁혀 주세요)` : '') : '';
  // 사진으로 볼 때는 사진이 있는 것부터 (찾는 말이 있으면 맞는 순서 그대로)
  if (!table && !$('q').value.trim()) list.sort((a, b) => !!b.photo - !!a.photo);
  const l = list.slice(0, LIMIT);
  $('view').innerHTML = !list.length ? `<div class="empty">${D.items.length ? '맞는 상품이 없어요' : '아직 들여온 상품이 없어요'}</div>`
    : table ? `<div class="tw"><table><thead><tr><th>상품</th><th>사용 여부</th><th>원가(원)</th><th>판매가(원)</th></tr></thead><tbody>${l.map(line).join('')}</tbody></table></div>`
      : `<ul class="grid">${l.map(card).join('')}</ul>`;
  const left = D.items.filter((x) => x.photoTodo).length;
  $('tidy').textContent = table ? '사진으로 보기' : '사용 여부와 가격 정리'; $('addBtn').hidden = !D.categories.length;
  $('importBtn').hidden = !D.canImport; $('makersBtn').hidden = !D.makers.length;
  $('fetchAll').hidden = !D.canImport || !left; $('fetchAll').textContent = `웹 사진 받아 오기 (${left})`;
}
$('tidy').addEventListener('click', () => { table = !table; draw(); });
// 정리 표: 누르거나 칸을 벗어나면 바로 저장. 줄은 그 자리에 두어 다음 줄로 이어 갈 수 있게 한다.
async function saveCell(el, patch, back) {
  const tr = el.closest('tr'), id = tr.dataset.row; el.disabled = true;
  try {
    const it = (await post({ op: 'save', id, patch })).item; replace(it);
    tr.querySelectorAll('[data-use]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.use === it.use)));
    if (el.dataset.won) el.value = won(it[el.dataset.won]);
    if (el.dataset.won === 'sale' && !it.saleFrom && el.nextElementSibling) el.nextElementSibling.remove();
    $('toast').textContent = '';
  } catch (x) { back(); toast(x.message); } finally { el.disabled = false; }
}
$('view').addEventListener('click', (e) => {
  const b = e.target.closest('[data-use]'); if (!b) return;
  saveCell(b, { use: b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.use }, () => {}).then(() => b.focus());
});
$('view').addEventListener('change', (e) => {
  const i = e.target.closest('[data-won]'); if (!i) return;
  const k = i.dataset.won; saveCell(i, { [k]: i.value }, () => { i.value = won(D.items.find((x) => x.id === i.closest('tr').dataset.row)[k]); });
});
async function reload() { D = await loadProducts({ prices: true }); draw(); }

/* ── 사진: 화면에서 줄이고 흰 바탕 JPEG 로 바꿔 올린다 ── */
async function toJpeg(blob, max = 900) {
  let b; try { b = await createImageBitmap(blob); } catch (_) { throw new Error('이 사진은 열 수 없어요. JPG나 PNG로 골라 주세요'); }
  const k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('사진을 바꾸지 못했어요'))), 'image/jpeg', 0.86));
}
async function savePhoto(id, blob, from, extra = {}) {
  const body = await toJpeg(blob);
  const r = await api('/api/product-image?' + new URLSearchParams({ id, from, ...extra }), { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body });
  replace(r.item); return r.item;
}
async function fetchWebPhoto(id) {
  const r = await fetch('/api/product-image?source=' + encodeURIComponent(id), { credentials: 'same-origin' });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).message) || '사진을 받지 못했어요');
  return savePhoto(id, await r.blob(), 'web');
}
$('fetchAll').addEventListener('click', async () => {
  const ids = D.items.filter((x) => x.photoTodo).map((x) => x.id), b = $('fetchAll'); let ok = 0; const bad = [];
  b.disabled = true;
  for (const id of ids) {
    b.textContent = `받는 중 ${ok + bad.length + 1}/${ids.length}`;
    try { await fetchWebPhoto(id); ok++; } catch (_) { bad.push(label(D.items.find((x) => x.id === id))); }
  }
  b.disabled = false; draw();
  toast(bad.length ? `${ok}개를 받았고 ${bad.length}개는 못 받았어요: ${bad.slice(0, 3).join(', ')}` : `사진 ${ok}개를 받았어요`);
});

/* ── 상품 하나 ── */
const dlg = $('dlg'), opt = (list, v, none) => list.map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x || none)}</option>`).join('');
const fields = (it, own) => `<div class="f">
      ${own ? `<label for="fname">상품명</label><input id="fname" maxlength="200" value="${esc(it.name)}" placeholder="예: 서버PC 미들타워"><label for="fspec">규격</label><input id="fspec" maxlength="200" value="${esc(it.spec)}">` : ''}
      <label for="fc">분류</label><select id="fc">${own && !it.id ? '<option value="">이름을 보고 자동으로</option>' : ''}${opt(D.categories.map((c) => c.name), it.category)}</select>
      <label for="fu">사용 여부</label><select id="fu">${opt(['', '사용', '안 씀'], it.use, '아직 안 정함')}</select>
      <label for="fcost">원가</label><input id="fcost" inputmode="numeric" value="${won(it.cost)}"><label for="fsale">판매가</label><input id="fsale" inputmode="numeric" value="${won(it.sale)}">
      <label for="fs">상태</label><select id="fs">${opt(['', '신품', '중고', '불량·수리'], it.cond, '표시 없음')}</select>
      <label for="fk">제조사</label><input id="fk" maxlength="60" value="${esc(it.maker)}"><label for="fm">모델</label><input id="fm" maxlength="60" value="${esc(it.model)}">
      <label for="fn">메모</label><textarea id="fn" rows="2" maxlength="300">${esc(it.memo)}</textarea></div>`;
const readFields = () => ({ ...($('fname') ? { name: $('fname').value.trim(), spec: $('fspec').value.trim() } : {}), category: $('fc').value, use: $('fu').value,
  cost: $('fcost').value.trim(), sale: $('fsale').value.trim(), cond: $('fs').value, maker: $('fk').value.trim(), model: $('fm').value.trim(), memo: $('fn').value.trim() });

function open(it) {
  const ph = it.photo, page = ph && /^https?:\/\//.test(ph.page) ? ph.page : '';
  dlg.innerHTML = `<form method="dialog"><h2>${esc(label(it))}</h2><span class="src">${it.code ? '품목코드 ' + esc(it.code) : '이카운트에 없는 상품'}</span>
    ${it.saleFrom ? `<p class="note">판매가 ${won(it.sale)}원은 예전 견적서에서 가져왔어요. ${esc([it.saleFrom.note, '마지막 견적 ' + when(it.saleFrom), '부가세 별도'].filter(Boolean).join(', '))}.${it.saleFrom.old ? ' 오래된 가격이니 확인하고 고쳐 주세요.' : ''}</p>` : ''}    ${it.note ? `<p class="note">확인할 내용: ${esc(it.note)}</p>` : ''}<div class="pic">${photoHtml(it)}</div>
    <p class="src">${ph ? `${ph.owner ? esc(ph.owner) + ' 공식 사진' : esc(ph.kind)}${page ? `, 출처 <a href="${esc(page)}" target="_blank" rel="noopener noreferrer">${esc(new URL(page).hostname)}</a>` : ''}${ph.note ? '. ' + esc(ph.note) : ''}` : ''}</p>
    <button type="button" class="btn" data-a="photo">${ph ? '사진 바꾸기' : '사진 올리기'}</button>
    ${fields(it, !it.code)}<p class="msg" role="alert"></p>
    <div class="end"><button class="btn" value="">닫기</button><button type="button" class="btn main" data-a="save">저장</button></div></form>`;
  const msg = dlg.querySelector('.msg'), save = dlg.querySelector('[data-a=save]');
  dlg.querySelector('[data-a=photo]').onclick = () => photoStep(it);
  save.onclick = async () => {
    // 이 화면에서 바꾼 칸만 보낸다 → 그사이 다른 사람이 고친 칸을 덮지 않는다
    const was = { ...it, cost: won(it.cost), sale: won(it.sale) }, patch = Object.fromEntries(Object.entries(readFields()).filter(([k, v]) => v !== was[k]));
    if (!Object.keys(patch).length) return dlg.close();
    save.disabled = true;
    try { replace((await post({ op: 'save', id: it.id, patch })).item); dlg.close(); draw(); toast('저장했어요'); } catch (x) { msg.textContent = x.message; save.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
}

/* ── 사진 올리기: 우리가 찍은 것인지 제조사 사이트에서 받은 것인지 먼저 고른다 (손님에게 나가는 견적서에 쓰기 때문) ── */
function photoStep(it) {
  dlg.innerHTML = `<form method="dialog"><h2>${esc(label(it))}</h2><fieldset><legend>어떤 사진인가요?</legend>
      <label class="chk"><input type="radio" name="from" value="own" checked> 우리가 찍은 사진</label>
      <label class="chk"><input type="radio" name="from" value="found"> 제조사 공식 사이트에서 받은 사진</label></fieldset>
    <div class="f" id="srcRow" hidden><label for="fo">제조사</label><input id="fo" maxlength="60" value="${esc(it.maker)}"><label for="fp">사진 주소</label><input id="fp" type="url" placeholder="사진이 있던 페이지 주소"></div><p class="src">판매처나 쇼핑몰 사진은 쓰지 않아요.</p>
    <p class="msg" role="alert"></p><div class="end"><button type="button" class="btn" data-a="back">뒤로</button><button type="button" class="btn main" data-a="pick">사진 고르기</button></div></form>`;
  const from = () => dlg.querySelector('[name=from]:checked').value, msg = dlg.querySelector('.msg');
  dlg.querySelector('fieldset').onchange = () => { $('srcRow').hidden = from() !== 'found'; };
  dlg.querySelector('[data-a=back]').onclick = () => open(it);
  dlg.querySelector('[data-a=pick]').onclick = () => {
    const extra = from() === 'found' ? { owner: $('fo').value.trim(), page: $('fp').value.trim() } : {};
    if (from() === 'found' && !(extra.owner && /^https?:\/\//.test(extra.page))) { msg.textContent = '제조사 이름과 사진이 있던 주소를 적어 주세요'; return; }
    $('photoFile').value = ''; $('photoFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; msg.textContent = '사진을 올리는 중이에요';
    try { const n = await savePhoto(it.id, f, from(), extra); await reload(); open(n); toast('사진을 올렸어요'); } catch (x) { msg.textContent = x.message; }
  }; $('photoFile').click(); };
  if (!dlg.open) dlg.showModal();
}

/* ── 사진 제조사: 허락 상태를 제조사마다 한 번에. '쓰지 않음' 이면 그 제조사 사진이 목록, 메신저, 견적서에서 바로 빠진다 ── */
const STATES = { on: '사용함, 허락은 대표가 처리 중', ok: '사용함, 허락 받음', off: '쓰지 않음' };
function makersStep() {
  dlg.innerHTML = `<form method="dialog"><h2>사진 제조사 ${D.makers.length}곳</h2><p class="src">쓰지 않음으로 바꾸면 그 제조사 사진이 목록과 메신저, 새 견적서에서 바로 빠져요. 다시 켜면 돌아와요.</p>
    <ul class="mk">${D.makers.map((m, i) => `<li><b id="mk${i}">${esc(m.name)}</b><span class="sub">상품 ${m.items}개: ${esc(m.models.join(', '))}${/^https?:/.test(m.page) ? `. <a href="${esc(m.page)}" target="_blank" rel="noopener noreferrer">${esc(new URL(m.page).hostname)}</a>` : ''}</span>${m.terms ? `<span class="sub">이용 조건: ${esc(m.terms)}</span>` : ''}
      <select data-m="${i}" aria-labelledby="mk${i}"${D.canImport ? '' : ' disabled'}>${Object.entries(STATES).map(([v, t]) => `<option value="${v}"${v === m.state ? ' selected' : ''}>${t}</option>`).join('')}</select></li>`).join('')}</ul>
    <p class="msg" role="alert"></p><div class="end"><button class="btn" value="">닫기</button></div></form>`;
  dlg.querySelectorAll('[data-m]').forEach((s) => { s.onchange = async () => {
    const m = D.makers[s.dataset.m]; s.disabled = true;
    try { await post({ op: 'maker', name: m.name, state: s.value }); m.state = s.value; await reload(); dlg.querySelector('.msg').textContent = ''; toast(`${m.name}: ${STATES[m.state]}`); }
    catch (x) { s.value = m.state; dlg.querySelector('.msg').textContent = x.message; } finally { s.disabled = false; }
  }; });
  if (!dlg.open) dlg.showModal();
}
$('makersBtn').addEventListener('click', makersStep);

/* ── 이카운트에 없는 상품 추가 (조립 서버 등) ── */
$('addBtn').addEventListener('click', () => {
  dlg.innerHTML = `<form method="dialog"><h2>상품 추가</h2><p class="src">서버처럼 이카운트 품목에 없는 상품을 넣어요. 저장하면 바로 사진을 올릴 수 있어요.</p>
    ${fields({ name: '', spec: '', category: cat, use: '사용', cond: '', maker: '', model: '', memo: '' }, true)}<p class="msg" role="alert"></p>
    <div class="end"><button class="btn" value="">취소</button><button type="button" class="btn main" data-a="add">저장하고 사진 올리기</button></div></form>`;
  const b = dlg.querySelector('[data-a=add]');
  b.onclick = async () => {
    b.disabled = true;
    try { const { item } = await post({ op: 'add', item: readFields() }); D.items.push(item); draw(); photoStep(item); } catch (x) { dlg.querySelector('.msg').textContent = x.message; b.disabled = false; }
  };
  dlg.showModal(); $('fname').focus();
});

// 엑셀 읽기 도구는 work 첫 화면이 쓰는 것과 같은 파일. 엑셀을 고를 때만 받는다
const getXlsx = () => window.XLSX || new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  s.onload = () => ok(window.XLSX); s.onerror = () => no(new Error('엑셀 읽기 도구를 받지 못했어요. CSV로 저장해 올려 주세요')); document.head.append(s);
});
/* ── 들여오기: 먼저 무엇이 바뀌는지 보여 주고, 누르면 저장 ── */
$('importBtn').addEventListener('click', () => { $('file').value = ''; $('file').click(); });
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const rows = await readProductFile(await f.arrayBuffer(), getXlsx), p = await post({ op: 'import', rows, dryRun: true });
    dlg.innerHTML = `<form method="dialog"><h2>품목 ${rows.length}개를 읽었어요</h2><ul class="plan"><li>새로 추가 <b>${p.added}개</b></li><li>내용이 바뀜 <b>${p.changed}개</b></li><li>그대로 <b>${p.same}개</b></li>
      ${p.skipped ? `<li>코드가 겹쳐 건너뜀 ${p.skipped}개</li>` : ''}${p.missing ? `<li>파일에 없는 상품 ${p.missing}개는 지우지 않고 그대로 둬요</li>` : ''}${p.unread ? `<li>사용 여부나 금액을 읽지 못한 칸 ${p.unread}개는 비워 둬요</li>` : ''}</ul>
      <p>표에 적힌 사용 여부와 원가, 판매가를 넣고 빈칸은 건드리지 않아요. 직원이 고친 분류와 사진은 그대로 남아요.</p><p class="msg" role="alert"></p>
      <div class="end"><button class="btn" value="">취소</button><button type="button" class="btn main"${p.added + p.changed ? '' : ' disabled'}>목록에 저장</button></div></form>`;
    dlg.querySelector('.main').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        const r = await post({ op: 'import', rows }); dlg.close(); await reload();
        toast(r.conflicts ? `저장했어요. 그사이 고쳐진 ${r.conflicts}개는 건너뛰었으니 한 번 더 들여와 주세요` : `상품 ${r.added + r.changed}개를 저장했어요`);
      } catch (x) { dlg.querySelector('.msg').textContent = x.message; ev.target.disabled = false; }
    };
    dlg.showModal();
  } catch (x) { toast(x.message); }
});

$('cats').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { cat = b.dataset.c; draw(); } });
$('view').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) open(D.items.find((x) => x.id === b.dataset.id)); });
for (const id of ['q', 'nophoto', 'show']) $(id).addEventListener('input', draw);
reload().catch((e) => { $('view').innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
