/** 🔧 매장 설치 확인 화면 (로그인 없음) — 서버는 functions/api/install-ok.js. 링크 번호는 # 뒤에 있어 서버 기록에 남지 않는다 */
import { $, addPhotos, esc, photoBox, photoBtn, photoKeys } from '../talk/base.js';

const t = location.hash.slice(1), d = { name: '', role: '', text: '', photos: [] };
let info = null, err = '', busy = false, trouble = false, sent = false;
async function post(b) {
  const res = await fetch('/api/install-ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t, ...b }) }).catch(() => null);
  if (!res) throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요');
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.message || '열지 못했어요. 잠시 뒤에 다시 눌러 주세요'); return j;
}
const when = (s) => { const [, y, m, day, h, mi] = /(\d+)-(\d+)-(\d+) (\d+):(\d+)/.exec(s) || []; return `${y}년 ${+m}월 ${+day}일 ${h}:${mi}`; };
const facts = () => `<dl>${[['매장', info.store], ['장비', info.items], ['출고', [info.shipDate, info.how].filter(Boolean).join(' · ')], ['담당', info.staff]].filter((x) => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
function draw() {
  if (!info) { $('m').innerHTML = `<h1>장비 설치 확인</h1><div class="err">${esc(err)}</div>`; return; }
  if (info.doneAt) { $('m').innerHTML = `<h1>${esc(info.store)}<br>장비 설치 확인</h1><div class="doneb"><b>설치 확인 완료</b>${esc(when(info.doneAt))}에 ${esc(info.doneBy)} 님이 확인했어요. 이 화면은 닫으셔도 돼요.</div><div class="f">${facts()}</div>`; return; }
  const up = d.photos.some((p) => p.busy), off = busy || up ? ' disabled' : '';
  $('m').innerHTML = `<h1>${trouble ? '어떤 문제가 있나요?' : '장비가 잘 설치됐나요?'}</h1>${sent ? '<div class="warn">문제를 담당 직원에게 알렸어요. 해결되면 이 화면에서 설치 확인을 눌러 주세요.</div>' : ''}${facts()}
    <div class="f"><label for="n">성함</label><input id="n" type="text" maxlength="20" autocomplete="name" value="${esc(d.name)}"></div>
    <div class="f"><span class="lb">직책</span><div class="seg" role="group">${info.roles.map((r) => `<button type="button" data-r="${esc(r)}" aria-pressed="${d.role === r}">${esc(r)}</button>`).join('')}</div></div>
    <div class="f"><label for="x">${trouble ? '문제 내용' : '남길 말 (선택)'}</label><textarea id="x" maxlength="500">${esc(d.text)}</textarea></div>
    <div class="f">${photoBtn('ok', '설치 사진 올리기 (선택)')}${photoBox(d.photos, 'ok')}</div>
    ${err ? `<div class="err" role="alert">${esc(err)}</div>` : ''}
    <button type="button" class="go" data-op="${trouble ? 'trouble' : 'ok'}"${off}>${busy ? '저장하는 중' : up ? '사진 올리는 중' : trouble ? '문제 알리기' : '설치 확인'}</button>
    <button type="button" class="mini sec" data-op="flip">${trouble ? '돌아가기' : '문제가 있어요'}</button>
    <p style="margin-top:14px"><small>누르면 성함과 직책, 누른 시각이 설치 확인 기록으로 남아요.</small></p>`;
}
document.addEventListener('input', (e) => { if (e.target.id === 'n') d.name = e.target.value; if (e.target.id === 'x') d.text = e.target.value; });
document.addEventListener('change', (e) => { if (e.target.dataset.ph) { const f = [...e.target.files].slice(0, 5 - d.photos.length); e.target.value = ''; addPhotos(f, d.photos, draw, '/api/install-ok?t=' + t); } });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b || busy) return;
  if (b.dataset.unph) { d.photos.splice(Number(b.dataset.i), 1); draw(); return; }
  if (b.dataset.r) { d.role = b.dataset.r; err = ''; draw(); return; }
  if (b.dataset.op === 'flip') { trouble = !trouble; err = ''; draw(); return; }
  busy = true; err = ''; draw();
  try { const r = await post({ op: b.dataset.op, name: d.name, role: d.role, text: d.text, photos: photoKeys(d.photos) }); info = r; if (r.sent) { sent = true; trouble = false; d.text = ''; d.photos = []; } } catch (x) { err = x.message; }
  busy = false; draw(); window.scrollTo({ top: 0 });
});
post({ op: 'open' }).then((r) => { info = r; draw(); }, (e) => { err = e.message; draw(); });
