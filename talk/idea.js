/**
 * 💡 메신저 개선 요청 작성 창 (2026-12-24) — 글, 이미지 추가, 화면 캡처, 붙여넣기
 *   따로 저장하는 표는 없다. "메신저 개선 요청" 방에 [개선 요청] 이 붙은 글 하나로 올라간다 (op: say).
 */
import { looksSecret } from './job-rules.js';
import { addPhotos, isPhone, photoBox, photoBtn, photoKeys, post, rid } from './base.js';

export const IDEA_ROOM = 'ideas';
const MAX = 10, SIDE = 2400;   // 캡처는 글자가 읽혀야 해서 업무 사진(1600)보다 크게 남긴다
const fresh = () => ({ photos: [], rid: rid(), err: '', busy: false });
let I = fresh(), done = () => {};
const canCapture = !isPhone && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
// PC 크롬·엣지에서는 브라우저 밖으로도 옮길 수 있는 별도 창에 담는다 (Document Picture-in-Picture). 안 되는 브라우저에서는 화면 안의 창
const PIP = !isPhone && window.documentPictureInPicture;
let pip = null, opening = false;
const $ = (id) => (pip && pip.document.getElementById(id)) || document.getElementById(id);
const dlg = () => $('idea');

/** onSaved: 올린 뒤 할 일 (방으로 옮기고 새 글 받기) */
export function setupIdea(onSaved) {
  done = onSaved;
  $('ideaAdd').innerHTML = photoBtn('idea', '이미지 추가') + (canCapture ? '<button type="button" class="mini" id="ideaCap">화면 캡처</button>' : '');
  $('ideaTip').textContent = canCapture ? (PIP ? '이 창은 브라우저 밖으로도 옮길 수 있어요. ' : '제목을 끌면 창이 옮겨져요. ') + '이 창을 띄운 채 메신저에서 찍을 화면을 연 다음 화면 캡처를 누르고, 넣을 부분을 네모로 그리세요. 캡처해 둔 이미지는 Ctrl+V로 붙여 넣어도 돼요.'
    : '휴대폰에서는 화면을 먼저 캡처한 다음, 이미지 추가에서 골라 주세요.';
}
export async function openIdea(text) {
  if (opening) return;
  if (text && !$('ideaText').value.trim()) $('ideaText').value = text;
  if (pip) pip.focus(); else if (PIP && !dlg().open) await popOut();
  draw(); show(); $('ideaText').focus();
}
async function popOut() {
  opening = true;
  try {
    const w = await PIP.requestWindow({ width: 440, height: 580 }), d = dlg();
    w.document.documentElement.lang = 'ko'; w.document.title = '메신저 개선 요청'; w.document.body.className = 'pip';
    const css = w.document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('/talk/talk.css', location.href).href; w.document.head.append(css);
    d.removeAttribute('style'); w.document.body.append(d); listen(w.document); pip = w;
    // 창의 × 로 닫아도 적던 내용은 남는다
    w.addEventListener('pagehide', () => { pip = null; if (d.open) d.close(); document.body.append(d); }, { once: true });
  } catch (_) { /* 화면 안의 창으로 연다 */ }
  opening = false;
}
// PC 에서는 뒤의 메신저를 그대로 쓸 수 있게 띄우고, 제목을 끌어 옮긴다. 휴대폰은 화면이 좁아 뒤를 막는다
function show() { const d = dlg(); if (d.open) return; if (isPhone) d.showModal(); else { d.show(); if (pos && !pip) place(pos.x, pos.y); } }
let pos = null;
function place(x, y) {
  const d = dlg(), w = d.offsetWidth;   // 제목과 닫기 버튼은 늘 화면 안에 남는다
  pos = { x: Math.min(Math.max(x, 100 - w), innerWidth - 100), y: Math.min(Math.max(y, 0), Math.max(0, innerHeight - 48)) };
  Object.assign(d.style, { left: pos.x + 'px', top: pos.y + 'px', right: 'auto', bottom: 'auto', margin: '0' });
}
$('ideaH').addEventListener('pointerdown', (e) => {
  if (isPhone || pip || e.button) return;
  const h = e.currentTarget, r = dlg().getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  const move = (m) => place(m.clientX - dx, m.clientY - dy), end = () => { h.removeEventListener('pointermove', move); };
  e.preventDefault(); h.setPointerCapture(e.pointerId); h.addEventListener('pointermove', move); h.addEventListener('lostpointercapture', end, { once: true });
});
addEventListener('resize', () => { if (pos && !pip && dlg().open) place(pos.x, pos.y); });
export function closeIdea() { if (pip) pip.close(); else if (dlg().open) dlg().close(); }

