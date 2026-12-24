/**
 * 💡 메신저 개선 요청 작성 창 (2026-12-24) — 글, 이미지 추가, 화면 캡처, 붙여넣기
 *   따로 저장하는 표는 없다. "메신저 개선 요청" 방에 [개선 요청] 이 붙은 글 하나로 올라간다 (op: say).
 */
import { looksSecret } from './job-rules.js';
import { $, addPhotos, isPhone, photoBox, photoBtn, photoKeys, post, rid } from './base.js';

export const IDEA_ROOM = 'ideas';
const MAX = 10, SIDE = 2400;   // 캡처는 글자가 읽혀야 해서 업무 사진(1600)보다 크게 남긴다
const fresh = () => ({ photos: [], rid: rid(), err: '', busy: false });
let I = fresh(), done = () => {};
const canCapture = !isPhone && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
const dlg = () => $('idea');

/** onSaved: 올린 뒤 할 일 (방으로 옮기고 새 글 받기) */
export function setupIdea(onSaved) {
  done = onSaved;
  $('ideaAdd').innerHTML = photoBtn('idea', '이미지 추가') + (canCapture ? '<button type="button" class="mini" id="ideaCap">화면 캡처</button>' : '');
  $('ideaTip').textContent = canCapture ? '화면 캡처를 누르면 어느 화면을 찍을지 물어봐요. 캡처해 둔 이미지는 Ctrl+V로 붙여 넣어도 돼요.'
    : '휴대폰에서는 화면을 먼저 캡처한 다음, 이미지 추가에서 골라 주세요.';
}
export function openIdea(text) {
  if (text && !$('ideaText').value.trim()) $('ideaText').value = text;
  draw(); if (!dlg().open) dlg().showModal(); $('ideaText').focus();
}
export function closeIdea() { if (dlg().open) dlg().close(); }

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
/** 고른 화면의 한 장면만 찍고 바로 공유를 끝낸다. 찍는 동안에는 이 창을 잠깐 닫아 가리지 않게 한다 */
async function capture() {
  let stream; I.err = '';
  try {
    const opt = { video: true, audio: false, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' };
    // 다른 탭을 골라도 메신저 화면에 그대로 있게
    if (window.CaptureController && CaptureController.prototype.setFocusBehavior) { opt.controller = new CaptureController(); }
    stream = await navigator.mediaDevices.getDisplayMedia(opt);
    try { opt.controller.setFocusBehavior('no-focus-change'); } catch (_) { /* 창·전체 화면을 골랐거나 지원하지 않음 */ }
    closeIdea();
    const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play();
    await wait(500);   // 고르는 창과 이 창이 화면에서 사라질 때까지
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    if (!c.width) throw new Error('empty');
    c.getContext('2d').drawImage(v, 0, 0); v.srcObject = null;
    const b = await new Promise((ok) => c.toBlob(ok, 'image/png')); if (!b) throw new Error('empty');
    stream.getTracks().forEach((t) => t.stop());
    openIdea(); await add([b]);
  } catch (e) {
    if (e.name !== 'NotAllowedError') I.err = '화면을 캡처하지 못했어요. 캡처한 이미지를 Ctrl+V로 붙여 넣어 주세요.';   // 취소는 오류가 아니다
  } finally { if (stream) stream.getTracks().forEach((t) => t.stop()); if (!dlg().open) dlg().showModal(); draw(); }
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

document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.idea !== undefined) openIdea();
  else if (b.id === 'ideaX') closeIdea();
  else if (b.id === 'ideaCap') capture();
  else if (b.id === 'ideaGo') save();
  else if (b.dataset.unph === 'idea' && !I.busy) { I.photos.splice(Number(b.dataset.i), 1); I.err = ''; draw(); }
});
document.addEventListener('change', (e) => { if (e.target.dataset.ph === 'idea') { add([...e.target.files]); e.target.value = ''; } });
document.addEventListener('input', (e) => { if (e.target.id === 'ideaText') $('ideaPw').hidden = !looksSecret(e.target.value); });
document.addEventListener('paste', (e) => {
  if (!dlg().open || I.busy) return;
  const f = [...((e.clipboardData && e.clipboardData.files) || [])].filter((x) => x.type.startsWith('image/'));
  if (f.length) { e.preventDefault(); add(f); }
});
