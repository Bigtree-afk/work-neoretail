/**
 * 📝 메신저 전자결재 저장 (2026-12-24) — 규칙은 talk/doc-rules.js, 주소는 functions/api/talk/docs.js
 *
 * 스위치 TALK_DOCS: "sample" 이면 켜고 직원마다 연습용 결재를 넣어 준다. 없으면 메뉴도 표도 만들지 않는다.
 * ⚠ work 의 실제 결재(KV eapproval_*)와 이어져 있지 않다. 운영에 켜려면 먼저 그쪽과 하나로 합칠 것.
 */
import { msgStmt, sha } from './talk.js';
import { docView, sampleDocs, turnOf } from '../../talk/doc-rules.js';

export const docsOn = (env) => String((env && env.TALK_DOCS) || '') === 'sample';
const TABLES = [
  // turn: 지금 결재할 사람의 메일 (없으면 '')
  `CREATE TABLE IF NOT EXISTS talk_docs (id TEXT PRIMARY KEY, data TEXT NOT NULL, ver INTEGER NOT NULL, turn TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS talk_docs_turn ON talk_docs (turn)`,
  `CREATE TABLE IF NOT EXISTS talk_doc_people (email TEXT NOT NULL, doc_id TEXT NOT NULL, PRIMARY KEY (email, doc_id))`,
];
const ready = new WeakSet();
export async function ensureDocs(db) { if (ready.has(db)) return; await db.batch(TABLES.map((s) => db.prepare(s))); ready.add(db); }

/** 이 문서가 정확히 이 내용으로 저장된 때만 관련된 사람을 다시 적는다 */
export const peopleStmts = (db, d, data) => [
  db.prepare(`DELETE FROM talk_doc_people WHERE doc_id = ?1 AND EXISTS (SELECT 1 FROM talk_docs WHERE id = ?1 AND data = ?2)`).bind(d.id, data),
  db.prepare(`INSERT INTO talk_doc_people (email, doc_id) SELECT value, ?1 FROM json_each(?3) WHERE EXISTS (SELECT 1 FROM talk_docs WHERE id = ?1 AND data = ?2) ON CONFLICT DO NOTHING`)
    .bind(d.id, data, JSON.stringify([...new Set([d.drafter, ...d.line, ...d.cc].map((u) => u.email))])),
];
export function addStmts(db, d) {
  const data = JSON.stringify(d);
  return [db.prepare(`INSERT INTO talk_docs (id, data, ver, turn, at) VALUES (?1, ?2, 1, ?3, ?4) ON CONFLICT(id) DO NOTHING RETURNING id`).bind(d.id, data, turnOf(d), d.createdAt), ...peopleStmts(db, d, data)];
}
/** 연습용 결재를 넣는다. 이미 있으면 그대로 두고, fresh 면 내 것만 처음 상태로 되돌린다 */
export async function seedDocs(db, me, fresh) {
  await ensureDocs(db);
  const key = (await sha('doc:' + me.email)).slice(0, 16), like = 'SMP-' + key + '-0';
  if (!fresh && await db.prepare(`SELECT 1 AS x FROM talk_docs WHERE id = ?1`).bind(like).first()) return;
  const l = sampleDocs(key, { name: me.name, email: me.email }, Date.now()), ids = JSON.stringify(l.map((d) => d.id));
  await db.batch([
    ...(fresh ? [db.prepare(`DELETE FROM talk_docs WHERE id IN (SELECT value FROM json_each(?1))`).bind(ids), db.prepare(`DELETE FROM talk_doc_people WHERE doc_id IN (SELECT value FROM json_each(?1))`).bind(ids)] : []),
    ...l.flatMap((d) => addStmts(db, d)),
  ]);
}
/** 내가 결재할 차례인 문서 수 */
export async function turnCount(db, email) { await ensureDocs(db); return (await db.prepare(`SELECT count(*) AS n FROM talk_docs WHERE turn = ?1`).bind(email).first()).n; }
export async function listDocs(db, email) {
  await ensureDocs(db);
  const r = await db.prepare(`SELECT d.data FROM talk_doc_people p JOIN talk_docs d ON d.id = p.doc_id WHERE p.email = ?1 ORDER BY d.at DESC LIMIT 200`).bind(email).all();
  return (r.results || []).map((x) => docView(JSON.parse(x.data), email)).filter(Boolean);
}
/** 다른 화면이 결재함을 다시 받게 하는 신호. 내용은 넣지 않는다 (모든 직원이 받으므로) */
export const wake = (db) => msgStmt(db, { rid: 'doc-' + crypto.randomUUID(), room: 'docs', kind: 'mark', email: '', author: '', text: '{"doc":1}', at: Date.now() }).all();
