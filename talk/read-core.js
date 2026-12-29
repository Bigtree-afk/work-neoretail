/**
 * 💬 업무 메신저 — 글 하나를 AI 로 읽어 처리하는 순서. 화면(read.js)과 서버(LINE 글, functions/_shared/line-feed.js)가 같이 쓴다.
 */
import { isDone, kindOf, phoneIn, sureJob, sureStore } from './job-rules.js';

/** 매장 등록 창에서 등록한 매장을 work 매장 목록에 섞는다. work 에 같은 매장이 있으면 그 매장의 별명으로만 더한다 */
export function mixSites(raw, sites) {
  const by = new Map(sites.filter((s) => s.workId).map((s) => [s.workId, s])), ids = new Set(raw.map((s) => s.id));
  return [...raw.map((s) => { const x = by.get(s.id); return x ? { ...s, aliases: [...new Set([...s.aliases, x.name, ...x.aliases])].filter((n) => n && n !== s.name) } : s; }),
    ...sites.filter((s) => !ids.has(s.workId)).map((s) => ({ id: s.id, name: s.name, address: s.address, bizNo: s.biz_no, ceo: s.owner_name, code: '', aliases: [...new Set([...s.aliases, s.biz_name])].filter((n) => n && n !== s.name), people: s.phones.map(([role, phone]) => ({ name: '', role, phone })) }))];
}
/** 분류·장비명·모델명·제조사를 띄어 써서 찾는다. cat 을 주면 그 분류 안에서만 */
export function searchProducts(products, q, limit = 8, cat = '') {
  const flat = (s) => String(s || '').toLowerCase().replace(/[\s\-_]+/g, '');
  const ks = String(q || '').split(/\s+/).map(flat).filter(Boolean); if (!ks.length && !cat) return [];
  return products.filter((p) => !cat || p.category === cat).map((p) => { const n = flat(p.name), all = n + flat(p.spec) + flat(p.model) + flat(p.maker) + flat(p.category) + flat(p.code); return { p, s: ks.every((k) => all.includes(k)) ? (!ks.length ? 1 : flat(p.category).startsWith(ks[0]) ? 4 : n.startsWith(ks[0]) || flat(p.model).startsWith(ks[0]) ? 3 : n.includes(ks[0]) ? 2 : 1) : 0 }; })
    .filter((x) => x.s).sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name, 'ko')).slice(0, limit).map((x) => x.p);
}
export const eqOf = (p) => ({ category: p.category, name: nameOf(p), model: p.model || '', productId: String(p.id), condition: { 신품: 'new', 중고: 'used' }[p.cond] || '' });
export const nameOf = (p) => [p.name, p.spec].filter(Boolean).join(' ').slice(0, 80);

/**
 * 글을 읽히고, 업무면 매장과 장비를 맞춰 등록하고, 진행·완료 보고면 업무가 하나로 뚜렷할 때만 적는다.
 * @param io { post(body), stores(): 매장 목록, jobsAt(매장): 그 매장의 업무, find(이름, 개수): 상품, fresh: 이을 업무가 없는 진행 글을 새로 등록 }
 * @return { why: 읽지 못한 까닭, reason, jobs: 저장된 업무 }
 */
export async function readFlow(id, photos, io) {
  const r = await io.post({ op: 'ai', id });
  if (!r.ok) return { why: r.message, reason: r.reason, jobs: [] };
  if (r.read.t === 'work') {
    const a = r.read, stores = a.store ? await io.stores() : [];
    const asStore = (said) => { const st = said ? sureStore(stores, said) : null; return st ? { id: st.id, name: st.name, address: st.address, bizNo: st.bizNo } : { name: said }; };
    const equip = a.equip.map((name) => { const l = io.find(name, 2); return l.length === 1 ? eqOf(l[0]) : { name }; });
    const target = a.kind === 'as' && !a.todo.includes('ship');   // 고장 난 장비는 보낼 장비가 아니라 A/S 대상이다
    const c = await io.post({
      op: 'create', ai: true, msgId: id, rid: 'aimsg' + String(id).padStart(12, '0'), kind: a.kind, sub: a.sub, text: r.text, todo: a.todo, cost: a.cost, mode: a.cost,
      store: asStore(a.store), contactPhone: phoneIn(r.text), urgency: a.urgency, assignee: a.assignee, ...(a.stores ? { stores: a.stores.map(asStore) } : {}),
      items: a.items.map((type) => ({ type, qty: '' })), equip: target ? [] : equip, asEquip: target && equip[0] ? equip[0].name : '', photos: photos || [],
    });
    return { jobs: c.jobs };
  }
  if (r.read.t === 'step' || r.read.t === 'done') {   // 진행·완료 보고: 업무가 하나로 뚜렷하면 바로 적고, 아니면 사람이 고른다
    const a = r.read;
    if (a.stores) {   // "가나마트, 다라마트 등록 완료"처럼 매장이 여러 곳이면 업무가 뚜렷한 곳에 모두 적고, 못 찾은 곳은 이름을 남긴다
      const all = await io.stores(), ids = [], lost = [];
      for (const said of a.stores) { const s = sureStore(all, said), x = s && sureJob(await io.jobsAt(s), a); if (x) ids.push(x.id); else lost.push(said); }
      if (!ids.length) return { jobs: [] };
      const d = await io.post({ op: 'report', id, jobId: ids[0], also: ids.slice(1), lost });
      return { jobs: [d.job, ...(d.also || [])] };
    }
    const st = a.store ? sureStore(await io.stores(), a.store) : null, at = st ? await io.jobsAt(st) : [], j = st && sureJob(at, a);
    if (j) return { jobs: [(await io.post({ op: 'report', id, jobId: j.id })).job] };
    // LINE 글: 등록한 적 없는 일의 진행 글이면(예: "가나마트 포스 1대 출고") 이을 업무가 없으므로 새로 등록하고 확인을 요청한다
    if (io.fresh && a.t === 'step' && a.store && a.kind && !at.some((x) => !isDone(x) && kindOf(x))) {
      const c = await io.post({ op: 'create', ai: true, msgId: id, rid: 'aimsg' + String(id).padStart(12, '0'), kind: a.kind, sub: '', text: r.text, todo: a.act === 'ship' ? ['ship'] : [], cost: '', mode: '', assignee: a.assignee,
        store: st ? { id: st.id, name: st.name, address: st.address, bizNo: st.bizNo } : { name: a.store }, items: a.kind === 'supplies' ? [{ type: '소모품/기타', qty: '' }] : [], equip: [], photos: photos || [] });
      return { jobs: c.jobs };
    }
  }
  return { jobs: [] };
}
