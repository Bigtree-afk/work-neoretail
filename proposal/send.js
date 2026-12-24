/** 📤 제안서를 PDF·사진으로 만들고, 직원 휴대폰의 공유창(카톡·문자)으로 넘긴다. 발송 서버를 쓰지 않아 따로 드는 돈이 없다. */
import { renderPages } from './render.js';

const H2C = new URL('./vendor/html2canvas-1.4.1.min.js', import.meta.url).href;
let lib;
const load = () => (lib ||= new Promise((ok, no) => { if (window.html2canvas) return ok(window.html2canvas); const s = document.createElement('script'); s.src = H2C; s.onload = () => ok(window.html2canvas); s.onerror = () => { lib = null; no(new Error('파일 만드는 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요')); }; document.head.append(s); }));

/** 제안서 → 종이마다 JPEG 한 장 [{ blob, w, h }] */
export async function capture(p, onStep, scale = 2) {
  const h2c = await load(), host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:794px';
  document.body.append(host);
  try {
    renderPages(host, p); await document.fonts.ready; await new Promise((r) => setTimeout(r, 60));
    const pages = renderPages(host, p), out = [];      // 글꼴이 다 온 뒤 줄바꿈을 다시 잰다
    for (const el of pages) {
      onStep && onStep(out.length + 1, pages.length);
      const c = await h2c(el, { scale, backgroundColor: '#ffffff', logging: false, windowWidth: 794, windowHeight: 1123, scrollX: 0, scrollY: 0 });
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', .92));
      if (!blob) throw new Error('파일을 만들지 못했어요. 다시 눌러 주세요');
      out.push({ blob, w: c.width, h: c.height }); c.width = c.height = 0;   // 아이폰은 캔버스 메모리가 적다
    }
    return out;
  } finally { host.remove(); }
}

/** JPEG 여러 장 → A4 PDF. 사진만 넣는 단순한 PDF 라 라이브러리 없이 쓴다. */
export async function toPdf(shots, title) {
  const enc = new TextEncoder(), parts = [], at = []; let pos = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };
  const obj = (n, head, body) => { at[n] = pos; put(`${n} 0 obj\n${head}`); if (body) { put('\nstream\n'); put(body); put('\nendstream'); } put('\nendobj\n'); };
  const hex = 'FEFF' + [...String(title)].flatMap((c) => c.length === 1 ? [c.charCodeAt(0)] : [c.charCodeAt(0), c.charCodeAt(1)]).map((n) => n.toString(16).padStart(4, '0')).join('');
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const n = shots.length, page = (i) => 4 + i * 3;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${shots.map((_, i) => page(i) + ' 0 R').join(' ')}] >>`);
  obj(3, `<< /Title <${hex}> >>`);
  for (let i = 0; i < n; i++) {
    const s = shots[i], b = new Uint8Array(await s.blob.arrayBuffer()), k = page(i), draw = enc.encode('q 595.28 0 0 841.89 0 0 cm /I Do Q');
    obj(k, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /I ${k + 2} 0 R >> >> /Contents ${k + 1} 0 R >>`);
    obj(k + 1, `<< /Length ${draw.length} >>`, draw);
    obj(k + 2, `<< /Type /XObject /Subtype /Image /Width ${s.w} /Height ${s.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${b.length} >>`, b);
  }
  const x = pos, total = 4 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n${Array.from({ length: total - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export const fileName = (p) => `${(p.to || '매장').replace(/[\\/:*?"<>|\s]+/g, '_')}_VAN제안서_${p.date || ''}`.replace(/_$/, '');
/** 보낼 파일 두 가지를 한 번에 */
export async function makeFiles(p, onStep) {
  const shots = await capture(p, onStep), name = fileName(p);
  return {
    pdf: [new File([await toPdf(shots, name)], name + '.pdf', { type: 'application/pdf' })],
    photos: shots.map((s, i) => new File([s.blob], `${name}${shots.length > 1 ? '_' + (i + 1) : ''}.jpg`, { type: 'image/jpeg' })),
  };
}

/* ── 보내기 ── */
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isPhone = isIOS || /Android/i.test(navigator.userAgent);
export const canShareText = () => isPhone && !!navigator.share;
export const canShareFiles = (files) => { try { return isPhone && !!navigator.canShare && navigator.canShare({ files }); } catch (_) { return false; } };
export const smsHref = (to, text) => 'sms:' + String(to || '').replace(/[^\d+]/g, '') + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(text);
/** true 보냄(공유창에서 앱을 고름) · false 닫음 */
export async function share(data) { try { await navigator.share(data); return true; } catch (e) { if (e && e.name === 'AbortError') return false; throw new Error('이 휴대폰에서는 바로 보낼 수 없어요. 저장한 뒤 카톡에서 붙여 주세요'); } }
export function save(files) {
  files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }, i * 350));
}
