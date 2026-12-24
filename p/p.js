/** 📑 받는 분이 보는 제안서 (로그인 없음) — 서버는 functions/api/proposal-view.js. 이 화면에는 work 로 가는 길이 없다 */
import { open } from '../proposal/api.js';
import { esc, renderFlow } from '../proposal/render.js';
import { canShareFiles, isPhone, makeFiles, save, share } from '../proposal/send.js';

const m = document.getElementById('m');
export function show(p) {
  document.title = `${p.to} 제안서`;
  m.innerHTML = renderFlow(p) + `<nav class="bar">${p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">담당자에게 전화</a>` : ''}<button type="button" id="file">PDF로 받기</button></nav>`;
  const b = document.getElementById('file'); let files = null;
  b.onclick = async () => {
    // 카톡 안의 브라우저는 저장이 막히는 때가 있어서, 되는 휴대폰에서는 공유창으로 넘긴다
    if (files) return canShareFiles(files) ? share({ files }).catch(() => save(files)) : save(files);
    b.disabled = true;
    try { files = (await makeFiles(p, (i, n) => { b.textContent = `만드는 중 ${i}/${n}`; })).pdf; if (isPhone) b.textContent = 'PDF 저장하기'; else { b.textContent = 'PDF로 받기'; save(files); } }
    catch (_) { b.textContent = '다시 눌러 주세요'; }
    b.disabled = false;
  };
}
async function go() {
  try { show((await open(location.hash.slice(1))).data); } catch (e) { m.innerHTML = `<p class="msg">${esc(e.message)}</p>`; }
}
addEventListener('hashchange', go); go();
