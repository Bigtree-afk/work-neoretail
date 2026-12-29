/**
 * 📑 견적서의 섹션과 줄 (2026-12-29 대표 요청: 사무실 PC, 포스 장비, 소모품, 전자저울, 계산대, 프로그램을 나눠서 엑셀 표처럼)
 * 직원 화면의 표, 고객 견적서의 소계, 포스 n대 구성, 말로 넣기가 모두 이 표 하나를 쓴다. 장비를 더할 때는 여기에 한 줄만 넣으면 된다.
 *
 *   k 줄 이름(견적에 kind 로 저장) · t 화면에 보일 이름 · g 섹션 안의 작은 묶음 · n 포스 n대일 때 수량
 *   more 평소에는 숨기고 '품목 더하기'에서 고르는 줄 · cat/re/not 세부 품목으로 보여 줄 상품(분류, 이름, 뺄 이름)
 *   as 견적서에 적을 이름 · base 값을 함께 쓰는 옛 줄 이름 (관리자가 적어 둔 단가를 찾을 때) · sw 프로그램 회사
 * 가격은 적지 않는다 (공개 저장소). 단가는 D1 quote_settings 의 guide 와 상품 목록에서 온다.
 */
const one = () => 1, each = (n) => n, office = (n) => Math.max(1, n - 1);
export const SECTIONS = [
  { key: 'office', name: '사무실 컴퓨터', rows: [
    { k: '서버', t: '서버 PC', n: one }, { k: '사무실 PC', n: office }, { k: '사무실 모니터', t: '모니터', n: (n) => office(n) + 1 }, { k: '윈도우 라이선스', n: (n) => office(n) + 1 },
    ...['노트북', '모니터', '사무실 프린터', '키보드와 마우스', '그래픽 카드', '확장 카드', '무정전 전원장치'].map((k) => ({ k, more: true }))] },
  { key: 'pos', name: '포스 장비', rows: [
    { k: '포스', t: '포스 본체와 모니터', g: '포스 한 세트', n: each }, { k: '듀얼 모니터', g: '포스 한 세트', n: each }, { k: '영수증 프린터', g: '포스 한 세트', n: each, cat: '프린터', re: /영수/ }, { k: '포스 키보드', g: '포스 한 세트', n: each },
    { k: '포스 윈도우 라이선스', t: '윈도우 라이선스', g: '라이선스', base: '윈도우 라이선스', n: each },
    { k: '360도 스캐너', g: '스캐너', n: each, cat: '스캐너', re: /고정/ }, { k: '180도 스캐너', g: '스캐너', cat: '스캐너', re: /고정/ }, { k: '핸드 스캐너', g: '스캐너', n: (n) => n + 1, cat: '스캐너', re: /핸드/, not: /무선|블루투스|고정/ },
    { k: '라벨 프린터', g: '프린터와 핸디 터미널', n: (n) => (n > 8 ? 3 : n > 3 ? 2 : 1), cat: '프린터', re: /라벨|바코드/ }, { k: '핸디 터미널', g: '프린터와 핸디 터미널', n: (n) => Math.ceil(n / 2), cat: '핸디터미널', re: /./, not: /거치대/ },
    { k: '무선 핸드 스캐너', more: true, cat: '스캐너', re: /무선|블루투스/ }, ...['핸디 터미널 거치대', '주방 프린터', '일체형 포스', '클라이언트', '키오스크', '셀프 계산대', '금전등록기', '카드 체크기', '이동단말기', '사인패드', '멀티패드', '카드 리더기'].map((k) => ({ k, more: true }))] },
  { key: 'paper', name: '소모품', rows: [
    { k: '바코드용지', t: '가격 라벨', n: () => 20, cat: '용지·소모품', re: /바코드용지|스티커/ }, { k: '프라이스텍', t: '프라이스텍 (플라스틱 라벨)', n: (n) => (n > 6 ? 50 : 20), cat: '용지·소모품', re: /프라이스텍/ }, { k: '포스용지', cat: '용지·소모품', re: /포스용지/ }] },
  { key: 'scale', name: '전자저울', rows: [
    { k: '정육 저울', t: '정육용 저울', as: '전자저울 (정육용)', g: '저울', base: '저울', n: one, cat: '전자저울', re: /./ }, { k: '청과 저울', t: '야채·청과용 저울', as: '전자저울 (야채·청과용)', g: '저울', base: '저울', n: each, cat: '전자저울', re: /./ },
    { k: '생선 저울', t: '생선용 저울', as: '전자저울 (생선용)', g: '저울', base: '저울', cat: '전자저울', re: /./ },
    { k: '정육 저울 라벨지', t: '정육 라벨 (빨강)', as: '저울 라벨지 (정육, 빨강)', g: '저울 라벨', base: '저울 라벨지', n: () => 2, cat: '용지·소모품', re: /저울라벨.*정육/ }, { k: '청과 저울 라벨지', t: '야채·청과 라벨 (녹색)', as: '저울 라벨지 (야채·청과, 녹색)', g: '저울 라벨', base: '저울 라벨지', n: () => 2, cat: '용지·소모품', re: /저울라벨.*청과/ },
    { k: '생선 저울 라벨지', t: '생선 라벨 (파랑)', as: '저울 라벨지 (생선, 파랑)', g: '저울 라벨', base: '저울 라벨지', cat: '용지·소모품', re: /저울라벨.*생선/ }] },
  { key: 'desk', name: '계산대', rows: [
    { k: '포스 다이', t: '전동 계산대', as: '계산대 (전동)', g: '계산대', n: each, cat: '포스다이', re: /전동/, not: /무전동|키보드/ }, { k: '무전동 포스 다이', t: '무전동 계산대', as: '계산대 (무전동)', g: '계산대', cat: '포스다이', re: /무전동/ },
    { k: '키보드 다이', g: '부속', n: each, cat: '포스다이', re: /키보드/ }, { k: '돈통', g: '부속', n: each, cat: '금전함', re: /./, not: /내피/ }, { k: '돈통 내피', t: '돈통 내피 (여분)', g: '부속', n: each }, { k: '포스다이 차단줄', t: '차단줄', g: '부속' }, { k: '포스다이 번호등', t: '번호등', g: '부속' }] },
  { key: 'etc', name: '네트워크와 설치', rows: [
    { k: '공유기', n: one, cat: '네트워크', re: /공유기/ }, { k: '허브', n: (n) => (n > 3 ? 3 : 1), cat: '네트워크', re: /허브/ }, { k: '설치비', t: '프로그램 인증과 설치', n: (n) => n + 1, job: true },
    ...['랜 공사', '포스 프로그램', '교육과 오픈 지원', '운반비', '재고조사 비용'].map((k) => ({ k, more: true, job: true })), ...['멀티탭', '랩 포장기', '지폐계수기', '동전계수기', '출퇴근기록기', 'CCTV 카메라', '녹화기'].map((k) => ({ k, more: true }))] },
  { key: 'soft', name: '프로그램 사용료', month: true, rows: [
    { k: '투게더 MGR', t: 'MGR (관리 프로그램)', as: '투게더 MGR (관리 프로그램)', sw: '투게더', base: '서버 프로그램 사용료', n: one, job: true }, { k: '투게더 OPR', t: 'OPR (포스 프로그램)', as: '투게더 OPR (포스 프로그램)', sw: '투게더', base: '포스 프로그램 사용료', n: each, job: true }, { k: '투게더 가격 비교', t: '가격 비교', as: '투게더 가격 비교', sw: '투게더', base: '네트워크 서비스', n: one, job: true },
    { k: '토마토 포스', t: '포스 프로그램', as: '토마토포스 포스 프로그램', sw: '토마토포스', base: '포스 프로그램 사용료', job: true }, { k: '토마토 관리', t: '관리 프로그램 (서버)', as: '토마토포스 관리 프로그램', sw: '토마토포스', job: true },
    { k: '데이터 백업', more: true, job: true }] },
];
export const SOFTS = ['투게더', '토마토포스'];
const ROWS = new Map(SECTIONS.flatMap((s, i) => s.rows.map((r) => [r.k, { ...r, i, month: !!s.month }])));
export const rowOf = (kind) => ROWS.get(kind) || null;
/** 직접 적은 줄은 kind 에 섹션 이름을 적어 두어, 이름이 무엇이든 넣은 섹션에 남는다 */
export const secOf = (kind) => SECTIONS.findIndex((s) => s.name === kind);
export const labelOf = (kind) => { const r = rowOf(kind); return (r && r.t) || kind; };

