/**
 * 📄 견적 업무에서 여는 견적서 화면 — /talk/quote/#job=<업무 번호>
 *
 * 화면은 work 의 견적서(quote/)를 그대로 띄운다. 여기서는 업무의 매장·장비를 새 견적에 채워 주고,
 * 저장한 견적을 업무에 잇고(op quoted), 보냄과 계약을 업무에 적는다(op act). quote/ 의 파일은 고치지 않는다.
 * 요청 글은 견적의 job.text(직원만 봄)로 넘긴다. 고객에게 나가는 비고에는 넣지 않는다.
 */
import { start } from '/quote/host.js';
import { blankQuote, cleanQuote, today, totals } from '/quote/core.js';
import { S, api as talk, esc, loadStores, post, rid } from '../base.js';
import { isDone, quoteText, searchStores, stageOf } from '../job-rules.js';

const DRAFT = '업무에서 옴';   // 새 견적 가운데 이 업무에서 채운 것을 알아보는 표시. 저장하면 견적번호로 바뀐다
const box = document.getElementById('jobBox'), root = document.getElementById('quoteRoot');
const jobId = decodeURIComponent((location.hash.match(/^#job=(.+)$/) || [])[1] || '');
let draft = null, job = null, saved = null, base = null, note = '', bad = false, busy = false, ask = false;   // saved: 업무에 이어진 견적의 마지막 저장 내용

async function quotes(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }).catch(() => null);
  if (!r) throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? '로그인이 필요해요. 메신저에서 로그인한 뒤 다시 열어 주세요' : j.message || '처리하지 못했어요. 잠시 뒤에 다시 눌러 주세요');
  return j;
}
/** 업무에서 받은 매장과 장비로 새 견적을 채운다. 목록에 없는 장비는 이름만 넣고 단가는 비운다 */
function draftQuote() {
  const q = blankQuote(), by = new Map((base.items || []).map((x) => [x.ref, x]));
  Object.assign(q, { no: DRAFT, job: { id: jobId, text: draft.text }, storeId: draft.storeId, to: { name: draft.storeName, person: '' }, staff: { name: S.me.name, phone: '' }, from: (base.suppliers || [])[0] || q.from });
  q.items = draft.items.map((e) => { const x = by.get(e.productId); return { ref: x ? x.ref : '', name: x ? x.name : e.name, spec: x ? x.spec : '', qty: e.qty, price: x ? x.price : null, photo: x && x.photo ? x.ref : null }; });
  return cleanQuote(q);
}
async function link(r) {
  saved = r; if (isDone(job)) return draw();
  try { job = (await post({ op: 'quoted', rid: rid(), jobId, quoteId: r.quote.id })).job; note = ''; bad = false; } catch (e) { note = '견적은 저장됐지만 업무에 적지 못했어요. ' + e.message; bad = true; }
  draw();
}
async function api(url, body) {
  if (url === '/api/quotes?id=' + encodeURIComponent(DRAFT)) return { quote: draftQuote(), version: 0, link: null, contract: null };
  const mine = body && draft && (body.op === 'save' ? (body.quote.id ? !!saved && body.quote.id === saved.quote.id : body.quote.no === DRAFT) : false);
  const r = await quotes(url, body);
  if (url === '/api/quotes' && !body) base = r;
  if (mine) await link(r);
  if (body && body.op === 'sent' && saved && body.id === saved.quote.id && !isDone(job)) { ask = true; draw(); }   // 보내기·복사·저장을 누름: 정말 보냈는지 물어본다
  if (body && body.op === 'remove' && saved && body.id === saved.quote.id) { saved = null; ask = false; draw(); }
  return r;
}
function draw() {
  if (!job) return;
  const done = isDone(job), b = (act, t, on) => `<button type="button" data-act="${act}"${on ? ' class="on"' : ''}${busy ? ' disabled' : ''}>${t}</button>`;
  box.hidden = false;
  box.innerHTML = `<div class="t"><b>${esc(job.storeName || '매장 확인 필요')}</b><span>${esc([stageOf(job), quoteText(job)].filter(Boolean).join(' · '))}</span></div>
    ${note ? `<p class="${bad ? 'bad' : ''}" role="status">${esc(note)}</p>` : ''}
    ${done ? '<p><small>끝난 업무예요. 여기서 고친 견적은 업무에 적히지 않아요.</small></p>'
    : saved ? `${ask ? '<p class="ask">고객에게 보냈으면 "보냈어요"를 눌러 주세요. 업무에 보낸 날과 유효기간이 적혀요.</p>' : ''}<div class="a">${b('sent', job.quoteSentAt ? '다시 보냈어요' : '보냈어요', ask || !job.quoteSentAt)}${b('won', '계약했어요', !ask && !!job.quoteSentAt)}${b('lost', '계약 안 함')}</div>`
    : '<p><small>견적을 저장하면 이 업무에 이어져요.</small></p>'}`;
}
box.addEventListener('click', async (e) => {
  const act = e.target.dataset.act; if (!act || busy) return;
  busy = true; note = ''; draw();
  try {
    if (job.quoteId !== saved.quote.id) job = (await post({ op: 'quoted', rid: rid(), jobId, quoteId: saved.quote.id })).job;   // 저장할 때 업무에 못 적었으면 먼저 잇는다
    const p = act === 'sent' ? { action: 'sent', date: today(), valid: saved.quote.valid, amount: String(totals(saved.quote).total) } : { action: 'done', outcome: act };
    job = (await post({ op: 'act', rid: rid(), jobId, ...p })).job; ask = false; bad = false;
    note = act === 'sent' ? '업무에 보냄으로 적었어요' : act === 'won' ? '업무에 계약함으로 적고 끝냈어요' : '업무에 계약 안 함으로 적고 끝냈어요';
  } catch (x) { note = x.message; bad = true; }
  busy = false; draw();
});

async function boot() {
  let me; try { me = await talk(''); if (!me.on) throw new Error('업무 메신저가 꺼져 있어요'); } catch (e) { root.textContent = '메신저에서 로그인한 뒤 다시 열어 주세요. '; return; }
  S.me = me.me; loadStores();
  if (jobId) {
    document.getElementById('back').href = '/talk/#job-' + encodeURIComponent(jobId);
    try { [draft, job] = await Promise.all([talk('?quote=' + encodeURIComponent(jobId)).then((r) => r.draft), talk('?job=' + encodeURIComponent(jobId)).then((r) => r.job)]); } catch (e) { root.textContent = e.message; return; }
  }
  await start(root, {
    api, me: () => S.me.name, store: (id) => (S.stores || []).find((s) => s.id === String(id)),
    searchStores: (q) => searchStores(S.stores || [], q, 8),
  });
  if (!draft) return;
  // 이어진 견적이 있으면 그것을, 없으면 업무에서 채운 새 견적을 연다. 화면이 스스로 여는 길(data-do=open)을 그대로 쓴다
  try {
    const id = draft.quoteId || ((await quotes('/api/quotes?job=' + encodeURIComponent(jobId))).quotes[0] || {}).id;
    if (id) saved = await quotes('/api/quotes?id=' + encodeURIComponent(id));
  } catch (_) { saved = null; }   // 지운 견적이면 새로 채운다
  const b = document.createElement('button'); b.hidden = true; b.dataset.do = 'open'; b.dataset.id = saved ? saved.quote.id : DRAFT; root.append(b); b.click(); b.remove(); draw();
}
addEventListener('hashchange', () => location.reload());
boot();
