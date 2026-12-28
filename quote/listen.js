/**
 * 🎤 말하거나 쭉 적은 글에서 장비, 수량, 가격을 찾는다 (2026-12-24)
 *
 * AI 를 부르지 않는다: 하루 한도와 비용이 없고, 목록에 없는 상품이나 말하지 않은 가격이 생길 수 없다.
 *   hear(글, items, 배운 말) → { lines:[{ say, key, state, item, cands, qty, qtySaid, price, note, kit }], rest:[못 알아들은 말] }
 *     state 'one'  하나로 정해져 바로 넣어도 되는 것 (why: 하나뿐 | 이름이 같음 | 지난번에 고름)
 *           'many' 후보가 여럿이라 직원이 고를 것      'none' 목록에 없는 것
 *     kit          "포스 두 대"처럼 종류만 말한 포스 → 포스 n대 구성표
 * 현장에서 부르는 이름은 아래 표에 더한다. 상품 이름도 같은 표로 읽는다.
 */

// [대표 이름, 부르는 이름들] — 띄어쓰기 없이 적는다
const HEADS = [
  ['포스', 'pos시스템|포스시스템|포스기|포스본체|포스|pos|요식업포스|계산대본체|계산대조립본체|조립계산대|데스크탑'], ['키오스크', '키오스크|무인주문기|kiosk'], ['셀프계산대', '무인계산대|셀프계산대|셀프포스|sco'], ['태블릿', '테이블오더태블릿|태블릿|테블릿|테이블오더'],
  ['서버', '정품서버|서버pc|서버피씨|서버컴퓨터|서버본체|서버용pc|서버'], ['클라이언트', '정품클라이언트|클라이언트pc|클라이언트피씨|클라이언트컴퓨터|클라이언트|클라'],
  ['컴퓨터', '사무실컴퓨터|사무용컴퓨터|사무실pc|사무용pc|컴퓨터본체|컴퓨터'], ['노트북', '노트북'], ['고객모니터', '듀얼고객모니터|고객용모니터|고객모니터|고객쪽모니터|손님용모니터|손님모니터|손님보는쪽|듀얼모니터|서브모니터'], ['모니터', '사무실모니터|사무실용모니터|커브드모니터|모니터'],
  ['영수프린터', '영수증프린터|영수프린터|영수증프린트|포스프린터|주방프린터|빌지프린터|영수증출력기|써멀프린터|서멀프린터|감열프린터|식권프린터'], ['라벨프린터', '바코드라벨프린터|라벨프린터|바코드프린터|라벨프린트|바코드프린트|라벨기|바코드출력기'], ['복합기', '잉크젯복합기|복합기'], ['프린터', '프린터|프린트기'],
  ['고정스캐너', '고정형스캐너|고정스캐너|거치형스캐너|탁상스캐너|탁상용스캐너|바닥스캐너|매립스캐너|180도스캐너|360도스캐너'], ['핸드스캐너', '핸드스캐너|핸디스캐너|손스캐너|건스캐너|총스캐너|핸드스케너|손에들고쓰는|손에들고찍는|들고찍는'], ['스캐너', '바코드스캐너|바코드리더기|바코드찍는|스캐너|스케너'],
  ['저울', '전자저울|연동저울|라벨저울|저울'], ['핸디', '핸디터미널|핸드터미널|핸드터니널|핸디단말기|핸디|pda|피디에이'],
  ['이동단말기', '이동식단말기|이동단말기|이동단말|무선단말기|무선체크기|무선카드단말기|모바일단말기|휴대용단말기|배달용단말기|이동식체크기'], ['체크기', '카드체크기|카트체크기|카드단말기|유선체크기|유선단말기|신용카드단말기|카드기|체크기|단말기|토스터미널'],
  ['멀티패드', '멀티사인패드|멀티싸인패드|멀티서명패드|멀티리더기|멀티패드'], ['서명패드', '체크기사인패드|사인패드|싸인패드|서명패드|싸인판|사인판|서명기'], ['토스프론트', '토스프론트|토스프런트'],
  ['리더기', '보안리더기|ic카드리더기|ic리더기|아이씨리더기|카드리더기|핸드폰리더기|신용카드리더기|리더기'], ['키보드', '포스키보드|일반키보드|무선키보드|키보드|자판'], ['마우스', '마우스'],
  ['돈통', '돈통|금전함|금전통|돈서랍|캐시드로워'], ['다이', '포스다이|계산대다이|전동다이|나무다이|키보드다이|다이'], ['공유기', '와이파이공유기|공유기|와이파이'], ['허브', '스위칭허브|기가허브|허브'], ['라우터', '라우터'], ['멀티탭', '써지오|멀티탭|멀티텝'],
  ['설치', '프로그램설치비|설치비용|설치비|설치'], ['라이센스', '정품라이센스|라이센스|라이선스|윈도우'], ['지폐계수기', '지폐계수기|지폐세는기계'], ['동전계수기', '동전계수기'], ['출퇴근기록기', '출퇴근기록기|출퇴근기'],
  // 딸린 것 — 말했을 때만 고른다
  ['랜케이블', '랜케이블|랜선|utp케이블'], ['케이블', '연결케이블|케이블|케이불'], ['어댑터', '전원어댑터|전원어뎁터|어댑터|아답터|어뎁터|아답타|어답터'], ['거치대', 'i/o박스|io박스|아이오박스|거치대|크래들|브라켓|크레들'], ['배터리', '배터리|베터리|밧데리'], ['충전기', '충전기'],
  ['시리얼젠더', 'usbto시리얼|usb투시리얼'], ['부속', '변환젠더|스프링|덮개|안테나|젠더|표지판|팻말|번호표시등|번호등|차단줄|서명패드펜|카트리지|랜카드|랜박스|분배기|usb허브'], ['내피', '돈통내피|내피'],
  ['포스용지', '포스용지|영수증용지|영수용지|감열지'], ['체크기용지', '카드체크기용지|체크기용지|체크기종이|단말기종이|단말기용지'], ['이동단말기용지', '이동단말기용지'], ['바코드용지', '바코드용지|라벨용지|바코드라벨지'], ['라벨지', '라벨지|스티커롤지'], ['저울라벨지', '저울라벨지|저울용지'], ['프라이스텍', '프라이스텍|프라이스택|가격표'], ['용지', '기록기용지|기록용지|용지|종이'],
  ['택배비', '택배비|택배비용'], ['서비스', '유지보수|개발비|업데이트|사용료|운반비|배송비|배송|수리비용|수리비'],
];
const EXTRA = new Set(['케이블', '어댑터', '거치대', '배터리', '충전기', '부속', '내피', '용지', '서비스']);
const QUALS = [
  ...'하나시스|hanasis,오케이포스|okpos,포스뱅크,아임유|imu,코세스|koces|코쎄스,나이스|nice,키스|kis,케이에스넷|ksnet|케이에스네트,스마트로|smartro,코밴|코벤|koven|kovan|코반,키콕|kicc|케이아이씨씨,다우데이터|다우,퍼스트데이터,토스|toss,마젤란|magellan|마젤랑|데이타로직|데이터로직,허니웰|하니웰|honeywell,제벡스|제백스|zebex,지브라|zebra,뉴랜드|newland,심볼|symbol,카스|cas,디지|digi,코라,모텍스,에이컴,데스콤,에이텍,솔비,세우,빅솔론|빅쏠론|빅숄론|비솔론|bixolon,엡손|epson,kb테크|kb|케이비,캐논,hp|에이치피,삼성페이,삼성|samsung,lg|엘지,유디아,비트엠,대주,우성,포스피온,와이즈웨어,아이피타임|iptime,현대,기가비트|기가바이트|기가,토마토|투게더스'.split(',').map((s) => [s.split('|')[0], s, 1]),
  ...'시리얼|serial,유에스비|usb,유선,무선|블루투스,투디|2d|이차원|큐알|qr,일체형|올인원,요식업|요식|외식,유통,세트|셋트,무전동|수동,전동|자동,수직형|수직,수평형|수평,롱바디|롱,숏바디|쇼트바디|숏,이동식,사무실용|사무용|사무실,커브드|곡면,분리형,간편결제,180도|백팔십도,360도|삼백육십도,ㄱ자형|기역자,일자형|일자,신형,구형,주방용|주방,정육,빨간색|빨강,파란색|파랑,녹색|초록색,보조,야채|청과,생선,포장랩,흰색|하얀색|흰'.split(',').map((s) => [s.split('|')[0], s, 0]),
];
const BRAND = new Set(QUALS.filter((q) => q[2]).map((q) => q[0])), WEAK = new Set(['세트', '사무실용', '유통', '시리얼', '유에스비', '신형']);
const USED = /중고품?|헌거|쓰던거|리퍼/, NEW = /신품|새거|새것|새제품|새걸로/;