/** 예전 견적과 말로 넣기에서 쓰는 이름 → 지금 줄. say 는 말한 그대로 ("정육 저울", "무전동 계산대", "토마토 사용료") */
const OLD = { 저울: '청과 저울', '저울 라벨지': '청과 저울 라벨지', '포스 프로그램 사용료': '투게더 OPR', '서버 프로그램 사용료': '투게더 MGR', '네트워크 서비스': '투게더 가격 비교' };
export const OLD_KINDS = Object.keys(OLD);
export function rowName(kind, say = '') {
  if (kind === '저울' && /정육|고기|축산/.test(say)) return '정육 저울';
  if (kind === '저울' && /생선|수산/.test(say)) return '생선 저울';
  if (kind === '저울 라벨지') return /정육|고기|빨/.test(say) ? '정육 저울 라벨지' : /생선|수산|파[란랑]/.test(say) ? '생선 저울 라벨지' : OLD[kind];
  if (kind === '포스 다이' && /무전동/.test(say)) return '무전동 포스 다이';
  if (kind === '윈도우 라이선스' && /포스/.test(say)) return '포스 윈도우 라이선스';
  if (/토마토/.test(say)) { if (kind === '포스 프로그램 사용료') return '토마토 포스'; if (kind === '서버 프로그램 사용료') return '토마토 관리'; }
  return OLD[kind] || kind;
}

