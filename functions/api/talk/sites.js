/**
 * 🏪 메신저 매장 등록 — 저장은 functions/_shared/talk-sites.js, 규칙은 talk/site-rules.js
 *
 *   GET  /api/talk/sites            짧은 매장 목록 { sites }      ·  ?id= 매장 하나 { site }
 *   GET  /api/talk/sites?msg=<글>   그 글의 등록증으로 등록된 매장 { sites }
 *   POST /api/talk/sites { op, … }
 *     find  사업자번호로 찾기 (번호를 주소에 넣지 않으려고 POST)
 *     read  등록증 사진 읽기 (저장하지 않음)
 *     add   새 매장  ·  put 있는 매장 고치기
 *     msg   대화방 글에 붙은 등록증을 읽어 등록하거나 빈칸 채우기
 */
import { failed, json, parse, staffOf } from '../../_shared/talk.js';
import { runQwen } from '../../_shared/qwen.js';
import { addSite, briefSites, ensureSites, findSites, getSite, linkMsg, msgSites, putSite, sitesOn, vansOf, wakeSites } from '../../_shared/talk-sites.js';
import { RegError, isPhotoKey, isRid } from '../../../talk/job-rules.js';
import { bizOk, certPrompt, readCert } from '../../../talk/site-rules.js';

async function open({ env, data }) {
  const me = await staffOf(env, data); if (me.res) return me;
  if (!sitesOn(env)) return { res: json({ error: 'off', message: '매장 등록은 아직 켜지 않았어요' }, 403) };
  await ensureSites(env.JOBS_DB); return me;
}
export async function onRequestGet(ctx) {
  const me = await open(ctx); if (me.res) return me.res;
  const db = ctx.env.JOBS_DB, q = new URL(ctx.request.url).searchParams;
  try {
    if (q.get('id')) return json({ site: await getSite(db, q.get('id')) });
    if (q.get('msg')) return json({ sites: (await msgSites(db, [Number(q.get('msg')) || 0])).get(Number(q.get('msg'))) || [] });
    return json({ sites: await briefSites(db) });
  } catch (e) { return failed(e); }
}
export async function onRequestPost(ctx) {
  const me = await open(ctx); if (me.res) return me.res;
  if (!/^application\/json\b/i.test(ctx.request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await ctx.request.text(); if (raw.length > 10_000) return json({ error: 'too_big', message: '글이 너무 길어요' }, 413);
  const p = parse(raw), f = p && Object.hasOwn(OPS, p.op) && OPS[p.op]; if (!f) return json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400);
  try { return json({ ok: true, ...(await f(ctx.env, me, p, ctx.env.JOBS_DB)) }); } catch (e) { return failed(e); }
}

const b64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };
async function readPhoto(env, key) {
  if (!isPhotoKey(key)) throw new RegError('bad_request', '사진을 다시 골라 주세요');
  const o = await env.ATTACHMENTS.get(key); if (!o) throw new RegError('not_found', '사진을 찾지 못했어요', 404);
  const r = await runQwen(env, { feature: 'talk-cert', maxTokens: 300, temperature: 0, timeoutMs: 40000, messages: [{ role: 'system', content: certPrompt }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64(await o.arrayBuffer()) } }, { type: 'text', text: '이 사진을 읽어 줘' }] }] });
  if (!r.ok) throw new RegError('ai_' + r.reason, r.message + ' 직접 적어서 등록할 수 있어요', 503);
  const a = readCert(r.text); if (!a) throw new RegError('unclear', '등록증을 읽지 못했어요. 더 밝고 반듯한 사진으로 다시 올리거나 직접 적어 주세요', 422);
  return a;
}
const OPS = {
  async find(env, me, p, db) {
    const biz = bizOk(p.biz_no); if (!biz) throw new RegError('biz_no', '사업자번호가 맞지 않아요. 숫자 10자리를 다시 확인해 주세요');
    return { biz_no: biz, sites: await findSites(db, biz), vans: await vansOf(db, biz) };
  },
  async read(env, me, p) { const a = await readPhoto(env, p.key); if (!a.cert) throw new RegError('not_cert', '사업자등록증 사진이 아닌 것 같아요', 422); return a; },
  async add(env, me, p, db) {
    if (!isRid(p.rid)) throw new RegError('bad_request', '다시 눌러 주세요');
    const site = await addSite(db, 'site-' + p.rid, p, { by: me.name, via: '직접', cert: isPhotoKey(p.cert) ? p.cert : '', workId: String(p.workId || '').slice(0, 80), now: Date.now() });
    await wakeSites(db); return { site };
  },
  async put(env, me, p, db) {
    const r = await putSite(db, p.id, p, { by: me.name, via: '직접', cert: isPhotoKey(p.cert) ? p.cert : '', now: Date.now() });
    await wakeSites(db); return r;
  },
  async msg(env, me, p, db) {
    const m = await db.prepare(`SELECT id, author, photos FROM talk_messages WHERE id = ?1 AND kind = 'text'`).bind(Number(p.id) || 0).first(); if (!m) throw new RegError('deleted', '이미 지운 글이에요', 410);
    if (!(parse(m.photos) || []).includes(p.key)) throw new RegError('bad_request', '사진을 다시 골라 주세요');
    const a = await readPhoto(env, p.key); if (!a.cert) return { cert: false };
    const old = bizOk(a.fields.biz_no) ? await findSites(db, a.fields.biz_no) : [], o = { by: m.author, via: '등록증', cert: p.key, now: Date.now() };
    if (old.length > 1) { for (const s of old.slice(0, 5)) await linkMsg(db, m, s.id, false); return { cert: true, many: true }; }
    if (old.length) { const r = await putSite(db, old[0].id, a.fields, { ...o, auto: true }); await linkMsg(db, m, r.site.id, false); return { cert: true, ...r }; }
    if (!a.auto) return { cert: true, fields: a.fields, bad: a.bad || '읽지 못한 칸이 있어요. 확인하고 등록해 주세요' };   // 사람이 채운 뒤 등록한다
    const site = await addSite(db, 'site-' + p.key.slice(-36, -4), a.fields, { ...o, check: true });
    await linkMsg(db, m, site.id, true); return { cert: true, site };
  },
};
