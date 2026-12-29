/**
 * 📄 견적서 API — 로그인한 직원만 (2026-12-24). 화면은 quote/editor.js, 규칙은 quote/core.js
 *
 *   GET  /api/quotes            → { list, items, presets, suppliers, templates, guide, admin }
 *   GET  /api/quotes?id=<id>    → { quote, version, link, contract }
 *   GET  /api/quotes?job=<업무 번호> → { quotes:[{ id, no, to, total, valid, state, saved_at, linked, sent_at, sent_how, expired, contract, open }] } 새것부터
 *        state: '작성 중' | '링크 만듦' | '보냄' | '기간 지남' | '계약서 작성'. 보냄은 직원이 보내기·복사·저장을 누른 때다 (고객이 받았는지는 모른다)
 *   POST { op:'save', quote, version }   → { quote, version, link }     새 견적은 id 없이
 *   POST { op:'link', id, version }      → 고객 링크를 만들거나 지금 내용을 링크에 반영
 *   POST { op:'word', w, ref }           → 이 말에는 이 상품을 골랐다고 기억
 *   POST { op:'preset', name, items, memo, over } → 자주 쓰는 구성을 저장 (모든 직원이 함께 쓴다). 같은 이름은 over 일 때만 바꾼다
 *   POST { op:'unpreset', id }           → 프리셋을 지운다. 이미 만든 견적은 그대로다
 *   POST { op:'sent', id, how }          → 직원이 보내기를 눌렀다고 적는다. how: 'link' | 'file' | 'copy'
 *   POST { op:'unlink', id }             → 링크를 끊는다 (그 주소는 다시 살아나지 않는다)
 *   POST { op:'remove', id }             → 목록에서 빼고 링크도 끊는다 (자료는 남는다)
 *   POST { op:'contract', id, contract:{ tpl, values } } → 이 견적의 계약서에 적은 값 저장
 *   POST { op:'settings', suppliers?, templates?, guide? } → 견적 내는 회사, 계약서 양식, 장비별 대략 가격. 관리자만
 */
import { ADMIN_EMAILS } from '../_shared/auth.js';
import { ensureQuotes, itemList, json, newToken, parse, productPhoto } from '../_shared/quotes.js';
import { cleanFrom, cleanGuide, cleanQuote, endOfDay, live, missing, ordered, publicDoc, today, totals } from '../../quote/core.js';

const isAdmin = (email) => ADMIN_EMAILS.includes(String(email || '').toLowerCase());
const linkOf = (r) => (r.token ? { token: r.token, until: r.until, stale: r.pub_version !== r.version } : null);
const full = (r) => ({ ok: true, quote: { ...cleanQuote(parse(r.data)), id: r.id, no: r.no }, version: r.version, link: linkOf(r), sent: r.sent_at || null, contract: parse(r.contract) });
/** 메신저 업무에 보여 줄 견적의 지금 상태 */
function stateOf(r) {
  const q = cleanQuote(parse(r.data)), expired = q.valid < today(), linked = !!r.token && r.until > Date.now();
  return { id: r.id, no: r.no, to: q.to.name, total: totals(q).total, valid: q.valid, saved_at: r.updated_at, linked, sent_at: r.sent_at || null, sent_how: r.sent_how || '', expired, contract: !!r.contract,
    state: r.contract ? '계약서 작성' : expired ? '기간 지남' : r.sent_at ? '보냄' : linked ? '링크 만듦' : '작성 중', open: '/m/quote/#id=' + r.id };
}
const oops = (status, error, message) => json({ error, message }, status);
const GONE = () => oops(404, 'not_found', '견적을 찾지 못했어요. 새로고침해 주세요');
const BUSY = () => oops(409, 'busy', '그사이 다른 사람이 이 견적을 고쳤어요. 목록에서 다시 열어 주세요');