/** 줄 하나가 들어갈 섹션 번호. 줄 이름이 없으면(직접 적은 것, 예전 견적) 이름으로 정한다 */
export function partOf(x) {
  const last = SECTIONS.length - 1; if (x.month) return last;
  if (secOf(x.kind) >= 0) return secOf(x.kind);
  const r = rowOf(OLD[x.kind] || x.kind); if (r) return r.month ? 5 : r.i;
  const s = x.kind || x.name || '';
  return /저울/.test(s) ? 3 : /프로그램|설치|공사/.test(s) ? 5 : /용지|라벨지|프라이스텍|바코드\s*라벨/.test(s) ? 2 : /다이|돈통|계산대/.test(s) && !/모니터|셀프/.test(s) ? 4
    : /서버|사무실|노트북|윈도우|라이[선센]스|컴퓨터|그래픽|데스크탑|(?:^|\s)PC/i.test(s) ? 0 : /포스|POS|키오스크|셀프|클라이언트|모니터|프린터|스캐너|핸디|핸드|체크기|단말기|패드|리더기|금전등록기/i.test(s) ? 1 : 5;
}

const flat = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
/** 세부 품목으로 고를 상품. 창고용 표시만 다른 같은 상품은 하나로 묶고(값이 있는 것), 중고는 뒤에 둔다. 분류가 정해지지 않은 줄은 null */
export function pickList(kind, items, tidy) {
  const r = rowOf(kind); if (!r || !r.cat) return null;
  const by = new Map();
  for (const x of items) {
    const s = `${x.name} ${x.spec || ''}`; if (x.category !== r.cat || !r.re.test(s) || (r.not && r.not.test(s))) continue;
    const used = x.cond === '중고' || /중고/.test(s), k = flat(tidy(x.name).replace(/^신\)/, '') + x.spec) + used, had = by.get(k);
    if (!had || (had.x.price == null && x.price != null)) by.set(k, { x, used });
  }
  return [...by.values()].sort((a, b) => a.used - b.used || (a.x.price == null) - (b.x.price == null) || flat(a.x.name + a.x.spec).localeCompare(flat(b.x.name + b.x.spec), 'ko')).map((o) => o.x);
}
