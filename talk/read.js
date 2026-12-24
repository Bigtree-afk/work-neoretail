/**
 * 💬 업무 메신저 — 대화방 글을 Qwen 이 읽어 업무로 등록하기
 *   서버(op ai)가 글을 읽어 업무 종류·매장 이름·품목을 돌려주면, 이 화면이 매장과 상품 목록에서 맞는 것을 찾아 등록한다.
 *   매장이 조금이라도 헷갈리면 고르지 않는다. 수량은 늘 비워 두고 사람이 적는다. 등록한 업무에는 "확인 요청"이 붙는다.
 */
import { phoneIn, sureStore } from './job-rules.js';
import { S, findProducts, post } from './base.js';
import { eqOf, putJob } from './jobs.js';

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
      const a = r.read, st = a.store ? sureStore(await storesReady(), a.store) : null;
      const equip = a.equip.map((name) => { const l = findProducts(name, 2); return l.length === 1 ? eqOf(l[0]) : { name }; });
      const target = a.kind === 'as' && !a.todo.includes('ship');   // 고장 난 장비는 보낼 장비가 아니라 A/S 대상이다
      const c = await post({
        op: 'create', ai: true, msgId: id, rid: 'aimsg' + String(id).padStart(12, '0'), kind: a.kind, sub: a.sub, text: r.text, todo: a.todo, cost: a.cost, mode: a.cost,
        store: st ? { id: st.id, name: st.name, address: st.address, bizNo: st.bizNo } : { name: a.store }, contactPhone: phoneIn(r.text), urgency: a.urgency, assignee: a.assignee,
        items: a.items.map((type) => ({ type, qty: '' })), equip: target ? [] : equip, asEquip: target && equip[0] ? equip[0].name : '', photos: m.photos || [],
      });
      c.jobs.forEach(putJob);
    }
  } catch (e) { if (e.code !== 'already') why.set(id, e.message); }
  reading.delete(id); draw();
}