const table = (rows, kind) => rows.flatMap(([name, words]) => words.split('|').map((w) => ({ w, name, kind })));
const DICT = [...table(HEADS, 'h'), ...table(QUALS, 'q')].sort((a, b) => b.w.length - a.w.length);
const byWord = new Map(); for (const d of DICT) if (!byWord.has(d.w)) byWord.set(d.w, d);
const SCAN = new RegExp([...byWord.keys()].map((w) => {
  const e = (c) => c.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&'), one = [...w].map(e).join('');
  if (/^[a-z]{2,4}$/.test(w)) return `(?<![a-z])${one}(?![a-z])`; if (w === '정육') return '정육(?!점)';
  return w.length < 3 ? one : `(?:(?<![가-힣a-z0-9])${[...w].map(e).join(' ?')}|${one})`;   // 띄어 말한 것은 낱말 첫머리에서만: "들어갑니다 이동단말기" 의 "다이" 는 아니다
}).join('|'), 'g');
/** 같은 것을 다르게 적은 말 */
const same_ = [['유에스비', 'usb'], ['에스에스디', 'ssd'], ['에스큐엘', 'sql'], ['디아이디', 'did'], ['에이쓰리', 'a3'], ['에이포', 'a4'], ['에스케이', 'sk'], ['하얀색', '흰색'], ['테라', 'tb'], ['배송비', '배송'], ['운송비', '배송']];
const plain = (s) => same_.reduce((t, [a, b]) => t.replaceAll(a, b), String(s == null ? '' : s).toLowerCase());

/** 붙여 쓴 글 → { heads(나온 순서), quals, codes, sizes, used, fresh, rest } */
function read(raw) {
  let s = plain(raw); const r = { raw: s.split(/\s+/).map((x) => x.replace(TAIL, '')).filter((x) => /^[가-힣a-z]{3,}$/.test(x) && !byWord.has(x)), heads: [], words: [], quals: new Set(), codes: [], used: USED.test(s.replace(/\s/g, '')), fresh: NEW.test(s.replace(/\s/g, '')) };
  s = s.replace(/(\d+(?:\.\d+)?)\s*[*x×]\s*(\d+(?:\.\d+)?)(?![\d*x×])/g, (_, a, c) => { r.quals.add(a + '*' + c); return ' '; });
  // 크기: 17인치, 8포트, 4구 …
  s = s.replace(/(\d+(?:\.\d+)?)\s*(인치|포트|구(?![가-힣])|칸|kg|gb|기가(?=램|메모리|$))/g, (_, n, u) => { r.quals.add(n + u); return ' '; });
  // 모델: 숫자가 든 영문·숫자 덩어리
  s = s.replace(/[a-z0-9]+(?:[-\s]?[a-z0-9]+)*/g, (m) => {
    const c = m.replace(/[-\s]/g, ''); if (!/\d/.test(c) || c.length < 3 || /^(180|360)$/.test(c) || /^2d$/.test(c)) return m;
    const lead = /^([a-z]+)[-\s]/.exec(m), d = lead && byWord.get(lead[1]); if (d && d.kind === 'q') r.quals.add(d.name);
    r.codes.push(c); return ' ';
  });
  const t = s.replace(/[\s_-]+/g, ' ').replace(/중고품?|헌 ?거|쓰던 ?거|리퍼|신품|새 ?거|새 ?것|새 ?제품|새 ?걸로/g, ' ');
  r.rest = t.replace(SCAN, (m) => { const w = m.replace(/ /g, ''), d = byWord.get(w); if (d.kind === 'h') { r.heads.push(d.name); r.words.push(w); if (/180|360/.test(w)) r.quals.add(/180/.test(w) ? '180도' : '360도'); if (/^무선/.test(w) && d.name === '키보드') r.quals.add('무선'); if (/전동다이/.test(w)) r.quals.add('전동'); if (w === '키보드다이') r.quals.add('키보드다이'); if (w === '토스터미널') r.quals.add('토스'); } else r.quals.add(d.name); return '|'; }).split(/[| ]+/).filter(Boolean);
  if (!r.heads.length && r.quals.has('일체형')) r.heads.push('포스');
  return r;
}

// ── 상품 읽기 ──
const BY_CAT = { POS: '포스', 키오스크: '키오스크', PC: '컴퓨터', 모니터: '모니터', 프린터: '프린터', 스캐너: '스캐너', 전자저울: '저울', 저울: '저울', 핸디터미널: '핸디', 카드단말기: '체크기', 체크기: '체크기', 무선단말기: '이동단말기', 서명패드: '서명패드', '리더기·멀티패드': '리더기', '키보드 리더기': '리더기', 키보드: '키보드', 마우스: '마우스', 금전함: '돈통', 포스다이: '다이', 멀티탭: '멀티탭' };
const ODD = /해지예정|대여|as\s*완료|납품가|기존 매장|이력용/i;
function readItem(x) {
  const name = String(x.name).replace(/\(?\s*GN[MT][^)\s]*\)?/gi, ' ').replace(/^\s*신\)/, '').replace(/(^|\s)(GNTM?|GNM|우|도|존|조아|시원|광우)\)/g, ' '), bare = name.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  const all = read([name, x.spec, x.maker].filter(Boolean).join(' ')), cat = BY_CAT[x.category];
  const heads = [read(bare).heads, read(name).heads, cat ? [cat] : [], read(x.spec || '').heads].find((h) => h.length) || [];
  let head = heads[heads.length - 1] || '';
  if (cat && !EXTRA.has(head) && ['체크기', '이동단말기', '서명패드', '핸디'].includes(cat) && head !== cat && !/용지$/.test(head)) head = cat;   // "토스터미널", "모바일단말기"
  if (/모니터$/.test(head)) for (const m of name.matchAll(/(?<![\d.])(\d{1,2}(?:\.\d)?)(?![\d.])/g)) all.quals.add(m[1] + '인치');
  if (/키보드거치대/.test(x.spec || '')) all.quals.add('키보드다이');
  if (x.model) all.codes.push(...read(x.model).codes);
  return { x, text: plain([x.name, x.spec, x.maker].join(' ')).replace(/[\s_-]+/g, ''), head, heads: new Set([...all.heads, ...heads, ...(cat ? [cat] : [])]), quals: all.quals, codes: [...new Set(all.codes)], used: x.cond === '중고' || all.used, odd: ODD.test(name) };
}
const cache = new WeakMap();
export function indexOf(items) { if (!cache.has(items)) cache.set(items, items.map(readItem)); return cache.get(items); }

