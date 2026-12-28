/**
 * 🏪 메신저 매장 등록 저장 (2026-12-28) — 규칙은 talk/site-rules.js, 주소는 functions/api/talk/sites.js
 *
 * 스위치 TALK_SITES: "sample" 이면 켜고, 관제 대신 이 사이트의 DB 에 저장한다 (연습용 관제).
 * ⚠ 실제 관제(ops)와 이어져 있지 않다. 운영에 켜려면 여기의 찾기·저장을 관제 /v1/service/stores 로 바꾼다.
 */
import { msgStmt, parse } from './talk.js';
import { RegError } from '../../talk/job-rules.js';
import { cleanSite, lacksOf, mergeSite, siteName } from '../../talk/site-rules.js';

export const sitesOn = (env) => String((env && env.TALK_SITES) || '') === 'sample';
const TABLES = [
  `CREATE TABLE IF NOT EXISTS talk_sites (id TEXT PRIMARY KEY, biz_no TEXT NOT NULL, branch TEXT NOT NULL, data TEXT NOT NULL, ver INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS talk_sites_biz ON talk_sites (biz_no, branch)`,
  // van 사이트에서 받은 TID·시리얼. 여기서 고치지 않는다
  `CREATE TABLE IF NOT EXISTS talk_site_vans (tid TEXT PRIMARY KEY, biz_no TEXT NOT NULL, van TEXT NOT NULL, serial TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS talk_site_vans_biz ON talk_site_vans (biz_no)`,
  // 대화방 글에 붙은 등록증이 어느 매장이 됐는지
  `CREATE TABLE IF NOT EXISTS talk_site_msgs (msg_id INTEGER NOT NULL, site_id TEXT NOT NULL, fresh INTEGER NOT NULL, PRIMARY KEY (msg_id, site_id))`,
];
const ready = new WeakSet();
export async function ensureSites(db) { if (ready.has(db)) return; await db.batch(TABLES.map((s) => db.prepare(s))); ready.add(db); }

const COLS = `SELECT s.data, (SELECT json_group_array(json_object('van', v.van, 'tid', v.tid, 'serial', v.serial)) FROM talk_site_vans v WHERE v.biz_no = s.biz_no) AS vans, (SELECT count(*) FROM talk_sites x WHERE x.biz_no = s.biz_no) AS n FROM talk_sites s`;
const view = (r) => { const s = { ...parse(r.data), vans: parse(r.vans) || [], sharedVan: r.n > 1 }; return { ...s, name: siteName(s), lacks: lacksOf(s) }; };
export const getSite = async (db, id) => { const r = await db.prepare(`${COLS} WHERE s.id = ?1`).bind(String(id || '').slice(0, 80)).first(); if (!r) throw new RegError('not_found', '매장을 찾지 못했어요', 404); return view(r); };
export const findSites = async (db, biz) => ((await db.prepare(`${COLS} WHERE s.biz_no = ?1 ORDER BY s.at LIMIT 50`).bind(biz).all()).results || []).map(view);
export const vansOf = async (db, biz) => (await db.prepare(`SELECT van, tid, serial FROM talk_site_vans WHERE biz_no = ?1 ORDER BY tid`).bind(biz).all()).results || [];
/** 매장 찾기 목록에 섞어 쓸 짧은 목록 */
export const briefSites = async (db) => ((await db.prepare(`SELECT data FROM talk_sites ORDER BY at DESC LIMIT 5000`).all()).results || []).map((r) => parse(r.data)).filter(Boolean).map((s) => ({
  id: s.id, workId: s.workId || '', name: siteName(s), biz_name: s.biz_name, address: s.address || '', biz_no: s.biz_no, owner_name: s.owner_name || '', aliases: s.aliases || [], phones: [['매장', s.store_phone], ['대표', s.owner_phone], ['점장', s.manager_phone]].filter((x) => x[1]) }));

const taken = async (db, biz, branch, id) => (await db.prepare(`SELECT id FROM talk_sites WHERE biz_no = ?1 AND branch = ?2 AND id <> ?3`).bind(biz, branch, id).first());
const EXISTS = () => new RegError('exists', '같은 사업자번호와 지점명으로 이미 등록된 매장이 있어요. 다른 지점이면 지점명을 적어 주세요', 409);

