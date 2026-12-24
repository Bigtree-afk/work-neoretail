/**
 * 📑 밴 제안서 — 화면과 서버가 함께 쓰는 모양과 규칙 (2026-12-24)
 *
 * ⚠ 이 저장소는 공개다. 단가·지원금·매장 수 같은 숫자, 회사 등록 정보, 예전 고객 조건을 여기에 적지 않는다.
 *   자주 쓰는 숫자는 관리자가 화면에서 "이 양식의 기본값으로 저장" 하면 DB(proposal_defaults)에 남는다.
 */
export const COMPANIES = ['주식회사 네오솔루션', '주식회사 인토시스', '인토시스'];

export const FORMATS = [
  { key: 'one', name: '한 장 제안서', hint: '매장 한 곳. 조건만 간단히 보낼 때' },
  { key: 'open', name: '새 매장 오픈', hint: 'POS와 밴을 함께 제안할 때' },
  { key: 'switch', name: '밴 교체·재계약', hint: '지금 쓰는 밴을 바꾸거나 다시 계약할 때' },
  { key: 'group', name: '여러 매장 그룹', hint: '매장이 여러 곳인 본부에 제안할 때' },
];
export const formatOf = (k) => FORMATS.find((f) => f.key === k) || FORMATS[0];

export const PAYS = [
  { key: 'post', name: '매월 지급', hint: '승인 건수만큼 매달 지급 (후불)' },
  { key: 'pre', name: '먼저 지급', hint: '영업지원금을 계약 때 지급 (선지급)' },
  { key: 'talk', name: '협의', hint: '금액은 만나서 정할 때' },
];
export const VATS = ['', 'VAT 포함', 'VAT 별도'];
export const BASES = ['', '총 승인 건수 약정', '건당 차감', '기간 약정'];     // 선지급 정산 방식
export const HOWS = ['', '무상 지원', '구매', '협의'];
export const STATES = ['', '운영 중', '오픈 예정'];

/** 눌러서 넣는 문구. 약속이 되는 내용이라 처음에는 하나도 들어 있지 않다. 자세한 말은 직원이 적는다. */
export const SUPPORT_CHIPS = ['원격 장애 지원', '방문 수리', '영수증 용지 지원', '장비 사용 지원', '승인 건수 자료 제공', '카드사 가맹 신청 대행', '직원 사용 교육', '본부 매출 조회', '전담 담당자'];
export const EQUIP_CHIPS = ['POS', '카드단말기', '서명패드', '영수증 프린터', '스캐너', '금전함', '저울', '라벨 프린터', '핸디터미널', '가격표시기', '키오스크', '업무용 PC'];
export const STEP_CHIPS = {
  one: ['조건 협의', '계약', '카드사 가맹 신청', '장비 설치', '사용 시작'],
  open: ['조건 협의', '계약', '카드사 가맹 신청', '장비 설치와 교육', '매장 오픈'],
  switch: ['조건 협의', '계약', '지금 장비 확인', '장비 교체', '새 조건 시작'],
  group: ['본부와 조건 협의', '계약', '매장별 설치 일정 확정', '매장별 설치', '본부 확인'],
};

const EMPTY = {
  type: 'one', company: COMPANIES[0], to: '', person: '', addr: '', title: '', lead: '', closing: '', about: '', date: '', until: '',
  size: '', openOn: '', pos: '', tickets: '',
  pay: 'post', vat: '', months: '',
  rate: '', monthly: '', payday: '',
  support: '', paywhen: '', base: '', total: '', deduct: '',
  minTicket: '', under: '', except: '',
  supports: [], equips: [], stores: [], steps: [],
  staff: '', phone: '',
};
export const blank = (type = 'one') => ({ ...structuredClone(EMPTY), type, steps: (STEP_CHIPS[type] || []).map((what) => ({ when: '', what, note: '' })) });

