// 📦 상품 목록 화면 — 규칙은 functions/_shared/products.js, 공용 함수는 products-core.js
import { label, loadProducts, photoHtml, readProductFile, searchProducts } from './products-core.js';

const $ = (id) => document.getElementById(id), LIMIT = 300;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let D = { items: [], categories: [], canImport: false }, cat = '';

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
const base = (category) => searchProducts(D.items, $('q').value, { category, equipmentOnly: true, categories: D.categories, includeHidden: $('hidden').checked })
  .filter((x) => !$('nophoto').checked || !x.photo);
function draw() {
  const n = {}; for (const c of D.categories) n[c.name] = base(c.name).length;
  const btn = (v, t, k) => `<button type="button" data-c="${esc(v)}" aria-pressed="${v === cat}">${esc(t)}<small>${k}</small></button>`;
  $('cats').innerHTML = btn('', '장비 전체', base('').length) + D.categories.filter((c) => n[c.name] || c.name === cat).map((c) => btn(c.name, c.name, n[c.name])).join('');
  const list = base(cat), withPic = list.filter((x) => x.photo).length;
  $('count').textContent = D.items.length ? `${list.length}개, 사진 있는 것 ${withPic}개` + (list.length > LIMIT ? ` (앞의 ${LIMIT}개만 보여요. 찾기로 좁혀 주세요)` : '') : '';
  $('view').innerHTML = list.length
    ? `<ul class="grid">${list.slice(0, LIMIT).map((x) => `<li><button type="button" class="card${x.hidden ? ' off' : ''}" data-id="${esc(x.id)}"><span class="pic">${photoHtml(x)}</span><b>${esc(label(x))}</b><span class="sub">${esc([x.cond, x.category, x.maker, x.hidden ? '숨김' : ''].filter(Boolean).join(' · '))}</span></button></li>`).join('')}</ul>`
    : `<div class="empty">${D.items.length ? '맞는 상품이 없어요' : '아직 들여온 상품이 없어요'}</div>`;
  const todo = D.items.filter((x) => x.photoTodo).length;
  $('importBtn').hidden = !D.canImport;
  $('fetchAll').hidden = !D.canImport || !todo; $('fetchAll').textContent = `웹 사진 받아 오기 (${todo})`;
}
async function reload() { D = await loadProducts(); draw(); }

/* ── 사진: 화면에서 줄이고 흰 바탕 JPEG 로 바꿔 올린다 ── */
async function toJpeg(blob, max = 900) {
  let b; try { b = await createImageBitmap(blob); } catch (_) { throw new Error('이 사진은 열 수 없어요. JPG나 PNG로 골라 주세요'); }
  const k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('사진을 바꾸지 못했어요'))), 'image/jpeg', 0.86));
}
async function savePhoto(id, blob, from) {
  const body = await toJpeg(blob);
  const r = await api(`/api/product-image?id=${encodeURIComponent(id)}&from=${from}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body });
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
const dlg = $('dlg');
function open(it) {
  const o = (list, v) => list.map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x || '표시 없음')}</option>`).join('');
  const page = it.photo && /^https?:\/\//.test(it.photo.page) ? it.photo.page : '';
  dlg.innerHTML = `<form method="dialog"><h2>${esc(label(it))}</h2><span class="src">품목코드 ${esc(it.code || '없음')}</span>
    <div class="pic">${photoHtml(it)}</div>
    <p class="src">${it.photo ? `${esc(it.photo.kind)} 사진${page ? `, 출처 <a href="${esc(page)}" target="_blank" rel="noopener noreferrer">${esc(new URL(page).hostname)}</a>` : ''}` : ''}</p>
    <button type="button" class="btn" data-a="photo">${it.photo ? '사진 바꾸기' : '사진 올리기'}</button>
    <div class="f"><label for="fc">분류</label><select id="fc">${o(D.categories.map((c) => c.name), it.category)}</select>
      <label for="fs">상태</label><select id="fs">${o(['', '신품', '중고', '불량·수리'], it.cond)}</select>
      <label for="fk">제조사</label><input id="fk" maxlength="60" value="${esc(it.maker)}">
      <label for="fm">모델</label><input id="fm" maxlength="60" value="${esc(it.model)}">
      <label for="fn">메모</label><textarea id="fn" rows="2" maxlength="300">${esc(it.memo)}</textarea></div>
    <label class="chk"><input type="checkbox" id="fh"${it.hidden ? ' checked' : ''}> 목록과 메신저에서 숨기기</label>
    <p class="msg" role="alert"></p>
    <div class="end"><button class="btn" value="">닫기</button><button type="button" class="btn main" data-a="save">저장</button></div></form>`;
  const msg = dlg.querySelector('.msg');
  dlg.querySelector('[data-a=photo]').onclick = () => { $('photoFile').value = ''; $('photoFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; msg.textContent = '사진을 올리는 중이에요';
    try { const n = await savePhoto(it.id, f, 'own'); draw(); open(n); toast('사진을 바꿨어요'); } catch (x) { msg.textContent = x.message; }
  }; $('photoFile').click(); };
  const save = dlg.querySelector('[data-a=save]');
  save.onclick = async () => {
    // 이 화면에서 바꾼 칸만 보낸다 → 그사이 다른 사람이 고친 칸을 덮지 않는다
    const now = { category: $('fc').value, cond: $('fs').value, maker: $('fk').value.trim(), model: $('fm').value.trim(), memo: $('fn').value.trim(), hidden: $('fh').checked };
    const patch = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== it[k]));
    if (!Object.keys(patch).length) return dlg.close();
    save.disabled = true;
    try { replace((await post({ op: 'save', id: it.id, patch })).item); dlg.close(); draw(); toast('저장했어요'); } catch (x) { msg.textContent = x.message; save.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
}

/* ── 들여오기: 먼저 무엇이 바뀌는지 보여 주고, 누르면 저장 ── */
$('importBtn').addEventListener('click', () => { $('file').value = ''; $('file').click(); });
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const rows = readProductFile(await f.arrayBuffer()), p = await post({ op: 'import', rows, dryRun: true });
    dlg.innerHTML = `<form method="dialog"><h2>품목 ${rows.length}개를 읽었어요</h2><ul class="plan"><li>새로 추가 <b>${p.added}개</b></li><li>내용이 바뀜 <b>${p.changed}개</b></li><li>그대로 <b>${p.same}개</b></li>
      ${p.skipped ? `<li>코드가 겹쳐 건너뜀 ${p.skipped}개</li>` : ''}${p.missing ? `<li>파일에 없는 상품 ${p.missing}개는 지우지 않고 그대로 둬요</li>` : ''}</ul>
      <p>단가는 읽지 않아요. 직원이 고친 분류와 사진은 그대로 남아요.</p><p class="msg" role="alert"></p>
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
for (const id of ['q', 'nophoto', 'hidden']) $(id).addEventListener('input', draw);
reload().catch((e) => { $('view').innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