/** 새 매장. 같은 요청(id)을 두 번 보내면 한 번만 만든다 */
export async function addSite(db, id, p, { by, via, check, cert, workId, now }) {
  const f = cleanSite(p); if (!f.biz_no) throw new RegError('biz_no', '사업자번호를 적어 주세요'); if (!f.biz_name) throw new RegError('biz_name', '상호를 적어 주세요');
  const m = mergeSite({ id, createdAt: now, createdBy: by }, { ...f, ...(cert ? { cert } : {}) }, { via, by, now }), s = { ...m.site, ...(workId ? { workId } : {}), ...(check ? { check: true } : {}) };
  const r = await db.prepare(`INSERT INTO talk_sites (id, biz_no, branch, data, ver, at) VALUES (?1, ?2, ?3, ?4, 1, ?5) ON CONFLICT DO NOTHING RETURNING id`).bind(id, s.biz_no, s.branch_name || '', JSON.stringify(s), now).all();
  if (!(r.results || []).length && !(await db.prepare(`SELECT id FROM talk_sites WHERE id = ?1`).bind(id).first())) throw EXISTS();
  return getSite(db, id);
}
/** 있는 매장에 값을 더한다. auto 면 빈칸만 채운다 */
export async function putSite(db, id, p, { by, via, auto, cert, now }) {
  const f = cleanSite(p);
  for (let i = 0; i < 5; i++) {
    const cur = await db.prepare(`SELECT data, ver FROM talk_sites WHERE id = ?1`).bind(String(id || '').slice(0, 80)).first(), old = cur && parse(cur.data);
    if (!old) throw new RegError('not_found', '매장을 찾지 못했어요', 404);
    const m = mergeSite(old, { ...f, ...(cert ? { cert } : {}) }, { auto, via, by, now }), s = m.site;
    if (!s.biz_no) throw new RegError('biz_no', '사업자번호를 적어 주세요'); if (!s.biz_name) throw new RegError('biz_name', '상호를 적어 주세요');
    if (!auto && s.check) { delete s.check; m.changed = true; }   // 사람이 보고 저장했다
    if (!m.changed) return { site: await getSite(db, id), differ: m.differ };
    if (await taken(db, s.biz_no, s.branch_name || '', id)) throw EXISTS();
    const r = await db.prepare(`UPDATE talk_sites SET data = ?1, biz_no = ?2, branch = ?3, ver = ver + 1 WHERE id = ?4 AND ver = ?5 RETURNING id`).bind(JSON.stringify(s), s.biz_no, s.branch_name || '', id, cur.ver).all();
    if ((r.results || []).length) return { site: await getSite(db, id), differ: m.differ };   // 아니면 그사이 바뀜 → 다시 읽는다
  }
  throw new RegError('busy', '다른 분이 함께 저장하고 있어요. 다시 눌러 주세요', 503);
}

/** 글마다 이어진 매장 { 글번호: [{ id, name, fresh, check }] } */
export async function msgSites(db, ids) {
  if (!ids.length) return new Map();
  await ensureSites(db); const out = new Map();
  for (const r of (await db.prepare(`SELECT m.msg_id AS mid, m.fresh, s.data FROM talk_site_msgs m JOIN talk_sites s ON s.id = m.site_id WHERE m.msg_id IN (SELECT value FROM json_each(?1)) ORDER BY m.rowid`).bind(JSON.stringify(ids)).all()).results || []) {
    const s = parse(r.data); out.set(r.mid, [...(out.get(r.mid) || []), { id: s.id, name: siteName(s), fresh: !!r.fresh, check: !!s.check }]);
  }
  return out;
}
export async function linkMsg(db, m, siteId, fresh) {
  await db.prepare(`INSERT INTO talk_site_msgs (msg_id, site_id, fresh) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING`).bind(m.id, siteId, fresh ? 1 : 0).run();
  await wakeSites(db, m.id);
}
/** 다른 화면이 매장 목록과 글을 다시 받게 하는 신호. 내용은 넣지 않는다 */
export const wakeSites = (db, msgId = 0) => msgStmt(db, { rid: 'site-' + crypto.randomUUID(), room: 'sites', kind: 'mark', email: '', author: '', text: JSON.stringify({ site: 1, msg: msgId }), at: Date.now() }).all();
