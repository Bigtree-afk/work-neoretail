/**
 * 📑 저장한 견적에서 계약서 만들기 (2026-12-24) — 양식 글에 값을 채워 워드 파일(.doc)로 만든다
 *
 * 이 파일에는 계약서 문구도 회사 정보도 없다. 양식은 관리자가 견적 설정에 넣는다 (D1 quote_settings, 로그인한 직원만 읽음).
 * 양식 쓰는 법: docs/QUOTES.md
 */
import { dayText, hangul, live, won } from './core.js';
import { number } from './listen.js';

const MARK = '＿＿＿＿＿＿';
const yes = (s) => s && !/^(아니오|아니요|없음)$/.test(s);

/** 양식 글 → { name, draft, notes, fields:[{key,label,type,options,def,when,must}], calcs, checks, body } */
export function parseTemplate(src) {
  const [head, ...rest] = String(src || '').replace(/\r/g, '').split(/^---+$/m), t = { name: '', draft: '', notes: [], fields: [], calcs: [], checks: [], body: rest.join('\n---\n').trim() };
  for (const l of head.split('\n')) {
    const m = /^@(\S+)\s+(.*)$/.exec(l.trim()); if (!m) continue;
    const [, k, v] = m;
    if (k === '이름') t.name = v; else if (k === '초안') t.draft = v; else if (k === '알림') t.notes.push(v);
    else if (k === '칸') {
      const [key, label, type = '글', def = '', when = ''] = v.split('|').map((x) => x.trim()), pick = /^고르기:(.*)$/.exec(type);
      t.fields.push({ key: key.replace(/\*$/, ''), must: key.endsWith('*'), label: label || key, type: pick ? '고르기' : type, options: pick ? pick[1].split(',').map((x) => x.trim()) : null, def, when });
    } else if (k === '계산') { const c = /^(\S+)\s*=\s*(\S+?)\((.*)\)$/.exec(v); if (c) t.calcs.push({ key: c[1], fn: c[2], args: c[3].split(',').map((x) => x.trim()) }); }
    else if (k === '검사') { const c = /^오름차순\((.*?)\)\s*(.*)$/.exec(v); if (c) t.checks.push({ args: c[1].split(',').map((x) => x.trim()), say: c[2] }); }
  }
  return t.name && t.body ? t : null;
}

/** 조건: "방식=A1", "방식=A1/A2", "방식!=B", "추가특약" (비어 있지 않음). 값의 앞부분이 맞으면 참. 여럿은 & 로 잇는다 */
export function holds(cond, v) {
  return !cond || cond.split('&').every((c) => {
    const m = /^(.+?)(!?=)(.*)$/.exec(c.trim()); if (!m) return !!yes(String(v[c.trim()] || ''));
    const hit = m[3].split('/').some((x) => { const s = String(v[m[1].trim()] || ''); return x.trim() ? s.startsWith(x.trim()) : !s; });
    return m[2] === '=' ? hit : !hit;
  });
}

const n = (s) => Number(String(s == null ? '' : s).replace(/,/g, '')) || 0;
/** 시작일부터 몇 개월 뒤의 전날: 2026-06-20, 36 → 2029-06-19 */
export function endDay(start, months) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(start || ''); if (!m || !months) return '';
  const first = new Date(Date.UTC(+m[1], +m[2] - 1 + months, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(+m[3], last)) - (+m[3] > last ? 0 : 864e5)).toISOString().slice(0, 10);
}

/** 견적에서 저절로 채워지는 값 */
export const fromQuote = (q, total) => ({
  을_상호: q.from.name, 을_사업자번호: q.from.biz, 을_대표: q.from.ceo, 을_주소: q.from.address, 갑_상호: q.to.name,
  견적번호: q.no, 견적일: q.date, 견적금액: String(total), 견적품목: live(q).map((x) => `${x.name} ${x.qty}개`).join(', '),
});

/** 기본값 + 견적 + 직원이 적은 값 + 계산 */
export function valuesOf(t, auto, typed = {}) {
  const v = { ...auto };
  for (const f of t.fields) { const x = typed[f.key]; v[f.key] = x !== undefined && (x !== '' || !f.options) ? x : (auto[f.key] || (f.def === '오늘' ? auto.오늘 || '' : f.def)); }
  for (const c of t.calcs) {
    const [a, b] = c.args.map((x) => (/^[\d.]+$/.test(x) ? x : v[x]));
    v[c.key] = c.fn === '끝날' ? endDay(a, n(b)) : !n(a) || !n(b) ? '' : String(c.fn === '곱' ? Math.round(n(a) * n(b)) : c.fn === '나눔' ? Math.round(n(a) / n(b)) : '');
  }
  return v;
}