/* ── 숫자와 날짜 ── */
export const digits = (v, n = 12) => String(v == null ? '' : v).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, n);
export const comma = (v) => digits(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** 40000000 → "4,000만 원", 1500000000 → "15억 원", 12345678 → "1,234만 5,678원" */
export function won(v) {
  const n = Number(digits(v)); if (!n) return '';
  const eok = Math.floor(n / 1e8), man = Math.floor((n % 1e8) / 1e4), rest = n % 1e4, out = [];
  if (eok) out.push(comma(eok) + '억'); if (man) out.push(comma(man) + '만'); if (rest) out.push(comma(rest));
  return out.join(' ') + (rest ? '원' : ' 원');
}
export const kstToday = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const koDate = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? `${m[1]}년 ${+m[2]}월 ${+m[3]}일` : ''; };
export const realDate = (d) => { const t = /^\d{4}-\d\d-\d\d$/.test(d) ? Date.parse(d + 'T00:00:00Z') : NaN; return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
export const KEEP_DAYS = 15;    // 견적서와 같은 유효기간 기본값

/* ── 서버와 화면이 똑같이 다듬는다: 아는 칸만 남기고 길이를 자른다 ── */
const line = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, n);
const para = (v, n) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const rows = (v, n, f, key) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => f(x || {})).filter((x) => x[key]);
export function clean(p) {
  p = p && typeof p === 'object' ? p : {};
  const day = (v) => (realDate(String(v || '')) ? v : '');
  return {
    type: formatOf(p.type).key, company: pick(p.company, COMPANIES, COMPANIES[0]),
    to: line(p.to, 40), person: line(p.person, 30), addr: line(p.addr, 80),
    title: line(p.title, 50), lead: para(p.lead, 400), closing: para(p.closing, 500), about: para(p.about, 300),
    date: day(p.date), until: day(p.until),
    size: digits(p.size, 6), openOn: line(p.openOn, 20), pos: digits(p.pos, 3), tickets: digits(p.tickets, 9),
    pay: pick(p.pay, PAYS.map((x) => x.key), 'talk'), vat: pick(p.vat, VATS, ''), months: digits(p.months, 3),
    rate: digits(p.rate, 5), monthly: digits(p.monthly, 8), payday: line(p.payday, 30),
    support: digits(p.support), paywhen: line(p.paywhen, 60), base: pick(p.base, BASES, ''), total: digits(p.total, 10), deduct: digits(p.deduct, 5),
    minTicket: digits(p.minTicket, 7), under: digits(p.under, 7), except: line(p.except, 60),
    supports: rows(p.supports, 12, (x) => ({ name: line(x.name, 30), note: line(x.note, 80) }), 'name'),
    equips: rows(p.equips, 24, (x) => ({ name: line(x.name, 30), qty: digits(x.qty, 4), how: pick(x.how, HOWS, ''), note: line(x.note, 40) }), 'name'),
    stores: rows(p.stores, 60, (x) => ({ name: line(x.name, 30), area: line(x.area, 20), state: pick(x.state, STATES, ''), note: line(x.note, 30) }), 'name'),
    steps: rows(p.steps, 10, (x) => ({ when: line(x.when, 20), what: line(x.what, 30), note: line(x.note, 60) }), 'what'),
    staff: line(p.staff, 20), phone: line(p.phone, 20).replace(/[^\d+\-() ]/g, ''),
  };
}
/** 보내기 전에 꼭 있어야 하는 것 */
export function missing(p) {
  const m = [];
  if (!p.to) m.push(p.type === 'group' ? '그룹 이름' : '매장 이름');
  if (p.pay === 'post' && !p.rate) m.push('건당 지급액');
  if (p.pay === 'pre' && !p.support) m.push('영업지원금');
  if (p.pay !== 'talk' && !p.vat) m.push('VAT 포함 또는 별도');
  if (!p.until) m.push('유효기간');
  if (!p.staff || !p.phone) m.push('담당자 이름과 전화번호');
  return m;
}
/** 기본값으로 남길 칸 — 받는 곳, 날짜, 담당자처럼 제안서마다 다른 것은 뺀다 */
const PER_ONE = ['type', 'to', 'person', 'addr', 'date', 'until', 'size', 'openOn', 'pos', 'tickets', 'monthly', 'stores', 'staff', 'phone'];
export function asDefaults(p) { const d = clean(p); for (const k of PER_ONE) delete d[k]; return d; }

export const defTitle = (p) => ({ one: 'VAN 서비스 제안서', open: 'POS와 VAN\n도입 제안서', switch: 'VAN 서비스\n새 조건 제안서', group: 'VAN 서비스\n통합 제안서' }[p.type]);
export const defLead = (p) => {
  const to = p.to || (p.type === 'group' ? '귀사' : '매장'), c = p.company.replace(/^주식회사 /, '');
  return {
    one: `${to}의 카드 승인서비스 조건을 한 장으로 정리해 드립니다.`,
    open: `${to}의 오픈 준비에 필요한 계산 장비와 카드 승인서비스를 ${c}에서 함께 준비하겠습니다.`,
    switch: `${to}의 카드 승인서비스를 새 조건으로 제안드립니다.`,
    group: `${to}의 여러 매장을 하나의 조건과 하나의 창구로 묶는 카드 승인서비스를 제안드립니다.`,
  }[p.type];
};
export const defClosing = (p) => `검토해 보시고 궁금한 점이나 바꾸고 싶은 조건이 있으면 편하게 연락 주세요. 세부 조건은 협의해서 정하고, 계약서에 적힌 내용이 최종 조건이 됩니다.`;
