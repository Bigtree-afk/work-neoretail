/**
 * 📝 메신저 전자결재 — 저장은 functions/_shared/talk-docs.js, 규칙은 talk/doc-rules.js
 *
 *   GET  /api/talk/docs  내가 올리거나 결재하거나 참조인 문서 { docs }
 *   POST /api/talk/docs { op, rid, … }  new 올리기 · ok 승인 · no 반려 · recall 회수 · again 고쳐서 다시 올리기 · reset 내 연습용 결재 되돌리기
 *
 * 결재 내용은 관련된 사람에게만 돌려주고 대화방에는 올리지 않는다. 알림도 다음에 볼 사람에게만 간다.
 */
import { maskSecrets } from '../../_shared/line-text.js';
import { failed, json, notify, parse, staffOf } from '../../_shared/talk.js';
import { addStmts, docsOn, ensureDocs, listDocs, peopleStmts, seedDocs, turnCount, wake } from '../../_shared/talk-docs.js';
import { RegError, isRid } from '../../../talk/job-rules.js';
import { DOCS, applyDoc, cleanDoc, cleanLine, docSum, docView, hasRid, newDoc, turnOf } from '../../../talk/doc-rules.js';

async function open({ env, data }) {
  const me = await staffOf(env, data); if (me.res) return me;
  if (!docsOn(env)) return { res: json({ error: 'off', message: '메신저 결재는 아직 켜지 않았어요' }, 403) };
  await ensureDocs(env.JOBS_DB); return me;
}
const list = async (db, me) => ({ docs: await listDocs(db, me.email), turn: await turnCount(db, me.email) });

export async function onRequestGet(ctx) {
  const me = await open(ctx); if (me.res) return me.res;
  await seedDocs(ctx.env.JOBS_DB, me);
  return json(await list(ctx.env.JOBS_DB, me));
}

export async function onRequestPost(ctx) {
  const me = await open(ctx); if (me.res) return me.res;
  if (!/^application\/json\b/i.test(ctx.request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await ctx.request.text(); if (raw.length > 20_000) return json({ error: 'too_big', message: '글이 너무 길어요' }, 413);
  const p = parse(raw), db = ctx.env.JOBS_DB;
  if (!p || !['new', 'ok', 'no', 'recall', 'again', 'reset'].includes(p.op) || !isRid(p.rid)) return json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400);
  try {
    if (p.op === 'reset') { await seedDocs(db, me, true); return json({ ok: true, ...(await list(db, me)) }); }
    const r = p.op === 'new' ? await create(db, me, p) : await act(db, me, p);
    if (!r.dup) { await wake(db); ctx.waitUntil(tell(ctx.env, me, r.doc, p.op)); }
    return json({ ok: true, id: r.doc.id, dup: r.dup, ...(await list(db, me)) });
  } catch (e) { return failed(e); }
}

const who = (p, me) => cleanLine(p, me, (n) => { const l = me.people.filter((u) => u.name === n); return l.length === 1 ? { name: n, email: l[0].email } : null; });

async function create(db, me, p) {
  const d = newDoc('DOC-' + p.rid, cleanDoc(p, maskSecrets), who(p, me), me, Date.now(), p.rid), res = await db.batch(addStmts(db, d));
  if ((res[0].results || []).length) return { doc: d };
  const old = parse(((await db.prepare(`SELECT data FROM talk_docs WHERE id = ?1`).bind(d.id).first()) || {}).data);
  if (!old || old.drafter.email !== me.email) throw new RegError('bad_request', '다시 눌러 주세요');
  return { doc: old, dup: true };
}
async function act(db, me, p) {
  const extra = p.op === 'again' ? { body: cleanDoc(p, maskSecrets), who: who(p, me) } : {};
  for (let i = 0; i < 5; i++) {
    const cur = await db.prepare(`SELECT data, ver FROM talk_docs WHERE id = ?1`).bind(String(p.id || '').slice(0, 80)).first(), old = cur && parse(cur.data);
    if (!old || !docView(old, me.email)) throw new RegError('not_found', '결재 문서를 찾지 못했어요', 404);
    if (hasRid(old, p.rid)) return { doc: old, dup: true };
    const d = applyDoc(old, { me, action: p.op, text: maskSecrets(String(p.text || '')), rid: p.rid, now: Date.now(), ...extra }), data = JSON.stringify(d);
    const res = await db.batch([db.prepare(`UPDATE talk_docs SET data = ?1, ver = ver + 1, turn = ?2 WHERE id = ?3 AND ver = ?4 RETURNING id`).bind(data, turnOf(d), d.id, cur.ver), ...peopleStmts(db, d, data)]);
    if ((res[0].results || []).length) return { doc: d };   // 아니면 그사이 바뀜 → 다시 읽는다
  }
  throw new RegError('busy', '다른 분이 함께 저장하고 있어요. 다시 눌러 주세요', 503);
}
/** 다음 결재자에게, 끝났으면 올린 사람과 참조에게 */
async function tell(env, me, d, op) {
  const turn = turnOf(d), end = d.status === 'ok' || d.status === 'rej';
  const send = (only, title) => (only.length ? notify(env, me.mode, { room: 'docs', from: me.email, only, title, body: d.title + (docSum(d) ? ' · ' + docSum(d) : ''), tag: 'doc-' + d.id, url: '/talk/#doc-' + d.id }) : 0);
  if (turn) await send([turn], '결재 요청 · ' + DOCS[d.type].name + ' · ' + d.drafter.name);
  else if (end && op !== 'recall') { await send([d.drafter.email], d.status === 'ok' ? '결재 승인 완료' : '결재 반려 · ' + me.name); if (d.status === 'ok') await send(d.cc.map((u) => u.email), '결재 참조 · ' + d.drafter.name); }
}
