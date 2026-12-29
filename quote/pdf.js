/**
 * 📄 견적서를 A4 그림으로 그리고 PDF 파일로 묶는다 (2026-12-24). 라이브러리·서버 없이 브라우저에서만 한다.
 *   drawPages(doc, photos) → [canvas]      doc = core.js publicDoc(), photos = 줄 순서대로 그림 또는 null
 *   pdfFile(canvases)      → Blob          글자도 그림으로 들어가므로 PDF 안에서 글자를 긁을 수는 없다
 */
import { dayText, hangul, partSum, sumParts, vatNote, won } from './core.js';

// 색과 글꼴은 5월 제안서와 같은 계열. 밴 제안서와 함께 바꿀 때는 여기와 q/view.css 두 곳
const INK = '#0A1F3D', SUB = '#4A5B73', LINE = '#DDE3EC', CREAM = '#F5F2EA', GOLD = '#B89968', PALE = '#C9D2E0';
const W = 595, H = 842, M = 42, S = 2.6;
const FONT = '"Pretendard Variable",Pretendard,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
const PIC = 52;

export function drawPages(doc, photos = []) {
  const pages = []; let c, y;
  const font = (px, bold) => { c.font = `${bold ? 700 : 400} ${px}px ${FONT}`; };
  const text = (s, x, yy, { px = 10, bold, color = INK, right, center } = {}) => { font(px, bold); c.fillStyle = color; c.textAlign = right ? 'right' : center ? 'center' : 'left'; c.fillText(s, x, yy); };
  const rule = (yy, color = LINE, w = 0.7, x1 = M, x2 = W - M) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(x1, yy); c.lineTo(x2, yy); c.stroke(); };
  const wrap = (s, width, px, bold, max = 99) => {
    font(px, bold); const out = [];
    for (const raw of String(s || '').split('\n')) {
      let cur = '';
      for (const w of raw.split(/(?<= )/)) {
        if (c.measureText((cur + w).trimEnd()).width <= width) { cur += w; continue; }
        if (cur.trim() && c.measureText(w).width <= width) { out.push(cur.trimEnd()); cur = w; continue; }
        for (const ch of w) { if (c.measureText(cur + ch).width > width) { out.push(cur); cur = ''; } cur += ch; }   // 띄어쓰기 없는 긴 말
      }
      out.push(cur.trimEnd());
    }
    if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].slice(0, -1) + '…'; }
    return out;
  };
  const page = () => {
    const el = document.createElement('canvas'); el.width = Math.round(W * S); el.height = Math.round(H * S);
    c = el.getContext('2d'); c.scale(S, S); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.textBaseline = 'alphabetic'; pages.push(el); y = M;
  };
  const pics = doc.items.some((x, i) => x.photo && photos[i]);
  const X = { name: M + (pics ? PIC + 12 : 4), qty: 372, price: 458, sum: W - M - 4 };
  const head = () => {
    const o = { px: 9.5, bold: true, color: SUB };
    text('품목과 규격', X.name, y + 13, o); text('수량', X.qty, y + 13, { ...o, right: true }); text('단가', X.price, y + 13, { ...o, right: true }); text('금액', X.sum, y + 13, { ...o, right: true });
    y += 21; rule(y, INK, 1.4);
  };

  // 머리: 남색 바탕에 제목과 번호
  page();
  c.fillStyle = INK; c.fillRect(0, 0, W, 116); c.fillStyle = GOLD; c.fillRect(0, 116, W, 3);
  text(doc.from.name || '견적 내는 회사', M, 40, { px: 11, bold: true, color: doc.from.name ? '#fff' : PALE });
  text('견적서', M, 88, { px: 36, bold: true, color: '#fff' });
  [['견적번호', doc.no || '저장하면 정해져요'], ['견적일', dayText(doc.date)], ['유효기간', dayText(doc.valid) + '까지']].forEach(([k, v], i) => {
    text(k, 392, 52 + i * 18, { px: 9.5, color: GOLD }); text(v, W - M, 52 + i * 18, { px: 10, color: '#fff', right: true });
  });
  y = 150;

  // 받는 분(왼쪽) · 공급자(오른쪽)
  const top = y, bx = 300, mid = bx + 12;
  let ly = top;
  for (const l of wrap((doc.to.name || '받는 분') + ' 귀중', bx - M - 20, 18, true, 3)) { text(l, M, ly + 4, { px: 18, bold: true, color: doc.to.name ? INK : '#8893A6' }); ly += 23; }
  if (doc.to.person) { text(doc.to.person + ' 님', M, ly + 2, { px: 11 }); ly += 18; }
  text('요청하신 내용으로 견적을 드립니다.', M, ly + 4, { px: 10.5, color: SUB }); ly += 17;
  let ry = top + 28;
  const f = doc.from, who = [doc.staff.name, doc.staff.phone].filter(Boolean).join('  ');
  c.fillStyle = INK; c.fillRect(bx, top - 14, W - M - bx, 22); text('견적 내는 회사', mid, top + 1, { px: 10, bold: true, color: '#fff' });
  for (const [k, v] of [['상호', f.name], ['사업자번호', f.biz], ['대표', f.ceo], ['주소', f.address], ['전화', f.phone], ['입금 계좌', f.account], ['담당', who]]) {
    if (!v) continue;
    text(k, mid, ry, { px: 9.5, color: SUB });
    const big = k === '상호', ls = wrap(v, W - M - mid - 68, big ? 12 : 10, big, 3);
    ls.forEach((l, i) => text(l, mid + 58, ry + i * 13.5, { px: big ? 12 : 10, bold: big })); ry += ls.length * 13.5 + 4;
  }
  c.strokeStyle = INK; c.lineWidth = 1; c.strokeRect(bx + 0.5, top - 13.5, W - M - bx - 1, ry - top + 8);
  y = Math.max(ly, ry) + 12;

  c.fillStyle = CREAM; c.fillRect(M, y, W - 2 * M, 74);
  text('합계 금액', M + 16, y + 26, { px: 11, bold: true });
  text(`일금 ${hangul(doc.total)}원정, 부가세 포함`, M + 16, y + 43, { px: 9.5, color: SUB });
  text(`공급가액 ${won(doc.supply)}원 + 부가세 ${won(doc.vat)}원`, M + 16, y + 60, { px: 9.5, color: SUB });
  text(won(doc.total), W - M - 32, y + 46, { px: 27, bold: true, right: true }); text('원', W - M - 16, y + 45, { px: 12, bold: true, right: true });
  if (doc.month) { y += 74; c.strokeStyle = CREAM; c.lineWidth = 1.4; c.strokeRect(M + 0.7, y + 0.7, W - 2 * M - 1.4, 27); text('매달 내는 사용료 (합계와 따로, 부가세 포함)', M + 16, y + 18, { px: 10, color: SUB }); text(won(doc.month.total) + '원', W - M - 16, y + 18, { px: 12, bold: true, right: true }); y -= 46; }
  y += 92; text(vatNote(doc), X.sum, y - 5, { px: 9, color: SUB, right: true }); head();

  doc.items.forEach((x, i) => {
    const pic = pics && x.photo && photos[i], w = X.qty - 34 - X.name;
    const n = wrap(x.name || '품목 이름', w, 11, true, 3), s = x.spec ? wrap(x.spec, w, 9.5, false, 14) : [];
    const th = n.length * 14.5 + s.length * 12.5, h = Math.max(pic ? PIC + 9 : 30, th + 14);
    const part = (doc.parts || []).find((p) => p.at === i);
    if (y + h + (part ? 24 : 0) > H - M - 22) { page(); head(); }
    if (part) { c.fillStyle = CREAM; c.fillRect(M, y, W - 2 * M, 24); text(part.name, M + 4, y + 16, { px: 10.5, bold: true }); text(partSum(part), X.sum, y + 16, { px: 10, color: SUB, right: true }); y += 24; }
    if (pic) { const k = Math.min(PIC / pic.width, PIC / pic.height, 4), pw = pic.width * k, ph = pic.height * k; c.drawImage(pic, M + 3 + (PIC - pw) / 2, y + (h - ph) / 2, pw, ph); }
    let ty = y + (h - th) / 2 + 11;
    n.forEach((l) => { text(l, X.name, ty, { px: 11, bold: true }); ty += 14.5; });
    s.forEach((l) => { text(l, X.name, ty - 1, { px: 9.5, color: SUB }); ty += 12.5; });
    const my = y + h / 2 + 4, none = x.price == null;
    text(won(x.qty), X.qty, my, { px: 10.5, right: true });
    text(x.inc ? '세트에 포함' : none ? '-' : x.price ? won(x.price) : '무상', X.price, my, { px: x.inc ? 9.5 : 10.5, right: true, color: x.inc ? SUB : INK });
    text(x.inc ? '' : none ? '-' : won(x.price * x.qty), X.sum, my, { px: 10.5, bold: true, right: true });
    y += h; rule(y);
  });

  // 끝: 왼쪽에 비고, 오른쪽에 합계. 비고가 길면 다음 쪽으로 이어진다
  const parts = sumParts(doc).length > 1 ? sumParts(doc) : [];
  if (y + (doc.month ? 104 : 82) + (parts.length ? parts.length * 17 + 8 : 0) > H - M - 14) page();
  y += 22; const from = y;
  if (doc.memo) {
    text('비고', M, y, { px: 11, bold: true }); c.fillStyle = GOLD; c.fillRect(M, y + 5, 22, 2);
  }
  for (const p of parts) { text(p.name, X.qty - 32, y, { px: 10, color: SUB }); text(won(p.sum) + '원', X.sum, y, { px: 10, right: true }); y += 17; }
  if (parts.length) { rule(y - 9, LINE, 0.7, X.qty - 32); y += 8; }
  for (const [k, v, b] of [['공급가액', doc.supply], ['부가세 (10%)', doc.vat], ['합계', doc.total, true]]) {
    if (b) { rule(y - 7, INK, 1.2, X.qty - 32); y += 11; }
    text(k, X.qty - 32, y, { px: b ? 11.5 : 10.5, bold: b, color: b ? INK : SUB }); text(won(v) + '원', X.sum, y, { px: b ? 12.5 : 10.5, bold: b, right: true }); y += 17;
  }
  if (doc.month) { y += 5; text('매달 사용료', X.qty - 32, y, { px: 10.5, color: SUB }); text(won(doc.month.total) + '원', X.sum, y, { px: 10.5, bold: true, right: true }); }
  y = from + 22;
  for (const l of doc.memo ? wrap(doc.memo, X.qty - 32 - M - 26, 10, false) : []) { if (y > H - M - 14) { page(); y += 10; } text(l, M, y, { px: 10 }); y += 14.5; }
  pages.forEach((el, i) => { c = el.getContext('2d'); text(`${doc.from.name ? doc.from.name + '   ' : ''}${i + 1} / ${pages.length}`, W / 2, H - 24, { px: 8.5, color: SUB, center: true }); });
  return pages;
}

