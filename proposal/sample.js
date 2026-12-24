/** 예시 값 — 양식 그림과 시험에만 쓴다. 매장·사람·숫자는 모두 지어낸 것이다. */
import { addDays, blank, clean, KEEP_DAYS, kstToday } from './model.js';
const day = kstToday(), base = { date: day, until: addDays(day, KEEP_DAYS), staff: '홍길동', phone: '02-0000-0000', vat: 'VAT 포함' };
const steps = (type, l) => blank(type).steps.map((s, i) => ({ ...s, when: l[i] || '' }));
const D = {
  one: { to: '예시마트', person: '대표님', pay: 'post', rate: 11, monthly: 10000, payday: '다음 달 말일', months: 24, minTicket: 10000, under: 1000,
    supports: [{ name: '원격 장애 지원', note: '전화 주시면 원격으로 먼저 확인합니다' }, { name: '방문 수리', note: '원격으로 안 되면 기사가 방문합니다' }, { name: '영수증 용지 지원', note: '승인 건수에 맞춰 보내 드립니다' }, { name: '승인 건수 자료 제공', note: '요청하시면 달별 건수를 드립니다' }],
    steps: steps('one', ['1월 첫째 주', '1월 둘째 주', '1월 셋째 주', '1월 넷째 주', '2월 1일']) },
  open: { to: '예시식자재마트', person: '대표님', addr: '가상시 바람길 1', size: 300, openOn: '2027년 3월', pos: 4, tickets: 12000, pay: 'pre', support: 11110000, paywhen: '계약 후 7일 안', base: '기간 약정', months: 24, under: 1000,
    equips: [{ name: 'POS', qty: 4, how: '구매', note: '안내대 1대 포함' }, { name: '카드단말기', qty: 4, how: '무상 지원' }, { name: '서명패드', qty: 4, how: '무상 지원' }, { name: '영수증 프린터', qty: 4, how: '구매' }, { name: '저울', qty: 2, how: '협의' }, { name: '핸디터미널', qty: 2, how: '협의', note: '재고조사와 입고 확인' }],
    supports: [{ name: '직원 사용 교육', note: '오픈 전에 매장에서 알려 드립니다' }, { name: '원격 장애 지원', note: '전화 주시면 원격으로 먼저 확인합니다' }, { name: '카드사 가맹 신청 대행', note: '서류를 받아 대신 접수합니다' }, { name: '방문 수리', note: '원격으로 안 되면 기사가 방문합니다' }],
    steps: steps('open', ['1월 둘째 주', '1월 넷째 주', '2월 첫째 주', '2월 넷째 주', '3월']), about: '예시 회사 소개입니다. 회사가 하는 일과 매장에 드리는 도움을 두세 줄로 적습니다.' },
  switch: { to: '예시슈퍼', person: '점장님', addr: '가상시 노을로 2', pos: 2, tickets: 8000, pay: 'post', rate: 12, monthly: 8000, payday: '다음 달 말일', months: 24, minTicket: 10000,
    equips: [{ name: '카드단말기', qty: 2, how: '무상 지원' }, { name: '서명패드', qty: 2, how: '무상 지원' }],
    supports: [{ name: '장비 사용 지원', note: '계약 기간 동안 쓰실 수 있습니다' }, { name: '원격 장애 지원', note: '전화 주시면 원격으로 먼저 확인합니다' }],
    steps: steps('switch', ['1월 둘째 주', '1월 셋째 주', '1월 넷째 주', '영업 끝난 뒤', '2월 1일']) },
  group: { to: '예시마트 그룹', person: '대표님', pay: 'pre', support: 99990000, paywhen: '매장별로 나누어 지급', base: '총 승인 건수 약정', total: 1200000, months: 24, minTicket: 10000, under: 1000,
    stores: [['1호점', '가상시', '운영 중'], ['2호점', '가상시', '운영 중'], ['3호점', '노을시', '운영 중'], ['4호점', '바람시', '운영 중'], ['5호점', '구름시', '오픈 예정', '2027년 상반기']].map(([a, area, state, note]) => ({ name: '예시마트 ' + a, area, state, note })),
    supports: [{ name: '전담 담당자', note: '모든 매장을 한 사람이 맡습니다' }, { name: '본부 매출 조회', note: '매장별 매출을 본부에서 확인합니다' }, { name: '원격 장애 지원', note: '전화 주시면 원격으로 먼저 확인합니다' }, { name: '승인 건수 자료 제공', note: '매장별 건수를 달마다 드립니다' }],
    steps: steps('group', ['1월', '1월 말', '2월 초', '2월', '3월']), about: '예시 회사 소개입니다. 회사가 하는 일과 여러 매장을 맡아 온 경험을 두세 줄로 적습니다.' },
};
export const sample = (type) => clean({ ...blank(type), ...base, ...D[type] });
