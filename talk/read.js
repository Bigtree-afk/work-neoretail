/**
 * 💬 업무 메신저 — 대화방 글을 AI 가 읽어 업무로 등록하기
 *   서버(op ai)가 글을 읽어 업무 종류·매장 이름·품목을 돌려주면, 이 화면이 매장과 상품 목록에서 맞는 것을 찾아 등록한다.
 *   매장이 조금이라도 헷갈리면 고르지 않는다. 수량은 늘 비워 두고 사람이 적는다. 등록한 업무에는 "확인 요청"이 붙는다.
 */
import { isDone, kindOf, phoneIn, sureJob, sureStore, whoOf } from './job-rules.js';
import { S, api, findProducts, post } from './base.js';
import { eqOf, jobsAt, putJob } from './jobs.js';

export const reading = new Set();      // 읽는 중인 글
export const why = new Map();          // 글 번호 → 읽지 못한 까닭
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const storesReady = async () => { for (let i = 0; i < 40 && !S.stores && !S.storesErr; i++) await wait(500); return S.stores || []; };

/** @param m 대화방 글 { id, photos }  @param draw 화면 다시 그리기 */
export async function readMsg(m, draw) {
  const id = m.sentId || m.id; if (reading.has(id)) return;
  reading.add(id); why.delete(id); draw();
  try {
    const r = await post({ op: 'ai', id });
    if (!r.ok) why.set(id, r.message);
    else if (r.read.t === 'work') {
      const a = r.read, stores = a.store ? await storesReady() : [];
      const asStore = (said) => { const st = said ? sureStore(stores, said) : null; return st ? { id: st.id, name: st.name, address: st.address, bizNo: st.bizNo } : { name: said }; };
      const equip = a.equip.map((name) => { const l = findProducts(name, 2); return l.length === 1 ? eqOf(l[0]) : { name }; });
      const target = a.kind === 'as' && !a.todo.includes('ship');   // 고장 난 장비는 보낼 장비가 아니라 A/S 대상이다
      const c = await post({
        op: 'create', ai: true, msgId: id, rid: 'aimsg' + String(id).padStart(12, '0'), kind: a.kind, sub: a.sub, text: r.text, todo: a.todo, cost: a.cost, mode: a.cost,
        store: asStore(a.store), contactPhone: phoneIn(r.text), urgency: a.urgency, assignee: a.assignee, ...(a.stores ? { stores: a.stores.map(asStore) } : {}),
        items: a.items.map((type) => ({ type, qty: '' })), equip: target ? [] : equip, asEquip: target && equip[0] ? equip[0].name : '', photos: m.photos || [],
      });
      c.jobs.forEach(putJob);
    } else if (r.read.t === 'step' || r.read.t === 'done') {   // 진행·완료 보고: 업무가 하나로 뚜렷하면 바로 적고, 아니면 사람이 고른다
      const st = r.read.store ? sureStore(await storesReady(), r.read.store) : null, j = st && sureJob(await jobsAt(st), r.read);
      if (j) putJob((await post({ op: 'report', id, jobId: j.id })).job);
    }
  } catch (e) { if (e.code !== 'already') why.set(id, e.message); }
  reading.delete(id); draw();
}

export const picking = new Map();      // 글 번호 → 고를 업무들 (받는 중이면 null)
/** 보고 글이 가리킬 만한 진행 중 업무: 글에 적힌 매장의 것, 없으면 최근 업무를 쓴 사람이 맡은 것부터 */
export async function choices(m, draw) {
  if (picking.has(m.id)) { picking.delete(m.id); draw(); return; }
  picking.set(m.id, null); draw();
  try {
    let a = {}; try { a = JSON.parse(m.mark.note); } catch (_) {}
    const st = a.store ? sureStore(await storesReady(), a.store) : null, mine = (j) => Number(whoOf(j) === m.author || j.createdBy === m.author);
    const live = (x) => x.filter((j) => !isDone(j) && kindOf(j)); let l = st ? live(await jobsAt(st)) : [];
    if (!l.length) l = live((await api('?recent=1')).jobs).sort((x, y) => mine(y) - mine(x)).slice(0, 8);
    l.forEach(putJob); picking.set(m.id, l);
  } catch (e) { picking.delete(m.id); why.set(m.id, e.message); }
  draw();
}
/** 고른 업무에 적기 / 잘못 적은 것 되돌리기 */
export async function linkTo(op, id, jobId) { picking.delete(id); why.delete(id); try { putJob((await post({ op, id, jobId })).job); } catch (e) { if (e.code !== 'already') why.set(id, e.message); } }