const KIDS = { 라벨지: ['저울라벨지', '바코드용지'], 스캐너: ['고정스캐너', '핸드스캐너'], 프린터: ['영수프린터', '라벨프린터', '복합기'], 리더기: ['멀티패드', '토스프론트'], 서명패드: ['멀티패드'], 컴퓨터: ['서버', '클라이언트', '노트북'], 키오스크: ['셀프계산대', '태블릿'], 용지: ['포스용지', '체크기용지', '이동단말기용지', '바코드용지'] };
const kindOk = (want, i) => !want || i.head === want || (KIDS[want] || []).includes(i.head) || (want === '고정스캐너' && i.head === '스캐너' && i.quals.has('180도'));
const ear = (c) => c.replace(/e/g, '2').replace(/o/g, '5');
const codeOk = (c, i) => i.codes.some((k) => k === c || (c.length > 3 && ear(k) === ear(c)) || (k.length > c.length && k.includes(c)) || (c.length >= 5 && c.endsWith(k) && k.length >= 4));

/** 읽은 말에 맞는 상품들. exact 가 false 면 말한 것 일부가 안 맞는다 (note 에 무엇이 안 맞는지) */
function search(w, idx) {
  const head = w.heads[w.heads.length - 1] || '', others = w.heads.slice(0, -1).filter((h) => h !== head), quals = [...w.quals];
  let pool = idx.filter((i) => kindOk(head, i) && (head || w.codes.length || quals.some((q) => BRAND.has(q))) && i.used === !!w.used);
  if (!head && !w.codes.length) pool = pool.filter((i) => !EXTRA.has(i.head));
  const tests = [...w.codes.map((c) => [c, (i) => codeOk(c, i)]), ...others.map((h) => [h, (i) => i.heads.has(h)]), ...quals.map((q) => [q, (i) => i.quals.has(q)])];
  const full = pool.filter((i) => tests.every(([, f]) => f(i))); if (full.length) return { hits: full, off: [], pool };
  const must = tests.filter(([n]) => !WEAK.has(n)), near = pool.filter((i) => must.every(([, f]) => f(i))); if (near.length && must.length < tests.length) return { hits: near, off: [], pool };
  const score = (i) => tests.reduce((s, [n, f]) => s + (f(i) ? (w.codes.includes(n) ? 5 : 1) : 0), 0), best = Math.max(0, ...pool.map(score));
  const hits = best ? pool.filter((i) => score(i) === best) : head && !w.codes.length ? pool : [];   // 크기나 회사가 안 맞아도 같은 종류는 보여 주고 고르게 한다
  return { hits, near: !best && !!hits.length, off: tests.filter(([, f]) => !best || !hits.some(f)).map(([n]) => n), pool };
}

/** 표에 없는 말도 상품 이름에 그대로 있으면 쓴다: "차단줄", "벽걸이", "ssd" */
const LOOSE = new Set(['부속', '다이', '거치대', '서비스', '케이블', '어댑터', '배터리', '리더기', '충전기', '포스', '이동단말기']), DULL = /^(?:포스|pos|포스기|포스시스템|pos시스템|포스본체|다이|포스다이|거치대|배터리|베터리|밧데리|케이블|어댑터|아답터|리더기|카드리더기|충전기|전원.*|무선.*|이동.*|유지보수)$/;
const bits = (w) => [...new Set([...w.words.filter((x) => { const d = byWord.get(x); return d && LOOSE.has(d.name) && !DULL.test(x); }), ...w.rest.map((x) => (x.length > 2 ? x.replace(TAIL, '') : x))])].filter((x) => x.length > 1 && !/^\d+$/.test(x) && !(x in NATIVE));
const literal = (w, idx) => { const b = bits(w), n = (i) => b.reduce((s, x) => s + (i.text.includes(x) ? x.length : 0), 0), last = b[b.length - 1], best = b.length ? Math.max(0, ...idx.map(n)) : 0; return best > 1 ? idx.filter((i) => n(i) === best && i.text.includes(last) && i.used === !!w.used) : []; };

/** 말 하나 → 상품. words = 직원이 전에 고른 것 [{ w, ref }] (자주 고른 순서) */
function settle(w, idx, words) {
  const key = [...w.heads, ...[...w.quals].sort(), ...w.codes, w.used ? '중고' : ''].filter(Boolean).join(' ') || bits(w).join(' '), r = w.heads.length || w.codes.length || w.quals.size ? search(w, idx) : { hits: [], off: [] };
  const words_ = bits(w); let odd_ = [];
  if (r.hits.length) for (const b of w.raw || []) { const sub = r.hits.filter((i) => i.text.includes(b)); if (sub.length) r.hits = sub; }   // "서버랙"처럼 통째로 이름에 있는 말
  if (!r.hits.length && !w.heads.length && !w.codes.length) r.hits = literal(w, idx);
  else for (const b of words_) { const sub = r.hits.filter((i) => i.text.includes(b)); if (sub.length) r.hits = sub; else odd_.push(b); }
  const hits = r.hits.filter((i) => !i.odd).concat(r.hits.filter((i) => i.odd)).sort((a, b) => a.odd - b.odd || (b.x.price != null) - (a.x.price != null) || !!b.x.photo - !!a.x.photo);
  const out = { key, cands: hits.map((i) => i.x.ref), item: null, near: !!r.near, state: hits.length ? 'many' : 'none', why: '', note: r.off.length && hits.length ? `${r.off.join(', ')}에 꼭 맞는 것은 없어요` : '' };
  if (r.off.length) return out;
  if (odd_.length && hits.length) { out.note = `"${odd_.join(' ')}"는 확인해 주세요`; return out; }   // 못 알아들은 말이 섞여 있으면 저절로 넣지 않는다
  const sure = hits.filter((i) => !i.odd), past = words.find((p) => p.w === key && hits.some((i) => i.x.ref === p.ref));
  // 말한 것과 상품이 똑같고(덧붙은 것이 없고) 판매가까지 저장된 것이 하나면 그것
  const same = sure.filter((i) => i.x.price != null && i.head === w.heads[w.heads.length - 1] && !i.codes.length && [...i.quals].every((q) => w.quals.has(q)));
  const one = past ? idx.find((i) => i.x.ref === past.ref) : sure.length === 1 ? sure[0] : same.length === 1 ? same[0] : null;
  if (one) Object.assign(out, { item: one.x.ref, state: 'one', why: past ? '지난번에 고른 것' : sure.length === 1 ? '' : '이름이 같고 판매가가 있는 것' });
  return out;
}