export async function pdfFile(canvases) {
  const enc = new TextEncoder(), out = [], at = []; let size = 0;
  const put = (b) => { const u = typeof b === 'string' ? enc.encode(b) : b; out.push(u); size += u.length; };
  const obj = (n, head, body) => { at[n] = size; put(`${n} 0 obj\n${head}\n`); if (body) { put('stream\n'); put(body); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n%'); put(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${canvases.length} /Kids [${canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  for (let i = 0; i < canvases.length; i++) {
    const cv = canvases[i], n = 3 + i * 3;
    const jpg = new Uint8Array(await (await new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('파일을 만들지 못했어요'))), 'image/jpeg', 0.92))).arrayBuffer());
    const draw = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /I Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  }
  const start = size, total = 3 + canvases.length * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n` + at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(out, { type: 'application/pdf' });
}

/** 사진 파일(Blob) → 그릴 수 있는 그림. 못 읽으면 null → 사진 없이 그린다 */
export async function toImage(blob) { try { return blob ? await createImageBitmap(blob) : null; } catch (_) { return null; } }

export const fileName = (doc) => `견적서_${doc.to.name}_${doc.no || doc.date}.pdf`.replace(/[\\/:*?"<>|\s]+/g, '_');
/** 미리보기와 똑같은 쪽들을 A4 로 인쇄한다. 숨긴 틀에 쪽 그림만 넣어 화면의 단추나 표가 함께 찍히지 않는다 */
export async function printPages(canvases, title) {
  document.querySelectorAll('iframe.qt-print').forEach((f) => f.remove());
  const f = document.createElement('iframe'); f.className = 'qt-print'; f.title = '인쇄'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.append(f);
  const d = f.contentDocument, css = d.createElement('style'); css.textContent = '@page{size:A4;margin:0}html,body{margin:0}img{display:block;width:210mm;height:296.5mm;break-after:page}img:last-child{break-after:auto}';
  d.head.append(css); d.title = title;
  await Promise.all(canvases.map((c) => { const im = d.createElement('img'); im.src = c.toDataURL('image/png'); d.body.append(im); return im.decode(); }));
  // 크롬은 저장할 파일 이름을 바깥 화면 제목에서 가져오기도 한다
  const was = document.title; document.title = title; f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => { document.title = was; }, 1000);
}
export function saveFile(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