function draw() {
  $('ideaPics').innerHTML = photoBox(I.photos, 'idea');
  $('ideaErr').hidden = !I.err; $('ideaErr').textContent = I.err;
  $('ideaPw').hidden = !looksSecret($('ideaText').value);
  const up = I.photos.some((p) => p.busy);
  $('ideaGo').disabled = I.busy || up; $('ideaGo').textContent = I.busy ? '올리는 중' : up ? '이미지 올리는 중' : '개선 요청 올리기';
  if ($('ideaCap')) $('ideaCap').disabled = I.busy || I.photos.length >= MAX;
}
function add(files) {
  I.err = I.photos.length + files.length > MAX ? `이미지는 ${MAX}장까지 넣을 수 있어요` : '';
  return addPhotos(files, I.photos, draw, undefined, SIDE);
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** 찍은 장면을 메신저 화면에 펼치고, 끌어서 그린 네모만 잘라 돌려준다. 그만두면 null */
function crop(shot) {
  return new Promise((ok) => {
    const d = document.createElement('dialog'), box = document.createElement('i'); d.id = 'crop'; d.setAttribute('aria-label', '캡처할 부분 고르기');
    d.innerHTML = '<div><b>넣을 부분을 끌어서 네모로 그려 주세요</b><button type="button" class="mini" data-all>전체 넣기</button><button type="button" class="mini" data-no>취소</button></div>';
    d.prepend(shot, box); box.hidden = true; document.body.append(d);
    let out = null, at = null;
    const end = (v) => { out = v; d.close(); };
    d.addEventListener('close', () => { d.remove(); ok(out); }, { once: true });
    d.querySelector('[data-all]').onclick = () => end(shot); d.querySelector('[data-no]').onclick = () => end(null);
    const area = (e) => {   // 화면에서 그린 네모 (그림 밖으로 나간 만큼은 잘라 낸다)
      const r = shot.getBoundingClientRect(), X = (v) => Math.min(Math.max(v, r.left), r.right), Y = (v) => Math.min(Math.max(v, r.top), r.bottom);
      const x = Math.min(X(at.x), X(e.clientX)), y = Math.min(Y(at.y), Y(e.clientY));
      return { x, y, w: Math.max(X(at.x), X(e.clientX)) - x, h: Math.max(Y(at.y), Y(e.clientY)) - y, r, k: shot.width / r.width };
    };
    const stop = () => { at = null; box.hidden = true; d.classList.remove('drag'); };
    d.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('div')) return; e.preventDefault(); at = { x: e.clientX, y: e.clientY }; d.setPointerCapture(e.pointerId); d.classList.add('drag'); });
    d.addEventListener('pointermove', (e) => { if (!at) return; const a = area(e); box.hidden = false; Object.assign(box.style, { left: a.x + 'px', top: a.y + 'px', width: a.w + 'px', height: a.h + 'px' }); });
    d.addEventListener('pointercancel', stop);
    d.addEventListener('pointerup', (e) => {
      if (!at) return; const a = area(e); stop();
      if (a.w < 8 || a.h < 8) return;   // 그냥 누른 것
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(a.w * a.k)); c.height = Math.max(1, Math.round(a.h * a.k));
      c.getContext('2d').drawImage(shot, (a.x - a.r.left) * a.k, (a.y - a.r.top) * a.k, c.width, c.height, 0, 0, c.width, c.height); end(c);
    });
    d.showModal(); try { window.focus(); } catch (_) { /* 초점만 못 옮긴다 */ }
  });
}
/** 고른 화면의 한 장면만 찍고 바로 공유를 끝낸 뒤, 그 안에서 넣을 부분을 고르게 한다. 그동안 화면 안의 창은 잠깐 닫는다 */
async function capture() {
  let stream; if (document.getElementById('crop')) return; I.err = '';
  try {
    // preferCurrentTab 은 쓰지 않는다: 별도 창에서 누르면 "이 탭"이 별도 창 자신이 되고, 다른 화면을 고를 수 없다
    const opt = { video: true, audio: false, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' };
    // 다른 탭을 골라도 메신저 화면에 그대로 있게
    if (window.CaptureController && CaptureController.prototype.setFocusBehavior) { opt.controller = new CaptureController(); }
    stream = await navigator.mediaDevices.getDisplayMedia(opt);
    try { opt.controller.setFocusBehavior('no-focus-change'); } catch (_) { /* 창·전체 화면을 골랐거나 지원하지 않음 */ }
    if (!pip) closeIdea();   // 별도 창은 메신저 탭을 찍을 때 나오지 않는다
    const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play();
    await wait(500);   // 고르는 창과 이 창이 화면에서 사라질 때까지
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    if (!c.width) throw new Error('empty');
    c.getContext('2d').drawImage(v, 0, 0); v.srcObject = null;
    stream.getTracks().forEach((t) => t.stop());
    const cut = await crop(c); if (!cut) return;
    const b = await new Promise((ok) => cut.toBlob(ok, 'image/png')); if (!b) throw new Error('empty');
    show(); if (pip) pip.focus(); await add([b]);
  } catch (e) {
    if (e.name !== 'NotAllowedError') I.err = '화면을 캡처하지 못했어요. 캡처한 이미지를 Ctrl+V로 붙여 넣어 주세요.';   // 취소는 오류가 아니다
  } finally { if (stream) stream.getTracks().forEach((t) => t.stop()); show(); draw(); }
}

async function save() {
  const text = $('ideaText').value.trim(), it = I;
  if (it.busy || it.photos.some((p) => p.busy)) return;
  if (!text) { it.err = '무엇을 바꾸면 좋을지 적어 주세요'; draw(); $('ideaText').focus(); return; }
  if (it.photos.some((p) => p.err)) { it.err = '올리지 못한 이미지가 있어요. 빼거나 다시 추가해 주세요'; draw(); return; }
  it.busy = true; it.err = ''; draw();
  try {
    await post({ op: 'say', rid: it.rid, room: IDEA_ROOM, text: '[개선 요청] ' + text, photos: photoKeys(it.photos) });
    I = fresh(); $('ideaText').value = ''; closeIdea(); done();
  } catch (e) { it.busy = false; it.err = e.message; }
  draw();
}

function listen(doc) {
  doc.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.idea !== undefined) openIdea();
    else if (b.id === 'ideaX') closeIdea();
    else if (b.id === 'ideaCap') capture();
    else if (b.id === 'ideaGo') save();
    else if (b.dataset.unph === 'idea' && !I.busy) { I.photos.splice(Number(b.dataset.i), 1); I.err = ''; draw(); }
  });
  doc.addEventListener('change', (e) => { if (e.target.dataset.ph === 'idea') { add([...e.target.files]); e.target.value = ''; } });
  doc.addEventListener('input', (e) => { if (e.target.id === 'ideaText') $('ideaPw').hidden = !looksSecret(e.target.value); });
  doc.addEventListener('paste', (e) => {
    if (!dlg().open || I.busy) return;
    if (!dlg().contains(e.target) && e.target.closest('input,textarea')) return;   // 뒤의 다른 칸에 붙여 넣는 중
    const f = [...((e.clipboardData && e.clipboardData.files) || [])].filter((x) => x.type.startsWith('image/'));
    if (f.length) { e.preventDefault(); add(f); }
  });
}
listen(document);