// ── 숫자 읽기 ──
const N1 = { 공: 0, 영: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 }, U = { 십: 10, 백: 100, 천: 1000 };
const NATIVE = { 하나: 1, 한: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 석: 3, 넷: 4, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열하나: 11, 열한: 11, 열둘: 12, 열두: 12, 열셋: 13, 열세: 13, 열넷: 14, 열네: 14, 열다섯: 15, 열여섯: 16, 열일곱: 17, 열여덟: 18, 열아홉: 19, 스물: 20, 스무: 20, 서른: 30 };
/** "백십오만", "3만2천", "1850000", "1.5만" → 수 */
export function number(s) {
  let sum = 0, part = 0, cur = null; s = s.replace(/[\s,원]/g, '');
  for (const m of s.matchAll(/\d+(?:\.\d+)?|[가-힣]/g)) {
    const c = m[0];
    if (/^\d/.test(c)) cur = Number(c); else if (c in N1) cur = (cur || 0) * 10 + N1[c]; else if (c in U) { part += (cur == null ? 1 : cur) * U[c]; cur = null; } else if (c === '만') { sum += (part + (cur == null ? (part ? 0 : 1) : cur)) * 1e4; part = 0; cur = null; } else return NaN;
  }
  return Math.round(sum + part + (cur || 0));
}
const SINO = '[일이삼사오육륙칠팔구십백천만]', B = '(?<![가-힣a-z0-9])', CNT = '(?:대|개|세트|셋트|박스|롤|장|식|권|벌|통|묶음|곳|ea)', NAT = Object.keys(NATIVE).sort((a, b) => b.length - a.length).join('|');
const EVENTS = new RegExp([
  `(?<unit>(?:${B}(?:전부|모두|다)\\s*)?${B}(?:(?:한|1)\\s*)?${CNT}\\s*당|${B}각각|${B}개당|${B}(?:한|1)\\s*${CNT}\\s*에(?=\\s*[\\d일이삼사오육칠팔구십백천])|${B}하나에(?=\\s*[\\d일이삼사오육칠팔구십백천]))`,
  `(?<unit2>${B}단가(?:는|은|가|를)?(?=\\s)|@|${B}(?:둘|두\\s*(?:개|대)|셋|세\\s*(?:개|대))\\s*다(?=\\s)(?!\\s*(?:해서|합|같이|\\S+\\s*인치)))`,
  `(?<total>${B}(?:다|다같이|두\\s*개|세\\s*개)?\\s*(?:합쳐서|합해서|해서|합쳐|통틀어)|${B}(?:총액?|합이|합계(?:가|는)?)(?=\\s*[\\d일이삼사오육칠팔구십백천]))`,
  `(?<price>${B}(?:만\\s*(?:${SINO}+\\s*)?원|(?:\\d[\\d.]*|${SINO}+)\\s*만\\s*(?:(?:\\d+|${SINO}+)\\s*천?\\s*)?원?|(?:\\d+\\s*천\\s*\\d*|\\d{3,}|${SINO}{2,}(?:\\s+${SINO}+)*)\\s*원)(?![가-힣]*(?:대|개)(?![가-힣]))\\s*(?<for>짜리)?)`,
  `(?<man>${B}[일이삼사오육칠팔구]?백(?:[이삼사오육칠팔구]?십)?[일이삼사오육칠팔구]?(?=에(?:요|서)?\\s|\\s*[|]|\\s+[가-힣]+(?:은|는)\\s))`,
  `(?<free>${B}(?:서비스로|무상으로|무상|공짜로|공짜|무료로|무료|서비스(?=\\s*(?:주|드|[|]|$)|요|예요|입니다)|그냥\\s*(?=드|줄게|주세)))`,
  `(?<qty>${B}(?<n>\\d{1,3}|(?:${NAT})(?:\\s*(?:${NAT}))?|[일이삼사오육칠팔구십]{1,3})\\s*${CNT}(?!월|당|월|[가-힣]*기록)(?<each>\\s*씩)?|${B}(?<n2>하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉|열하나|열둘|열)(?=\\s|$|씩|만|[,.랑이하요로에]))`,
  `(?<bare>(?<=[가-힣a-z)]\\s?)(?<![a-z\\d])\\d{1,2}(?=\\s*[|]))`,
  `(?<part>${B}그\\s*중에?서?\\s*(?<pn>${NAT}|\\d{1,2})\\s*(?:대|개)\\s*(?:는|은|만)?\\s*(?<pw>중고|신품|새)[가-힣]*)`,
  `(?<cancel>(?:은|는|도)?\\s*(?:빼\\s*(?:고|주세요|줘|주시고|버려|자|요)|빼(?=\\s|$)|됐(?:고|어요|습니다)|취소(?:하고|해줘|해)?|필요\\s*없[가-힣]*|없(?:어요|고요?|습니다)|안\\s*(?:들어가|넣|해|할|하|사|살|필요)[가-힣]*)|(?:은|는)?\\s*(?:있는|쓰던|기존)\\s*(?:거|걸|것)(?:로)?\\s*(?:그냥\\s*)?(?:쓰|써|사용)[가-힣]*)`,
  `(?<fix>${B}(?:아니다|아니야|아니요|아니지|아니라|아니|아냐|정정)(?=\\s|$|,)|말고|(?:이)?(?:라고\\s*했는데|랬는데|였잖아요?|였는데요?|에서(?=\\s*\\S+\\s*(?:대|개)\\s*로)))`,
  `(?<cut>[|]|${B}(?:그리고|그다음에는|그다음에|그다음|그\\s+다음에|그\\s+다음|다음에|다음은|추가로|플러스|또)(?=\\s)|(?<=[가-힣a-z0-9])(?:이랑|하고|랑|와|과)(?=\\s))`,
].join('|'), 'g');
const FILL = /(?<![가-힣])(?:음+|어+|아+|에+|저+|그|저기|그러면|그럼|이제|일단|뭐|좀|네|예|자|견적서?|견적\S*|넣어\s*주세요|넣어줘|넣고|넣을게요|넣자|들어가고|들어가요?|주세요|해주세요|해줘|해\s*주세요|부탁해요?|부탁드립니다|부탁|필요해요?|필요하고|건데|거고|이고|있고|해서|했고|했어요|정도|전부|모두|걸로|것|거|추가|할게요?|할\s*건데|준비\S*|보내\S*|만들어\S*|뽑아\S*|요|있잖아요|그거|그것|새로|잠깐만\S*|잠깐|참|로|으로|이요|본점이요|(?:해|할게|할거|하시|하는|주시|드리|드려|올려|놓|들어가|이에|이거|있어|쓰고|바꿔|바꾸|되|돼|맞아|맞춰|줄이|줄여|늘리|늘려|잡아|잡고|갈게|갈 게|같이|적어|부탁|그러시|들어갑|붙이|붙여|달라|얹어|깔아|깔고|챙겨)[가-힣]*|원래|이건|이거는|그대로|두세요|수정|총|따로|가고|대신에?|거라서|합니다|그건|가격은?|이렇게|하나씩|사장님이|거예요|거고요|만|건|에|씩|넣으려\S*|정도로|한번|한\s*번|얼마|나오는지|보려\S*|내일|오늘|오전까지|오후까지|선에서|받고|받을게\S*|하고요|넣어\S*|고장|나서|교체\S*|거요|한\s*번만|식당인데요|알아서|하신대요|열린대요|들어가고요|이요|있으면|그걸|그냥|데요|좀요|\S*오픈하는|지난번에|전에)(?=\s|$|[|])/g;
const TAIL = /(?:으로|로|은|는|이|가|을|를|도|만|요|에|의|이요|씩|짜리|이고|고)$/;
const LETTER = { 에이: 'a', 비: 'b', 씨: 'c', 디: 'd', 이: 'e', 에프: 'f', 지: 'g', 에이치: 'h', 제이: 'j', 케이: 'k', 엘: 'l', 엠: 'm', 엔: 'n', 피: 'p', 큐: 'q', 알: 'r', 에스: 's', 티: 't', 유: 'u', 브이: 'v', 더블유: 'w', 엑스: 'x', 와이: 'y', 제트: 'z', 지트: 'z' };
const LET = Object.keys(LETTER).sort((a, b) => b.length - a.length).join('|');
/** 말로 부른 모델: "구삼공" → 930, "케이 오공일" → k501, "이천오백 에스" → 2500s, "구천사백" → 9400 */
function models(s) {
  const dig = (x) => (/[십백천]/.test(x) ? String(number(x)) : [...x].map((c) => N1[c]).join(''));
  s = s.replace(new RegExp(`${B}((?:(?:${LET.replace('|이|', '|이(?![천백십])|')})\\s*)*?)((?:[공영일이삼사오육륙칠팔구]{3,}|[일이삼사오육칠팔구]?[천백][일이삼사오육칠팔구십백]*|\\d{3,}))((?:\\s*(?:${LET}))?)(?![가-힣a-z0-9]*(?:원|만|도(?![가-힣]*\\s*$)))(?=\\s|$|[|]|으로|로|은|는|도|이|을|를|중고|거치)`, 'g'), (m, a, d, z) => {
    const l = (x) => (x.match(new RegExp(LET, 'g')) || []).map((k) => LETTER[k]).join('');
    return ` ${l(a)}${/^\d/.test(d) ? d : dig(d)}${l(z)} `;
  });
  return s.replace(new RegExp(`${B}([일이삼사오육칠팔구]?십[일이삼사오육칠팔구]?|[일이삼사오육칠팔구])\\s*(인치|포트|구(?=\\s|$)|칸)`, 'g'), (_, a, u) => number(a) + u);
}

