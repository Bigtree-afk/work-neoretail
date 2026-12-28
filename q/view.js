/** 📄 고객이 보는 견적서 (로그인 없음) — 서버는 functions/api/quote-view.js */
import { dayText, partSum, sumParts, vatNote, won } from '../quote/core.js';
import { drawPages, fileName, pdfFile, saveFile, toImage } from '../quote/pdf.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** api = { open() → doc, photo(i) → Blob|null, save?(blob, 이름) } */
export async function mountView(el, api) {
  let doc;
  try { doc = await api.open(); } catch (e) { el.innerHTML = `<header><h1>견적서</h1></header><p class="err">${esc(e.message)}</p>`; return; }
  const f = doc.from, row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
  const part = (i) => { const p = (doc.parts || []).find((y) => y.at === i); return p ? `<li class="part"><b>${esc(p.name)}</b><span>${partSum(p)}</span></li>` : ''; };
  el.innerHTML = `<header><p>${esc(f.name)}</p><h1>견적서</h1><small>${dayText(doc.date)} · ${esc(doc.no)}</small></header>
    <p class="to">${esc(doc.to.name)} 귀중</p>${doc.to.person ? `<p>${esc(doc.to.person)} 님</p>` : ''}
    <section class="co" aria-label="견적 내는 회사"><h2>견적 내는 회사</h2><dl>${row('상호', f.name)}${row('사업자번호', f.biz)}${row('대표', f.ceo)}${row('주소', f.address)}${row('전화', f.phone)}${row('입금 계좌', f.account)}${row('담당', [doc.staff.name, doc.staff.phone].filter(Boolean).join(' '))}</dl></section>
    <div class="sum"><span>합계 금액<br><small>부가세 포함</small></span><b>${won(doc.total)}원</b><small>공급가액 ${won(doc.supply)}원 + 부가세 ${won(doc.vat)}원</small></div>
    ${doc.month ? `<div class="mon"><span>매달 내는 사용료<br><small>합계와 따로, 부가세 포함</small></span><b>${won(doc.month.total)}원</b></div>` : ''}
    <small>${dayText(doc.valid)}까지 유효한 견적이에요. ${vatNote(doc)}예요.</small>
    <ul>${doc.items.map((x, i) => `${part(i)}<li class="${x.photo ? '' : 'np'}">${x.photo ? `<span class="pic" data-i="${i}"></span>` : ''}<div><b>${esc(x.name)}</b>${x.spec ? `<small>${esc(x.spec)}</small>` : ''}
      <div class="p">${x.inc ? `<span>${won(x.qty)}개, 세트에 포함</span>` : `<span>${x.price ? won(x.price) + '원' : '무상'} × ${won(x.qty)}</span><strong>${won(x.price * x.qty)}원</strong>`}</div></div></li>`).join('')}</ul>
    <dl class="tot">${sumParts(doc).length > 1 ? sumParts(doc).map((p) => `<div class="pt"><dt>${esc(p.name)}</dt><dd>${won(p.sum)}원</dd></div>`).join('') : ''}<div><dt>공급가액</dt><dd>${won(doc.supply)}원</dd></div><div><dt>부가세 (10%)</dt><dd>${won(doc.vat)}원</dd></div><div><dt>합계</dt><dd>${won(doc.total)}원</dd></div></dl>
    ${doc.memo ? `<h2>비고</h2><p class="memo">${esc(doc.memo)}</p>` : ''}
    <button type="button">PDF 파일로 받기</button><p class="say" role="status"></p>`;

  const blobs = doc.items.map((x, i) => (x.photo ? Promise.resolve(api.photo(i)).catch(() => null) : null));
  blobs.forEach(async (b, i) => {
    const box = b && el.querySelector(`[data-i="${i}"]`), blob = await b; if (!box) return;
    if (!blob) { box.closest('li').className = 'np'; box.remove(); return; }
    const img = new Image(); img.alt = doc.items[i].name; img.src = URL.createObjectURL(blob); box.append(img);
  });
  const btn = el.querySelector('button'), say = el.querySelector('.say');
  btn.onclick = async () => {
    btn.disabled = true; say.textContent = '파일을 만드는 중이에요';
    try {
      const pics = await Promise.all(blobs.map(async (b) => toImage(await b)));
      say.textContent = (await (api.save || saveFile)(await pdfFile(drawPages(doc, pics)), fileName(doc))) || '저장되지 않으면 이 링크를 크롬이나 사파리로 열어서 다시 눌러 주세요.';
    } catch (_) { say.textContent = '파일을 만들지 못했어요. 다시 눌러 주세요.'; }
    btn.disabled = false;
  };
}
