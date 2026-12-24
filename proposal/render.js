/** 📑 밴 제안서 그리기 — 직원 화면, 받는 분 화면(/p/), PDF 가 모두 이 파일로 그린다. 모양은 /doc-design/doc.css */
import { comma, defClosing, defLead, defTitle, koDate, won } from './model.js';

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = (s) => esc(s).replace(/\n/g, '<br>');
// 카드를 댈 때 퍼지는 신호를 오른쪽 아래 모서리에서 시작하는 큰 호로
// 그림(img)으로 넣는다. svg 를 그대로 두면 PDF·사진으로 만들 때 빠진다
const WAVE = `<img class="nd-wave" alt="" src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" width="640" height="640" fill="none">${[[120, 46, .95], [205, 30, .72], [284, 19, .52], [358, 11, .38], [430, 6, .28], [502, 3, .2], [574, 1.5, .16]].map(([r, w, o]) =>
  `<path d="M${640 - r} 640A${r} ${r} 0 0 1 640 ${640 - r}" stroke="#B89968" stroke-width="${w}" stroke-opacity="${o}"/>`).join('')}</svg>`)}">`;

export const titleOf = (p) => p.title || defTitle(p);
const oneLine = (p) => titleOf(p).replace(/\s*\n\s*/g, ' ');
const meta = (p) => `<dl class="nd-meta">${[['제안 날짜', koDate(p.date)], ['유효기간', p.until && koDate(p.until) + '까지'], ['담당', p.staff]].filter((x) => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
const forWho = (p) => esc([p.to || (p.type === 'group' ? '그룹 이름' : '매장 이름'), p.person].filter(Boolean).join(' ')) + ' 귀하';

/* ── 조건 ── */
function figures(p) {
  const f = [], per = Number(p.rate), n = Number(p.monthly), vat = p.vat;
  if (p.pay === 'post') {
    f.push(['승인 1건마다', per ? `${comma(per)}원 지급` : '협의', [vat, p.payday && p.payday + ' 지급'].filter(Boolean).join(' · ')]);
    if (per && n) f.push(['한 달 예상 지급액', '약 ' + won(per * n), `월 ${comma(n)}건 기준${vat ? ', ' + vat : ''}`]);
  } else if (p.pay === 'pre') {
    f.push(['영업지원금', won(p.support) || '협의', vat]);
    if (p.paywhen) f.push(['지급 시기', p.paywhen, '']);
  } else f.push(['제안 조건', '협의해서 정합니다', '']);
  if (p.months) f.push(['계약 기간', `${comma(p.months)}개월`, Number(p.months) % 12 ? '' : `${Number(p.months) / 12}년`]);
  return `<dl class="nd-figs">${f.map(([a, b, c]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd>${c ? `<small>${esc(c)}</small>` : ''}</div>`).join('')}</dl>`;
}
function termRows(p) {
  const r = [], t = Number(p.total), m = Number(p.months);
  if (p.pay === 'pre' && p.base === '총 승인 건수 약정') r.push(['정산 방식', t ? `계약 기간 동안 승인 ${comma(t)}건을 채우는 방식` + (m ? ` (한 달 평균 약 ${comma(Math.round(t / m))}건)` : '') : '총 승인 건수를 약정하는 방식']);
  if (p.pay === 'pre' && p.base === '건당 차감') r.push(['정산 방식', p.deduct ? `승인 1건마다 ${comma(p.deduct)}원씩 지원금에서 차감` : '승인 건수만큼 지원금에서 차감']);
  if (p.pay === 'pre' && p.base === '기간 약정') r.push(['정산 방식', '계약 기간 동안 서비스를 유지하는 방식']);
  if (p.minTicket) r.push(['평균 결제금액', `${comma(p.minTicket)}원 이상일 때 적용`]);
  const ex = [p.under && `${comma(p.under)}원 이하 결제`, p.except].filter(Boolean).join(', ');
  if (ex) r.push(['건수에서 빼는 결제', ex]);
  return r;
}
const rowsHtml = (r) => `<dl class="nd-rows">${r.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
const chunk = (a, n) => a.length ? [a.slice(0, n), ...chunk(a.slice(n), n)] : [];
const tag = (s, g) => (s ? `<span class="nd-tag${g ? ' g' : ''}">${esc(s)}</span>` : '');
const small = (s) => (s ? `<small>${esc(s)}</small>` : '');

/** 제안서를 { title, blocks: [html] } 묶음으로. 조각 하나는 종이에서 갈라지지 않는다. */
function sections(p) {
  const s = [], add = (title, blocks) => { blocks = blocks.filter(Boolean); if (blocks.length) s.push({ title, blocks }); };
  const terms = termRows(p), group = p.type === 'group';
  const facts = [['주소', p.addr], ['매장 크기', p.size && comma(p.size) + '평'], ['오픈 예정', p.openOn], ['포스 대수', p.pos && comma(p.pos) + '대'], ['한 달 승인 건수', p.tickets && '약 ' + comma(p.tickets) + '건']].filter((x) => x[1]);

  if (p.type === 'one') { if (p.lead) add('', [`<p class="nd-p">${br(p.lead)}</p>`]); }
  if (group) add('매장 현황', chunk(p.stores, 12).map((c, i) => `<table class="nd-tb"><thead><tr><th>매장</th><th>지역</th><th class="r">상태</th></tr></thead><tbody>${c.map((x) => `<tr><td>${esc(x.name)}${small(x.note)}</td><td>${esc(x.area)}</td><td class="r c">${tag(x.state, x.state === '오픈 예정')}</td></tr>`).join('')}</tbody></table>`));
  else if (p.type !== 'one') add('매장 정보', [facts.length && rowsHtml(facts)]);
  add('제안 조건', [figures(p), terms.length && rowsHtml(terms)]);
  add('장비 구성', chunk(p.equips, 12).map((c) => `<table class="nd-tb"><thead><tr><th>장비</th><th class="r">수량</th><th class="r w">제공 방법</th></tr></thead><tbody>${c.map((x) => `<tr><td>${esc(x.name)}${small(x.note)}</td><td class="r c">${x.qty ? comma(x.qty) + '대' : ''}</td><td class="r c w">${tag(x.how, x.how === '무상 지원')}</td></tr>`).join('')}</tbody></table>`));
  add('지원 내용', chunk(p.supports, 6).map((c) => `<ul class="nd-list">${c.map((x) => `<li><b>${esc(x.name)}</b>${x.note ? `<span>${esc(x.note)}</span>` : ''}</li>`).join('')}</ul>`));
  add('진행 순서', chunk(p.steps, 5).map((c) => `<ol class="nd-steps">${c.map((x) => `<li>${x.when ? `<em>${esc(x.when)}</em>` : ''}<b>${esc(x.what)}</b>${x.note ? `<span>${esc(x.note)}</span>` : ''}</li>`).join('')}</ol>`));
  add(p.company.replace(/^주식회사 /, '') + ' 소개', [p.about && `<p class="nd-p">${br(p.about)}</p>`]);
  let n = 0;
  return s.map((x) => ({ ...x, blocks: x.blocks.map((b, i) => `<section class="nd-blk">${!i && x.title ? `<h2 class="nd-h"><i>${++n}</i>${esc(x.title)}</h2>` : ''}${b}</section>`) }));
}
const cover = (p, cls) => `<header class="nd-cover ${cls}">${WAVE}<div class="nd-co">${esc(p.company)}</div>
  <div><p class="nd-for">${forWho(p)}</p><h1>${br(titleOf(p))}</h1><p class="nd-lead">${br(p.lead || defLead(p))}</p></div>${meta(p)}</header>`;
const tel = (p) => (p.phone ? `<b>${esc(p.phone)}</b>` : '');
const end = (p, cls) => `<footer class="nd-cover nd-end ${cls}">${WAVE}<div class="nd-co">${esc(p.company)}</div><div><h2>검토 부탁드립니다</h2><p class="nd-p">${br(p.closing || defClosing(p))}</p></div>
  <div class="who">${tel(p)}<span>${esc([p.company, p.staff && '담당 ' + p.staff].filter(Boolean).join(' · '))}</span></div></footer>`;

/** 휴대폰에서 바로 읽는 화면 */
export function renderFlow(p) {
  return `<article class="nd nd-flow">${cover(p, 'top')}<div class="nd-body">${sections(p.type === 'one' ? { ...p, lead: '' } : p).flatMap((s) => s.blocks).join('')}</div>${end(p, '')}</article>`;
}

/** A4 종이로 나눠 그린다. host 는 화면에 붙어 있어야 높이를 잴 수 있다. 돌려주는 값은 종이(.nd-page) 목록. */
export function renderPages(host, p) {
  host.classList.add('nd'); host.innerHTML = '';
  const one = p.type === 'one', pages = [], put = (html) => { host.insertAdjacentHTML('beforeend', html); const el = host.lastElementChild; pages.push(el); return el; };
  if (!one) put(cover(p, 'nd-page'));
  const foot = '<div class="nd-foot"><span></span><span></span></div>';
  const sheet = () => put(one && !pages.length
    ? `<div class="nd-page"><header class="nd-band">${WAVE}<div class="nd-co">${esc(p.company)}</div><h1>${br(oneLine(p))}</h1><p class="nd-for">${forWho(p)}</p>${meta(p)}</header><div class="nd-body"></div>${foot}</div>`
    : `<div class="nd-page"><div class="nd-run"><b>${esc(p.company)}</b><span>${esc(p.to ? p.to + ' ' : '')}${esc(oneLine(p))}</span></div><div class="nd-body"></div>${foot}</div>`).querySelector('.nd-body');
  const ask = `<div class="nd-ask"><p>${br(p.closing || '궁금한 점이나 바꾸고 싶은 조건이 있으면\n편하게 연락 주세요.')}</p><div class="who">${tel(p)}<span>${esc([p.company, p.staff && '담당 ' + p.staff].filter(Boolean).join(' · '))}</span></div></div>`;
  let body = sheet();
  for (const s of sections(p)) for (const b of s.blocks) {
    body.insertAdjacentHTML('beforeend', b);
    if (body.scrollHeight > body.clientHeight + 1 && body.children.length > 1) { const el = body.lastElementChild; body = sheet(); body.append(el); }
  }
  // 마지막 종이에 한 조각만 덩그러니 남으면 앞 종이의 끝 조각을 함께 넘긴다
  const used = (b) => { const l = b.lastElementChild; return l ? (l.offsetTop + l.offsetHeight - b.offsetTop) / b.clientHeight : 0; }, prev = body.parentElement.previousElementSibling && body.parentElement.previousElementSibling.querySelector('.nd-body');
  while (prev && prev.children.length > 1 && used(body) < .4) {
    const el = prev.lastElementChild, rest = used(prev) - el.offsetHeight / prev.clientHeight;
    if (!el.querySelector('.nd-h') || rest < used(body)) break;
    body.prepend(el);
    if (body.scrollHeight > body.clientHeight + 1) { prev.append(el); break; }
  }
  if (one) {   // 담당자 칸은 마지막 종이 아래에. 자리가 없으면 마지막 조각을 다음 장으로 넘긴다
    body.insertAdjacentHTML('afterend', ask);
    if (body.scrollHeight > body.clientHeight + 1 && body.children.length > 1) { const box = body.nextElementSibling, el = body.lastElementChild; body = sheet(); body.append(el); body.after(box); }
  }
  const total = pages.length;
  pages.forEach((pg, i) => { const f = pg.querySelector('.nd-foot'); if (!f || (one && total === 1)) return;
    f.children[0].textContent = p.until ? '유효기간 ' + koDate(p.until) + '까지' : ''; f.children[1].textContent = `${i + 1} / ${total + (one ? 0 : 1)}`; });
  if (!one) put(end(p, 'nd-page'));
  return pages;
}