export function hear(text, items, words = []) {
  const idx = indexOf(items);
  let s = ' ' + String(text || '').toLowerCase().replace(/안녕하세요|이렇게\s*(?:둘|셋|넷|다섯)\S*/g, ' ').replace(/\S*(?:마트|카페|식당|편의점|매장|가게|분식집|고깃집|치킨집|빵집|슈퍼|정육점|음식점|계산대|주방|홀)\S*\s*(?:(?:하나|한\s*(?:군데|곳|대)|두\s*(?:군데|곳|대))\s*)?(?:새로\s*)?(?:오픈|하는데|차리|여는|여신|개업|갈\s*거|놓을|둘\s*거|들어갈)\S*/g, ' ')
    .replace(/(\d[\d.]*|[이삼사오육칠팔구]\s*점\s*[일이삼사오육칠팔구])\s*에\s*([일이삼사오육칠팔구]|\d[\d.]*)\s*짜리/g, (_, a, b) => `${/^\d/.test(a) ? a : number(a.split('점')[0]) + '.' + number(a.split('점')[1])}*${/^\d/.test(b) ? b : number(b)} `)
    .replace(new RegExp(`((?:${LET})\\s*(?:${LET})\\s*)([일이삼사오육칠팔구]?[천백])\\s+(?=[일이삼사오육칠팔구십백천]+\\s*만)`, 'g'), '$1$2 | ')
    .replace(/\d{1,3}(?:,\d{3})+(?!\s*원|[\d,])/g, '$&원').replace(/(\d),(?=\d{3})/g, '$1').replace(/@\s*(\d{3,})(?!\d|\s*원)/g, '@ $1원').replace(/((?:단가|개당|대당)\S*\s*\d{4,})(?!\d|\s*원)/g, '$1원').replace(/(^|\s)[일이삼사오육칠팔구십백천만]+\s+아니\s+(?=[일이삼사오육칠팔구십백천]+만)/g, '$1')
    .replace(/([공영일이삼사오육칠팔구십]+)\s*점\s*([공영일이삼사오육칠팔구])(?=\s*(?:인치|곱하기|으로|엑스|\*|에))/g, (_, a, b) => number(a) + '.' + number(b)).replace(/(\d[\d.]*|[일이삼사오육칠팔구십]+)\s*곱하기\s*(\d[\d.]*|[일이삼사오육칠팔구십]+)/g, (_, a, b) => `${/^\d/.test(a) ? a : number(a)}*${/^\d/.test(b) ? b : number(b)}`).replace(/[\n;,·]|\.(?=\s|$)|\s\/\s|\s\+\s/g, ' | ').replace(/[“”"'!?~:]/g, ' ') + ' ';
  const times = /\S*(?:\s+\S+\s*군데\S*)?\s*(?:전부|모두|다)\s*(?:곱하기|x|×)\s*(\d|두|세|네)(?:\s*배)?/.exec(s); if (times) s = s.replace(times[0], ' ');
  const segs = []; const rest = []; let cur = null, wait = null, at = 0, broke = true, joined = false, all = false;
  const blank = () => ({ say: '', a: null, b: null, qty: null, each: false, price: null, unit: false, total: false, joined: false, mode: 0, held: null });
  const word = (t0, next) => {
    const t = models(t0.replace(FILL, ' ')).replace(FILL, ' ').trim(); if (!t || !/[가-힣a-z0-9]{1,}/.test(t)) return;
    const w = read(t), known = w.heads.length || w.quals.size || w.codes.length || w.used || w.fresh;
    if (!known && /^(?:은|는|이|가|을|를|도|만|요|에|로|으로|씩|이고|고|짜리|으로만|다|인데|이요|에요|예요)$/.test(t.replace(/\s/g, ''))) return;
    const which = /^(앞|먼저|첫|위)\S*\s*(?:거|것|건)?\S*$|^(뒤|나중|마지막|아래)\S*\s*(?:거|것|건)?\S*$/.exec(t); if (which && next && segs.length > 1) { cur = segs[segs.length - (which[1] ? 2 : 1)]; cur.mode = 1; broke = false; return; }
    if (!known && cur) {
      const toks = t.split(/\s+/).map((x) => x.replace(TAIL, '')).filter((x) => x.length > 1), hit = toks.some((x) => idx.some((i) => i.text.includes(x)));
      if (!toks.length) return;
      if (!hit && (!next || /(?:에|에서|한테|쪽만?)$/.test(t) || toks.every((x) => cur.say.replace(/\s/g, '').includes(x)))) { rest.push(t); return; }
      if (next !== 'qty' && cur.a.heads.length && (cur.qty != null || cur.price == null) && !(next === 'price' && cur.price != null) && search(cur.a, idx).hits.some((i) => toks.some((x) => i.text.includes(x)))) { cur.a.rest.push(...toks); cur.say += ' ' + t; broke = false; return; }
      if (toks.every((x) => cur.say.replace(/\s/g, '').includes(x))) return;
    }
    // "저울은 카스 CL5500 으로", "유선은 구만 원" — 앞에서 말한 줄을 다시 짚는다
    if (known && segs.length && next !== 'qty' && /(?:은|는)(?=\s|$)/.test(t0) && (w.quals.size || w.codes.length)) {
      const h = w.heads[w.heads.length - 1], k = [...segs].reverse().find((x) => x !== cur && x.price == null && (h ? x.a.heads[x.a.heads.length - 1] === h && !x.a.codes.length && [...x.a.quals].every((q) => w.quals.has(q)) : next === 'price' && [...w.quals].every((q) => x.a.quals.has(q))));
      if (k) { if (h) { k.a = w; k.say = t; } cur = k; broke = false; return; }
    }
    if (cur && cur.mode && known) {           // "아니" 뒤: 종류를 다시 말했으면 통째로, 아니면 말한 것만 바꾼다
      if (w.heads.length || w.codes.length) { const old = cur.a.heads[cur.a.heads.length - 1]; if (!w.heads.length) w.heads = cur.a.heads; if ((KIDS[w.heads[w.heads.length - 1]] || []).includes(old)) { w.heads = cur.a.heads; w.quals = new Set([...cur.a.quals, ...w.quals]); } cur.a = w; } else { for (const q of w.quals) { if (BRAND.has(q)) for (const o of [...cur.a.quals]) if (BRAND.has(o)) cur.a.quals.delete(o); cur.a.quals.add(q); } cur.a.used = w.used || (cur.a.used && !w.fresh); }
      cur.say = t0.trim(); cur.mode = 0; broke = false; return;
    }
    // 수량이나 값까지 말한 줄 뒤에 종류 없이 "전동으로 2500S", "현대 거" 처럼 덧붙이면 그 줄에 붙인다. 뒤에 수량이 또 오면 "8포트 두 개, 24포트 하나" 처럼 같은 종류의 새 줄이다
    if (cur && known && !w.heads.length && !(w.codes.length && cur.a.codes.length) && (cur.qty != null || cur.price != null) && next !== 'qty' && !(next === 'price' && cur.price != null)) { for (const q of w.quals) cur.a.quals.add(q); cur.a.codes.push(...w.codes); cur.a.used = cur.a.used || w.used; cur.say += ' ' + t; broke = false; return; }
    const own = !w.heads.length && !w.codes.length && next === 'qty' ? idx.filter((i) => w.raw.length && i.text.includes(w.raw[w.raw.length - 1])) : [];
    if (own.length && own.length < 9) { w.quals = new Set(); w.rest = [...w.raw]; }
    else if (cur && known && !w.heads.length && (w.quals.size || w.codes.length) && !w.codes.length && cur.a.heads.length && (broke || cur.qty != null)) w.heads = [...cur.a.heads];
    // "충전기는 이만 오천 원" — 앞에 나온 것의 값이나 수량을 다시 말한 것
    if (known && w.heads.length && next && /(?:은|는|이|가|만)\s*$/.test(t0)) { const k = segs.find((x) => x.a.heads[x.a.heads.length - 1] === w.heads[w.heads.length - 1] && [...w.quals].every((q) => x.a.quals.has(q)) && w.codes.every((c) => x.a.codes.includes(c)) && (!LOOSE.has(w.heads[w.heads.length - 1]) || w.words.some((y) => x.a.words.includes(y))) && (next === 'price' || x.qty == null)); if (k && k !== cur || (k && next === 'price')) { cur = k; cur.mode = 1; cur.redo = true; broke = false; return; } }
    if (cur && known && broke && cur.qty == null && cur.price == null && !joined && w.heads.length === 1 && w.heads[0] === cur.a.heads[cur.a.heads.length - 1] && [...cur.a.quals].every((q) => w.quals.has(q)) && !cur.a.codes.length) { cur.a = w; cur.say += ' ' + t; broke = false; return; }
    if (!cur || broke || cur.qty != null || cur.price != null) { const j = broke && joined; cur = blank(); cur.joined = j; segs.push(cur); if (wait) { Object.assign(cur, wait); wait = null; } cur.a = w; cur.say = t; } else {
      const keep = cur.a; cur.say += ' ' + t; const n = read(cur.say); n.used = n.used || keep.used; cur.a = n;
    }
    broke = false; joined = false;
  };
  for (const m of [...s.matchAll(EVENTS), null]) {
    const g = m ? m.groups : {}; word(s.slice(at, m ? m.index : undefined), g.qty || g.bare ? 'qty' : g.free ? 'price' : g.price || g.unit || g.unit2 || g.total ? 'price' : ''); if (!m) break; at = m.index + m[0].length;
    if (g.cut) { if (cur && cur.a && !cur.mode) { broke = true; joined = !/^[|]$/.test(g.cut); } } else if (g.fix) { if (cur) cur.mode = 1; } else if (g.cancel) {
      if (!cur) continue; const h = cur.a.heads[cur.a.heads.length - 1], bare = cur.qty == null && cur.price == null;
      if (bare) { const i = segs.slice(0, -1).map((x) => (h ? x.a.heads[x.a.heads.length - 1] === h : cur.a.rest.length && cur.a.rest.every((y) => x.a.rest.some((z) => z.replace(TAIL, '') === y.replace(TAIL, '')))) && [...cur.a.quals].every((q) => x.a.quals.has(q)) && cur.a.codes.every((c) => x.a.codes.includes(c))).lastIndexOf(true); if (i >= 0) segs.splice(i, 1); }
      const at_ = segs.indexOf(cur); if (cur.joined && at_ > 0 && segs[at_ - 1].qty == null && segs[at_ - 1].price == null) segs.splice(at_ - 1, 1);
      segs.splice(segs.indexOf(cur), 1); cur = segs[segs.length - 1] || null; broke = true;
    } else if (g.unit2) { if (cur) { cur.unit = true; if (/다\s*$/.test(m[0])) cur.both = /두|둘/.test(m[0]) ? 2 : 3; } } else if (g.total && !cur) { all = true; } else if (g.unit || g.total) { if (cur) { cur.unit = !!g.unit; cur.all = /^\s*(?:전부|모두|다)\s/.test(m[0]); cur.total = !!g.total; if (/각각/.test(m[0])) { cur.each = true; cur.eachP = cur.price == null; } } } else if (g.price) {
      const v = number(m[0].replace(/짜리/, '')); if (!v) continue; if (all) { all = false; rest.push(`모두 합쳐 ${v.toLocaleString('ko-KR')}원`); continue; }
      if (g.for) wait = { price: v }; else if (cur && (cur.price == null || cur.mode)) { cur.price = v; cur.mode = 0; } else if (cur) cur.price = v; else wait = { price: v };
    } else if (g.part) { const k = /^\d/.test(g.pn) ? Number(g.pn) : NATIVE[g.pn]; if (cur && cur.qty > k) { cur.qty -= k; cur = { ...cur, a: { ...cur.a, used: g.pw === '중고', quals: new Set(cur.a.quals) }, qty: k, price: null, joined: false, mode: 0 }; segs.push(cur); broke = false; } } else if (g.man) { if (cur && cur.price == null) { cur.price = number(g.man) * 1e4; cur.short = true; } } else if (g.bare) { if (cur && cur.qty == null) cur.qty = Number(g.bare); } else if (g.free) { if (cur) { cur.price = 0; cur.mode = 0; } } else if (g.qty) {
      const raw = (g.n || g.n2).replace(/\s/g, ''), two = /^(한두|두세|서너|두서너|너댓|네댓)$/.exec(raw), v = /^\d/.test(raw) ? Number(raw) : NATIVE[raw] || (two ? { 한두: 1, 두세: 2 }[raw] || 3 : number(raw));
      if (!v) continue;
      const lead = /^\s*(?:은|는)\s+(?=[가-힣a-z])/.exec(s.slice(at)); if (lead && !(cur && cur.qty == null && !broke)) { wait = { qty: v }; broke = true; cur = cur && cur.qty == null ? cur : null; continue; }
      if (!cur) { wait = { ...(wait || {}), qty: v }; continue; }
      if (cur.qty != null && !cur.mode && cur.total && !/씩\s*해서\s*$/.test(s.slice(0, m.index))) continue;      // "두 개 해서"
      cur.qty = v; cur.vague = !!two; cur.each = cur.each || !!g.each || /^\s*씩/.test(s.slice(at)); cur.mode = 0;
    }
  }
  for (let i = segs.length - 1; i > 0; i--) if (segs[i].all) for (let j = i - 1; j >= 0 && segs[j].price == null; j--) { segs[j].price = segs[i].price; segs[j].unit = true; }
  for (let i = segs.length - 1; i > 0; i--) { const n = segs[i].both || (segs[i].eachP && segs[i].joined ? 2 : 0); for (let j = i - 1; j > i - n && j >= 0; j--) if (segs[j].price == null) { segs[j].price = segs[i].price; segs[j].unit = true; } }
  // "포스랑 키오스크 두 대씩" → 앞의 것도 두 대
  for (let i = segs.length - 1; i > 0; i--) if (segs[i].each && segs[i].joined && segs[i - 1].qty == null) { segs[i - 1].qty = segs[i].qty; segs[i - 1].each = true; }

  if (times) segs.forEach((x) => { x.qty = (x.qty || 1) * (NATIVE[times[1]] || Number(times[1])); });
  const lines = [];
  const push = (seg, w) => {
    if (seg.short) seg.note = `${(seg.price / 1e4).toLocaleString('ko-KR')}만 원으로 들었어요`; else if (seg.total && segs.length > 2) seg.note = '"다 해서"를 이 줄의 값으로 보았어요';
    const total = seg.total && !seg.unit && seg.price, q = seg.qty || 1, line = { say: seg.say, qty: q, qtySaid: seg.qty != null, price: seg.price, notes: seg.note ? [seg.note] : [] };
    if (total) { if (seg.price % q) { line.price = null; line.notes.push(`모두 ${seg.price.toLocaleString('ko-KR')}원이라고 하셨는데 나누어떨어지지 않아요`); } else line.price = seg.price / q; }
    if (!line.qtySaid) line.notes.push('수량을 말하지 않아 1로 두었어요'); if (seg.vague) line.notes.push('수량을 확인해 주세요');
    const left = w.rest.map((x) => x.replace(TAIL, '')).filter((x) => x.length > 1); 
    if (w.heads.length === 1 && w.heads[0] === '포스' && !w.codes.length && [...w.quals].every((x) => x === '세트') && !w.words.some((x) => /조립|데스크탑|요식업|계산대/.test(x))) { rest.push(...left); lines.push({ ...line, kit: true, used: w.used, state: 'kit', cands: [], key: '포스' }); return; }
    const f = settle(w, idx, words); if (f.state !== 'none') rest.push(...left); if (f.note) line.notes.push(f.note);
    lines.push({ ...line, ...f, used: w.used, w });
  };
  for (const seg of segs) {
    const w = seg.a, known = w.heads.length || w.codes.length || w.quals.size;
    if (!known) { if (seg.qty != null || seg.price != null) { const n = seg.say.replace(TAIL, ''); push(seg, w); } else rest.push(seg.say); continue; }
    if (!w.heads.length && !w.codes.length && seg.qty == null && seg.price == null) { rest.push(seg.say); continue; }
    // "키오스크 고정스캐너 하나" 처럼 종류를 이어 말했는데 그런 상품이 없으면 따로따로
    if (w.heads.length > 1 && search(w, idx).off.length) {
      const last = w.heads[w.heads.length - 1], bits = w.heads.map((h) => ({ ...read(h), heads: [h] })); bits[bits.length - 1] = { ...w, heads: [last] };
      if (!EXTRA.has(last) && search(bits[bits.length - 1], idx).hits.length) { bits.slice(0, -1).filter((b) => b.heads[0] !== last).forEach((b) => push({ ...blank(), say: b.heads[0], qty: seg.each ? seg.qty : null }, { ...b, rest: [] })); push(seg, bits[bits.length - 1]); continue; }
    }
    push(seg, w);
  }
  return { lines, rest: [...new Set(rest)] };
}

/** 종류와 신품·중고로 고를 수 있는 상품 (구성표의 한 줄) */
export function choices(say, used, items, words = []) { const w = read(say); w.used = !!used; w.rest = []; return settle(w, indexOf(items), words); }

/**
 * 포스 n대 구성 (2026-12-24): 예전 견적서에서 포스 n대 매장에 들어간 장비를 빠짐없이, 수량은 그 규모에서 가장 흔한 수로 깐다. 필요 없는 것은 수량을 0으로 바꾸면 견적서에서 빠진다.
 * 포스 한 세트 = 포스, 포스 키보드, 써멀 프린터, 듀얼 모니터, 핸디 스캐너. 예전 견적서처럼 키보드, 프린터, 17인치 듀얼 모니터는 포스 값에 들어 있어서 '세트에 포함'(INCLUDED)으로 깐다.
 * 나머지 장비는 수량 0 으로 깔아 두고, 0 인 줄은 견적서에 나가지 않는다. 수량은 모두 직원이 바꿀 수 있다.
 */
const COUNT = {
  포스: (n) => n, '포스 키보드': (n) => n, '영수증 프린터': (n) => n, 서버: () => 1, '사무실 PC': (n) => Math.max(1, n - 1), '사무실 모니터': (n) => Math.max(1, n - 1) + 1, '윈도우 라이선스': (n) => n + 1 + Math.max(1, n - 1),
  '듀얼 모니터': (n) => n, '360도 스캐너': (n) => n, '핸드 스캐너': (n) => n + 1, '라벨 프린터': (n) => (n > 8 ? 3 : n > 3 ? 2 : 1), '핸디 터미널': (n) => Math.ceil(n / 2), 저울: (n) => n + 1,
  '포스 다이': (n) => n, '키보드 다이': (n) => n, 돈통: (n) => n, '돈통 내피': (n) => n, 공유기: () => 1, 허브: (n) => (n > 3 ? 3 : 1), 프라이스텍: (n) => (n > 6 ? 50 : 20), 바코드용지: () => 20, '저울 라벨지': () => 4,
  설치비: (n) => n + 1, '포스 프로그램 사용료': (n) => n, '서버 프로그램 사용료': () => 1, '네트워크 서비스': () => 1,
};
/** 구성표의 장비 전부, 묶음별로. 예전 견적서, work 작업 등록의 투입 장비, 이카운트 품목 분류를 모아 만들었다. 장비를 더할 때는 여기에 이름만 넣으면 된다 */
export const KIT_GROUPS = [
  ['계산대 포스 세트', ['포스', '포스 키보드', '영수증 프린터', '듀얼 모니터', '클라이언트', '일체형 포스', '키오스크', '셀프 계산대', '금전등록기']],
  ['컴퓨터', ['서버', '사무실 PC', '사무실 모니터', '윈도우 라이선스', '노트북', '모니터', '사무실 프린터', '키보드와 마우스', '그래픽 카드', '확장 카드', '무정전 전원장치']],
  ['스캐너', ['360도 스캐너', '핸드 스캐너', '무선 핸드 스캐너', '180도 스캐너']],
  ['프린터', ['라벨 프린터', '주방 프린터']],
  ['카드 결제', ['카드 체크기', '이동단말기', '사인패드', '멀티패드', '카드 리더기']],
  ['매장 장비', ['핸디 터미널', '핸디 터미널 거치대', '저울', '랩 포장기', '지폐계수기', '동전계수기', '출퇴근기록기', 'CCTV 카메라', '녹화기']],
  ['계산대', ['포스 다이', '키보드 다이', '돈통', '돈통 내피', '포스다이 차단줄', '포스다이 번호등']],
  ['네트워크', ['공유기', '허브', '멀티탭', '랜 공사']],
  ['용지', ['프라이스텍', '바코드용지', '저울 라벨지', '포스용지']],
  ['설치와 작업', ['설치비', '포스 프로그램', '교육과 오픈 지원', '운반비', '재고조사 비용']],
  ['매달 내는 사용료', ['포스 프로그램 사용료', '서버 프로그램 사용료', '네트워크 서비스', '데이터 백업']],
];
/** 따로 견적하거나 업체에 직접 결제하기도 하는 묶음 */
export const APART = { 계산대: KIT_GROUPS.find(([g]) => g === '계산대')[1], 저울: ['저울', '저울 라벨지'] };
/** 값이 포스 한 줄에 들어 있는 장비 */
export const INCLUDED = new Set(['포스 키보드', '영수증 프린터', '듀얼 모니터']);
export const MONTHLY = new Set(KIT_GROUPS[KIT_GROUPS.length - 1][1]);
export const KIT = KIT_GROUPS.flatMap(([, l]) => l).map((k) => [k, COUNT[k] || (() => 0)]);
/** 상품을 고르지 않아도 이름이 정해지는 줄. 값만 적으면 된다 */
export const JOBS = new Set(['랜 공사', '포스 프로그램', '설치비', '교육과 오픈 지원', '운반비', '재고조사 비용', ...MONTHLY]);
const slots = KIT.filter(([k]) => !JOBS.has(k) || k === '설치비').map(([kind]) => ({ kind, w: read(kind) }));
/** 말한 장비가 구성표의 어느 줄인가 ("스캐너"처럼 넓게 말하면 세트에 든 핸드 스캐너 줄). 없으면 '' */
export function slotOf(w) {
  if (!w || !w.heads.length) return ''; const h = w.heads[w.heads.length - 1], fit = slots.filter((s) => s.w.heads[s.w.heads.length - 1] === h && [...s.w.quals].every((q) => w.quals.has(q)));
  const wide = { 스캐너: '핸드 스캐너', 프린터: '영수증 프린터' }[h];
  const said = (s) => (w.words.includes(s.kind.replace(/\s/g, '')) ? 1 : 0), plain_ = (s) => (s.w.words.length && s.w.words.every((x) => w.words.includes(x)) ? 1 : 0);
  const l = h === '부속' ? fit.filter((s) => s.w.words.some((x) => x !== '포스다이' && w.words.includes(x))) : fit;   // 차단줄과 번호등처럼 묶음 이름만 같은 것은 말까지 같아야 한다
  return l.length ? l.sort((a, b) => b.w.quals.size - a.w.quals.size || said(b) - said(a) || plain_(b) - plain_(a))[0].kind : wide || '';
}
/**
 * 글에서 받는 매장을 찾는다 → { store } 등록 매장 | { name } 목록에 없는 매장(말한 이름 그대로) | null
 * rest = 장비로 읽지 않은 말. "별빛마트 바다점"인데 목록에 "별빛마트 하늘점"만 있으면 하늘점으로 바꾸지 않고 말한 이름을 쓴다
 */
const PLACE = /(?:마트|슈퍼|식당|분식|카페|편의점|상회|유통|푸드|정육점?|약국|빵집|베이커리|치킨|반점|김밥|식자재|[가-힣]{2,}점)$/, NOT_PLACE = /^(?:가맹점|할인점|편의점|음식점|정육점|거래처|매장|시점|지점|본점|신규점|전문점|대리점|판매점)$/, PLAIN = /^(?:식자재|할인|대형|중형|소형)?(?:마트|슈퍼|식당|분식|카페|반점|김밥|유통|푸드|상회|치킨|약국|빵집|식자재)$/;
export function placeOf(text, rest, searchStores) {
  const bare = (w) => (w.length > 2 ? w.replace(/(?:에서|에게|이요|인데요?|이에요|예요|으로|에|은|는|로|의)$/, '') : w), flat = (s) => String(s || '').replace(/\s/g, ''), left = new Set(rest.map((w) => flat(bare(w))));
  const ws = String(text).split(/[\s,]+/).filter(Boolean).map(bare), gear = (w) => { const r = read(w); return !!(r.heads.length || r.codes.length); }, free = (w) => !!w && (left.has(flat(w)) || !gear(w)), branch = (i) => (free(ws[i + 1]) && /[가-힣]점$/.test(ws[i + 1]) && !/^(?:가맹|거래|매)점$/.test(ws[i + 1]) ? ws[i + 1] : '');
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]; if (w.length < 3) continue;
    const hit = searchStores(w).filter((s) => flat(s.name).includes(flat(w))), more = branch(i), both = more && hit.filter((s) => flat(s.name).includes(flat(more)));
    if (hit.length && more) return both.length === 1 ? { store: both[0] } : both.length ? null : { name: `${w} ${more}` };
    if (hit.length === 1) return { store: hit[0] };
  }
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]; if (!free(w) || !PLACE.test(w) || NOT_PLACE.test(w) || searchStores(w).some((s) => flat(s.name).includes(flat(w)))) continue;   // 등록 매장 여럿과 맞으면 고르지 않고 비워 둔다
    const front = PLAIN.test(w) ? (free(ws[i - 1]) ? ws[i - 1] + ' ' : null) : ''; if (front === null) continue;
    return { name: [front + w, branch(i)].filter(Boolean).join(' ') };
  }
  return null;
}
/** 상품 이름에서 창고용 표시를 뺀 이름: "신)GNTM)포스(GNM220110001)" → "포스" */
export const tidy = (s) => String(s).replace(/\(\s*GN[MT]+\d*\s*\)/gi, '').replace(/^\s*(?:신\)|GN[MT]+\)|우\)|도\)|존\))+/gi, '').trim() || String(s);