/** @return { blocks:[{ t:'title'|'h'|'p'|'li'|'tr'|'bx', s, cells }], empty:[안 채운 칸 이름], wrong:[검사에 걸린 것] } */
export function fill(t, v) {
  const type = Object.fromEntries(t.fields.map((f) => [f.key, f])), empty = new Set();
  const show = (k, how) => {
    const raw = String(v[k] == null ? '' : v[k]).trim(), f = type[k];
    if (!raw) { if (!f || f.must) empty.add(f ? f.label : k.replace(/_/g, ' ')); return f && !f.must ? '' : MARK; }
    if (how === '한글') return hangul(n(raw));
    if (/^\d{4}-\d\d-\d\d$/.test(raw)) return dayText(raw);
    if ((f && f.type === '숫자') || (!f && /^\d+$/.test(raw))) return won(n(raw));
    return raw;
  };
  const put = (s) => s.replace(/\[\[([^\]:]+):([^\]]*)\]\]/g, (_, c, x) => (holds(c, v) ? x : '')).replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*(\S+?)\s*)?\}\}/g, (_, k, how) => show(k, how));
  const blocks = [], on = [];
  for (const line of t.body.split('\n')) {
    const l = line.trim(), c = /^@만약\s+(.*)$/.exec(l);
    if (c) { on.push(holds(c[1], v)); continue; }
    if (l === '@끝') { on.pop(); continue; }
    if (!l || on.includes(false)) continue;
    if (l.startsWith('# ')) blocks.push({ t: 'title', s: put(l.slice(2)) });
    else if (l.startsWith('## ')) blocks.push({ t: 'h', s: put(l.slice(3)) });
    else if (l.startsWith('* ')) blocks.push({ t: 'li', s: put(l.slice(2)) });
    else if (l.startsWith('||')) blocks.push({ t: 'bx', cells: l.replace(/^\|\||\|\|$/g, '').split(/\|(?![^{]*\}\})/).map((x) => put(x.replace(/^ +| +$/g, ''))) });
    else if (l.startsWith('|')) blocks.push({ t: 'tr', cells: l.replace(/^\||\|$/g, '').split(/\|(?![^{]*\}\})/).map((x) => put(x.replace(/^ +| +$/g, ''))) });
    else { const s = put(l); if (s.trim()) blocks.push({ t: 'p', s }); }
  }
  for (const f of t.fields) if (f.must && holds(f.when, v) && !String(v[f.key] || '').trim()) empty.add(f.label);
  const wrong = t.checks.filter((k) => { const a = k.args.map((x) => v[x]).filter((x) => x !== '' && x != null).map(n); return a.some((x, i) => i && x <= a[i - 1]); }).map((k) => k.say);
  return { blocks, empty: [...empty], wrong };
}

/** 워드·한글에서 열어 고칠 수 있는 문서 (RTF 내용의 .doc) */
export function docFile(blocks, draft) {
  const e = (s) => [...String(s)].map((ch) => (/[\\{}]/.test(ch) ? '\\' + ch : ch.charCodeAt(0) < 128 ? ch : [...Array(ch.length)].map((_, i) => { const c = ch.charCodeAt(i); return `\\u${c > 32767 ? c - 65536 : c}?`; }).join(''))).join('');
  const W = 9638; let out = '', prev = '';   // A4, 여백 2cm (twip)
  if (draft) out += `\\pard\\qr\\sa120\\fs18\\cf1 ${e(draft)}\\cf0\\par\n`;
  for (const b of blocks) {
    if ((prev === 'tr' || prev === 'bx') && b.t !== prev) out += '\\pard\\sa60\\fs8\\par\n';
    if (b.t === 'title') out += `\\pard\\qc\\sb120\\sa240\\b\\fs32 ${e(b.s)}\\b0\\par\n`;
    else if (b.t === 'h') out += `\\pard\\keepn\\sb200\\sa60\\b\\fs21 ${e(b.s)}\\b0\\par\n`;
    else if (b.t === 'li') out += `\\pard\\li280\\fi-200\\sa50\\sl300\\slmult1\\fs20 ${e('· ' + b.s)}\\par\n`;
    else if (b.t === 'p') out += `\\pard\\sa60\\sl300\\slmult1\\fs20 ${e(b.s)}\\par\n`;
    else {
      const k = b.cells.length, side = b.t === 'bx' ? '' : ['t', 'l', 'b', 'r'].map((x) => `\\clbrdr${x}\\brdrs\\brdrw10`).join('');   // bx: 자리는 표처럼 맞추고 선은 안 보인다
      out += `\\trowd\\trgaph100\\trkeep${b.cells.map((_, i) => side + `\\cellx${Math.round(W * (k === 4 ? (b.t === 'bx' ? [0.17, 0.5, 0.67, 1] : [0.17, 0.5, 0.67, 1])[i] : k === 2 ? [0.25, 1][i] : (i + 1) / k))}`).join('')}\n`;
      out += b.cells.map((c) => `\\pard\\intbl\\sb40\\sa40\\fs20 ${e(c)}\\cell`).join('') + '\\row\n';
    }
    prev = b.t;
  }
  const rtf = `{\\rtf1\\ansi\\ansicpg949\\deff0{\\fonttbl{\\f0\\fnil\\fcharset129 ${e('맑은 고딕')};}}{\\colortbl;\\red200\\green30\\blue18;}\\paperw11906\\paperh16838\\margl1134\\margr1134\\margt1134\\margb1134\\f0\\cf0\n${out}}`;
  return new Blob([rtf], { type: 'application/msword' });
}