export async function onRequestGet({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound' }, 500);
  await ensureQuotes(db);
  const at = new URL(request.url).searchParams, id = at.get('id'), job = at.get('job');
  if (job) return json({ quotes: ((await db.prepare(`SELECT * FROM quotes WHERE job = ?1 AND removed = 0 ORDER BY created_at DESC LIMIT 50`).bind(job.slice(0, 80)).all()).results || []).map(stateOf) });
  if (id) {
    const r = await db.prepare(`SELECT * FROM quotes WHERE id = ?1 AND removed = 0`).bind(id).first();
    return r ? json(full(r)) : GONE();
  }
  const [rows, items, set, words, presets] = await Promise.all([
    db.prepare(`SELECT * FROM quotes WHERE removed = 0 ORDER BY created_at DESC LIMIT 300`).all(), itemList(env),
    settings(db), db.prepare(`SELECT w, ref FROM quote_words ORDER BY n DESC, at DESC LIMIT 2000`).all(), presetList(db),
  ]);
  const list = (rows.results || []).map((r) => { const q = cleanQuote(parse(r.data)); return { id: r.id, no: r.no, to: q.to.name, date: q.date, valid: q.valid, total: totals(q).total, count: live(q).length, by: q.staff.name, link: !!r.token && r.until > Date.now() }; });
  return json({ list, items, words: words.results || [], presets, ...set, admin: isAdmin(email) });
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return json({ error: 'login_required' }, 401);
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound' }, 500);
  // 다른 사이트의 폼은 이 형식으로 보낼 수 없다
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await request.text(), p = raw.length < 200_000 ? parse(raw) : null;
  if (!p || typeof p !== 'object') return oops(400, 'bad_request', '요청을 읽지 못했어요');
  await ensureQuotes(db);
  const now = Date.now(), id = String(p.id || '');

  if (p.op === 'save') return save(db, p, email, now);
  // 직원이 그 말에 고른 상품을 기억한다 → 다음에 같은 말이면 먼저 보여 준다
  if (p.op === 'word') {
    const w = String(p.w || '').slice(0, 80), ref = String(p.ref || '').slice(0, 80); if (!w || !ref) return oops(400, 'bad_request', '요청을 읽지 못했어요');
    await db.prepare(`INSERT INTO quote_words (w, ref, at) VALUES (?1, ?2, ?3) ON CONFLICT(w, ref) DO UPDATE SET n = n + 1, at = excluded.at`).bind(w, ref, now).run();
    return json({ ok: true });
  }
  if (p.op === 'preset') {
    const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 40), q = cleanQuote({ items: p.items, memo: p.memo });
    if (!name || !live(q).length) return oops(400, 'bad_request', '프리셋 이름과 장비를 넣어 주세요');
    const had = await db.prepare(`SELECT id FROM quote_presets WHERE name = ?1`).bind(name).first();
    if (had && !p.over) return oops(409, 'same_name', '같은 이름의 프리셋이 있어요. 다른 이름을 적어 주세요');
    if (!had && ((await db.prepare(`SELECT count(*) n FROM quote_presets`).first()) || {}).n >= 60) return oops(400, 'full', '프리셋은 60개까지 저장할 수 있어요. 안 쓰는 것을 지워 주세요');
    await db.prepare(`INSERT INTO quote_presets (id, name, data, by_email, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(name) DO UPDATE SET data = excluded.data, by_email = excluded.by_email, at = excluded.at`)
      .bind('p-' + crypto.randomUUID(), name, JSON.stringify({ items: q.items, memo: q.memo }), email, now).run();
    return json({ ok: true, presets: await presetList(db) });
  }
  if (p.op === 'unpreset') { await db.prepare(`DELETE FROM quote_presets WHERE id = ?1`).bind(id).run(); return json({ ok: true, presets: await presetList(db) }); }
  if (p.op === 'settings') {
    if (!isAdmin(email)) return oops(403, 'admin_only', '회사 정보와 계약서 양식은 관리자만 고칠 수 있어요');
    const put = (k, v) => db.prepare(`INSERT INTO quote_settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(k, JSON.stringify(v)).run();
    if (Array.isArray(p.suppliers)) await put('suppliers', p.suppliers.slice(0, 10).map(cleanFrom).filter((f) => f.name));
    if (Array.isArray(p.guide)) await put('guide', cleanGuide(p.guide));
    if (Array.isArray(p.templates)) await put('templates', p.templates.slice(0, 10).map((t) => String(t || '').slice(0, 60_000)).filter((t) => t.trim()));
    return json({ ok: true, ...(await settings(db)) });
  }
  if (p.op === 'contract') {
    const v = p.contract && p.contract.values, values = {};
    for (const k of Object.keys(v && typeof v === 'object' ? v : {}).slice(0, 80)) values[k.slice(0, 40)] = String(v[k] == null ? '' : v[k]).slice(0, 2000);
    const r = await db.prepare(`UPDATE quotes SET contract = ?2, updated_at = ?3, updated_by = ?4 WHERE id = ?1 AND removed = 0 RETURNING *`)
      .bind(id, JSON.stringify({ tpl: String((p.contract && p.contract.tpl) || '').slice(0, 60), values }), now, email).first();
    return r ? json(full(r)) : GONE();
  }
  if (p.op === 'sent') {
    const r = await db.prepare(`UPDATE quotes SET sent_at = ?2, sent_how = ?3 WHERE id = ?1 AND removed = 0 RETURNING *`).bind(id, now, ['link', 'file', 'copy'].includes(p.how) ? p.how : '').first();
    return r ? json(full(r)) : GONE();
  }
  if (p.op === 'unlink' || p.op === 'remove') {
    const r = await db.prepare(`UPDATE quotes SET token = NULL, pub = NULL, pub_photos = NULL, pub_version = NULL, until = NULL, removed = ?2, updated_at = ?3, updated_by = ?4 WHERE id = ?1 AND removed = 0 RETURNING *`)
      .bind(id, p.op === 'remove' ? 1 : 0, now, email).first();
    return r ? json(p.op === 'remove' ? { ok: true } : full(r)) : GONE();
  }
  if (p.op === 'link') {
    const cur = await db.prepare(`SELECT * FROM quotes WHERE id = ?1 AND removed = 0`).bind(id).first();
    if (!cur) return GONE();
    if (cur.version !== p.version) return BUSY();
    const q = full(cur).quote, gap = missing(q);
    if (gap.length) return oops(400, 'missing', '먼저 채워 주세요: ' + gap.join(', '));
    if (q.valid < today(now)) return oops(400, 'past', '유효기간이 지났어요. 날짜를 고쳐 주세요');
    // 내보내도 되는 사진만 담는다. 화면이 보낸 말은 믿지 않고 상품 목록에서 다시 확인한다
    const keys = new Map();
    for (const pid of new Set(live(q).map((x) => x.photo).filter(Boolean))) { const ph = await productPhoto(db, pid); if (ph && ph.out) keys.set(pid, ph.key); }
    const r = await db.prepare(`UPDATE quotes SET token = COALESCE(token, ?3), pub = ?4, pub_photos = ?5, pub_version = version, until = ?6 WHERE id = ?1 AND version = ?2 AND removed = 0 RETURNING *`)
      .bind(id, cur.version, newToken(), JSON.stringify(publicDoc(q, (x) => keys.has(x))), JSON.stringify(ordered(q).map((x) => keys.get(x.photo) || null)), endOfDay(q.valid)).first();
    return r ? json(full(r)) : BUSY();
  }
  return oops(400, 'bad_request', '알 수 없는 요청이에요');
}

async function presetList(db) {
  return ((await db.prepare(`SELECT id, name, data FROM quote_presets ORDER BY name LIMIT 60`).all()).results || []).map((r) => { const d = parse(r.data) || {}; return { id: r.id, name: r.name, items: d.items || [], memo: d.memo || '' }; });
}

async function settings(db) {
  const o = { suppliers: [], templates: [], guide: [] };
  for (const r of (await db.prepare(`SELECT k, v FROM quote_settings`).all()).results || []) if (r.k in o) o[r.k] = parse(r.v) || [];
  return o;
}

async function save(db, p, email, now) {
  const q = cleanQuote(p.quote), id = q.id;
  if (id) {
    const r = await db.prepare(`UPDATE quotes SET data = ?3, version = version + 1, updated_at = ?4, updated_by = ?5, job = ?6 WHERE id = ?1 AND version = ?2 AND removed = 0 RETURNING *`)
      .bind(id, Number(p.version) || 0, JSON.stringify(q), now, email, q.job.id || null).first();
    if (r) return json(full(r));
    return (await db.prepare(`SELECT 1 x FROM quotes WHERE id = ?1 AND removed = 0`).bind(id).first()) ? BUSY() : GONE();
  }
  // 견적번호: 날짜-순번. 둘이 동시에 저장해 번호가 겹치면 다음 번호로 다시
  const day = today(now).replace(/-/g, '');
  for (let i = 0; i < 6; i++) {
    const last = await db.prepare(`SELECT max(CAST(substr(no, 10) AS INTEGER)) n FROM quotes WHERE substr(no, 1, 9) = ?1`).bind(day + '-').first();
    const no = day + '-' + String(((last && last.n) || 0) + 1).padStart(2, '0');
    const r = await db.prepare(`INSERT INTO quotes (id, no, data, created_at, created_by, updated_at, updated_by, job) VALUES (?1, ?2, ?3, ?4, ?5, ?4, ?5, ?6) ON CONFLICT DO NOTHING RETURNING *`)
      .bind('q-' + crypto.randomUUID(), no, JSON.stringify(q), now, email, q.job.id || null).first();
    if (r) return json(full(r));
  }
  return oops(409, 'busy', '저장이 몰렸어요. 다시 눌러 주세요');
}
