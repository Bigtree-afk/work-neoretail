/**
 * 📑 밴 제안서 API — 로그인한 직원만 (_middleware.js 가 확인)
 *   GET  /api/proposals                                → { items, defaults, me, admin }
 *   GET  /api/proposals?id=…                           → { item: { id, version, data, link } }
 *   POST { op:'save', id?, version?, data }            → { ok, id, version }
 *   POST { op:'link', id, version }                    → { ok, token, until }   같은 내용이면 같은 링크
 *   POST { op:'unlink', id }                           → { ok, off }            보낸 링크를 모두 끊는다
 *   POST { op:'hide', id }                             → { ok }                 목록에서 뺀다 (지우지 않는다). 링크도 끊는다
 *   POST { op:'defaults', type, data }                 → { ok }                 관리자만
 */
import { ADMIN_EMAILS, loadWhitelist } from '../_shared/auth.js';
import { endOfDay, ensure, json, newToken, parse, readBody } from '../_shared/proposals.js';
import { asDefaults, clean, FORMATS, missing } from '../../proposal/model.js';

const who = (data) => (data && data.nsUser && data.nsUser.email) || '';
const isAdmin = (email) => ADMIN_EMAILS.includes(email.toLowerCase());
async function namer(env) {
  const wl = await loadWhitelist(env), m = new Map();
  for (const u of (wl.data && Array.isArray(wl.data.users) ? wl.data.users : [])) if (u && u.email) m.set(String(u.email).toLowerCase(), u.name || '');
  return (e) => m.get(String(e || '').toLowerCase()) || String(e || '').split('@')[0];
}

export async function onRequestGet({ request, env, data }) {
  const email = who(data); if (!email) return json({ error: 'login_required' }, 401);
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound', message: '저장소가 연결되지 않았어요' }, 500);
  await ensure(db);
  const id = new URL(request.url).searchParams.get('id'), now = Date.now();
  if (id) {
    const row = await db.prepare(`SELECT * FROM proposals WHERE id = ?1 AND hidden = 0`).bind(id).first();
    if (!row) return json({ error: 'not_found', message: '제안서를 찾지 못했어요' }, 404);
    const l = await db.prepare(`SELECT token FROM proposal_links WHERE proposal_id = ?1 AND version = ?2 AND off = 0 AND expires > ?3 ORDER BY created_at DESC LIMIT 1`).bind(id, row.version, now).first();
    return json({ item: { id, version: row.version, data: clean(parse(row.data)), link: l ? l.token : '' } });
  }
  const name = await namer(env);
  const [r, d] = await db.batch([
    db.prepare(`SELECT p.id, p.data, p.version, p.updated_at, p.updated_by, (SELECT count(*) FROM proposal_links l WHERE l.proposal_id = p.id AND l.off = 0 AND l.expires > ?1) links
      FROM proposals p WHERE p.hidden = 0 ORDER BY p.updated_at DESC LIMIT 300`).bind(now),
    db.prepare(`SELECT type, data FROM proposal_defaults`),
  ]);
  const items = (r.results || []).map((x) => { const p = clean(parse(x.data)); return { id: x.id, type: p.type, to: p.to, company: p.company, until: p.until, links: x.links, at: x.updated_at, by: name(x.updated_by) }; });
  return json({ items, defaults: Object.fromEntries((d.results || []).map((x) => [x.type, parse(x.data) || {}])), me: name(email), admin: isAdmin(email) });
}

export async function onRequestPost({ request, env, data }) {
  const email = who(data); if (!email) return json({ error: 'login_required' }, 401);
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound', message: '저장소가 연결되지 않았어요' }, 500);
  const { p, res } = await readBody(request, 60000); if (res) return res;
  await ensure(db);
  const id = String(p.id || ''), now = Date.now();

  if (p.op === 'save') {
    const d = JSON.stringify(clean(p.data));
    if (!id) {
      const n = 'vp-' + crypto.randomUUID();
      await db.prepare(`INSERT INTO proposals (id, data, version, created_at, created_by, updated_at, updated_by) VALUES (?1, ?2, 1, ?3, ?4, ?3, ?4)`).bind(n, d, now, email).run();
      return json({ ok: true, id: n, version: 1 });
    }
    const row = await db.prepare(`SELECT data, version FROM proposals WHERE id = ?1 AND hidden = 0`).bind(id).first();
    if (!row) return json({ error: 'not_found', message: '제안서를 찾지 못했어요' }, 404);
    if (row.data === d) return json({ ok: true, id, version: row.version });
    const s = await db.prepare(`UPDATE proposals SET data = ?1, version = version + 1, updated_at = ?2, updated_by = ?3 WHERE id = ?4 AND version = ?5 AND hidden = 0 RETURNING version`).bind(d, now, email, id, Number(p.version) || 0).first();
    return s ? json({ ok: true, id, version: s.version }) : json({ error: 'changed', message: '그사이 다른 직원이 이 제안서를 고쳤어요. 목록에서 다시 열어 주세요' }, 409);
  }
  if (p.op === 'link') {
    const row = await db.prepare(`SELECT data, version FROM proposals WHERE id = ?1 AND hidden = 0`).bind(id).first();
    if (!row) return json({ error: 'not_found', message: '제안서를 찾지 못했어요' }, 404);
    if (row.version !== Number(p.version)) return json({ error: 'changed', message: '그사이 다른 직원이 이 제안서를 고쳤어요. 목록에서 다시 열어 주세요' }, 409);
    const d = clean(parse(row.data)), miss = missing(d);
    if (miss.length) return json({ error: 'missing', message: '먼저 넣어 주세요: ' + miss.join(', ') }, 400);
    const expires = endOfDay(d.until);
    if (expires <= now) return json({ error: 'expired', message: '유효기간이 지났어요. 날짜를 바꿔 주세요' }, 400);
    const old = await db.prepare(`SELECT token FROM proposal_links WHERE proposal_id = ?1 AND version = ?2 AND off = 0 AND expires > ?3 ORDER BY created_at DESC LIMIT 1`).bind(id, row.version, now).first();
    if (old) return json({ ok: true, token: old.token, until: d.until });
    const token = newToken();
    await db.prepare(`INSERT INTO proposal_links (token, proposal_id, version, data, created_at, created_by, expires) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`).bind(token, id, row.version, JSON.stringify(d), now, email, expires).run();
    return json({ ok: true, token, until: d.until });
  }
  if (p.op === 'unlink' || p.op === 'hide') {
    const r = await db.batch([
      db.prepare(`UPDATE proposal_links SET off = 1 WHERE proposal_id = ?1 AND off = 0 RETURNING token`).bind(id),
      ...(p.op === 'hide' ? [db.prepare(`UPDATE proposals SET hidden = 1, updated_at = ?2, updated_by = ?3 WHERE id = ?1`).bind(id, now, email)] : []),
    ]);
    return json({ ok: true, off: (r[0].results || []).length });
  }
  if (p.op === 'defaults') {
    if (!isAdmin(email)) return json({ error: 'admin_only', message: '기본값은 관리자만 바꿀 수 있어요' }, 403);
    if (!FORMATS.some((f) => f.key === p.type)) return json({ error: 'bad_request' }, 400);
    await db.prepare(`INSERT INTO proposal_defaults (type, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(type) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(p.type, JSON.stringify(asDefaults(p.data)), now, email).run();
    return json({ ok: true });
  }
  return json({ error: 'bad_request', message: '알 수 없는 요청이에요' }, 400);
}