/**
 * 쭉 적은 계약 조건 → 양식의 칸. "선불 500만원 지급하고 건당 40원씩 차감 완료 후 다시 지급, 3년, 5,000원 미만 제외, 페이 제외, 체크카드 30원씩"
 * 적지 않은 칸은 건드리지 않는다. @return { tpl: 고를 양식의 이름, values, read:[읽은 것], miss:[양식에 넣을 곳이 없는 것] }
 */
export function readTerms(text, templates) {
  const s = ' ' + String(text || '').replace(/(\d),(?=\d{3})/g, '$1').replace(/\s+/g, ' ') + ' ', N = '(\\d\\s*천\\s*\\d+\\s*만|\\d[\\d.]*\\s*(?:천만|백만|만|천)?|[일이삼사오육칠팔구십백천만]+)', v = {}, take = (re) => { const m = new RegExp(re).exec(s); return m ? number(m[1].replace(/(\d)\s*백만/, '$100만').replace(/(\d)\s*천만/, '$1000만')) || 0 : 0; };
  const later = /후불/.test(s), first = /선불|선지급|상계|차감|회수|미리/.test(s), t = templates.find((x) => (later ? /후불/ : first ? /선지급|선불/ : /$^/).test(x.name)) || null;
  if (!t) return { tpl: '', values: {}, read: [], miss: [] };
  const months = take(`${N}\\s*(?:개월|달)(?!\\s*(?:자동\\s*)?연장)`) || take(`${N}\\s*년(?!\\s*\\d{1,2}\\s*월)(?=\\s*(?:계약|약정|조건|동안|간|기준|으로|이|,|$|[^\\d]))`) * 12;
  if (months) v.개월수 = months;
  const d = /(?:(20)?(\d\d))년\s*(\d{1,2})월\s*(\d{1,2})일\s*(?:부터|시작)/.exec(s); if (d) v.시작일 = `20${d[2]}-${d[3].padStart(2, '0')}-${d[4].padStart(2, '0')}`;
  const pay = take(`(?:선불|선지급|지원금|미리)\\S*\\s*(?:으로\\s*)?${N}\\s*원`); if (pay) v.영업지원금 = pay;
  const per = take(`(?<!체크카드\\s*|체크\\s*|페이\\s*|간편결제\\s*|미달\\s*)건당\\s*${N}\\s*원`), check = take(`체크\\S*\\s*(?:건당\\s*)?${N}\\s*원`), easy = take(`(?:페이|간편결제|간편)\\S*\\s*(?:건당\\s*)?${N}\\s*원`);
  const count = take(`(?:총|약정)\\s*(?:계약\\s*)?(?:건수\\s*)?${N}\\s*건`);
  if (per) { v.신용건당회수액 = per; v.건당단가 = per; } if (check || per) v.체크건당회수액 = check || per; if (easy) { v.간편건당회수액 = easy; v.간편결제제외 = '아니오'; }
  if (count) v.총계약건수 = count;
  v.방식 = count ? 'A1' : /차감|회수|상계/.test(s) ? 'A2' : /객단가\s*구간/.test(s) ? 'A3' : first && pay && !per ? 'B' : '';
  if (/(?:다시|재)\s*(?:\S+\s*)?지급|반복/.test(s)) v.반복지급 = '예';
  const x = new RegExp(`${N}\\s*원\\s*(미만|이하)[^,.]{0,14}?(?:제외|빼)`).exec(s); if (x) { v.제외금액 = number(x[1]); v.제외기준 = x[2]; }
  const off = (w) => new RegExp(`(?:${w})[^.]{0,16}?(?:제외|빼)`).test(s);
  if (!easy && off('페이|간편')) v.간편결제제외 = '예'; if (off('지역\\s*화폐')) v.지역화폐제외 = '예'; if (!check && off('체크')) v.체크카드제외 = '예';
  const values = {}, read = [];
  for (const f of t.fields) { let x_ = v[f.key]; if (x_ === undefined || x_ === '') continue; if (f.options) { x_ = f.options.find((o) => o.startsWith(x_)); if (!x_) continue; } values[f.key] = String(x_); read.push(`${f.label} ${f.type === '숫자' ? won(x_) : x_}`); }
  const miss = months && !values.개월수 && months !== 36 ? [`기간 ${months}개월 (이 양식은 36개월로 정해져 있어요)`] : [];
  return { tpl: t.name, values, read, miss };
}
