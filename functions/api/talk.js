/**
 * 💬 업무 메신저 API (2026-12-23) — 화면 /talk/, 규칙 talk/job-rules.js, 공용 functions/_shared/talk.js
 *
 *   GET  /api/talk                 처음 열 때: { on, me, staff, rooms, vapid, last }
 *   GET  /api/talk?after=<글번호>   새 글만: { last, msgs, jobs, unread }   (몇 초마다 부른다. 새 글이 없으면 { last })
 *   GET  /api/talk?room=as&before= 방의 글 40개씩: { msgs, jobs }
 *   GET  /api/talk?storeId=&name=  그 매장의 업무    ·  ?recent=1 최근 업무  ·  ?job=<id> 업무 하나
 *   POST /api/talk { op, rid, … }
 *     create 업무 등록 · act 업무에 이어 적기 · say 글 쓰기 · del 내 글 지우기 · read 읽음
 *     mark 글을 업무 아님·반영함으로 표시 · ai 글 하나를 AI 가 읽기 (등록은 화면이 매장을 맞춘 뒤 create 로 한다)
 *     report 진행·완료 보고를 업무에 적기 · undo 잘못 적은 보고 되돌리기
 *     sub/unsub 이 기기 알림 켜기·끄기 · mute 방 알림 끄기 · test 알림 시험 · pair 휴대폰 연결 번호 · confirm 설치 확인 링크 만들기
 *
 * 저장한 직원 이름은 로그인 계정에서 정한다. 글에 적힌 비밀번호는 저장하기 전에 가린다(line-text.js).
 * LINE 이나 문자로 보내는 것은 없다. 설치 확인 문자는 직원이 자기 휴대폰에서 보낸다.
 */
import { maskSecrets } from '../_shared/line-text.js';
import { runQwen } from '../_shared/qwen.js';
import { okEndpoint, okKeys } from '../_shared/webpush.js';
import { actOnJob, failed, json, msgStmt, notify, parse, sha, staffOf, vapidOf } from '../_shared/talk.js';
import { docsOn, seedDocs, turnCount } from '../_shared/talk-docs.js';
import { msgSites, sitesOn } from '../_shared/talk-sites.js';
import { ensureQuotes } from '../_shared/quotes.js';
import { cleanQuote, totals } from '../../quote/core.js';
import { ROOMS, RegError, aiPrompt, buildJobs, forAi, isDone, isPhotoKey, isRid, jobSort, kindOf, kstDay, openRoots, quoteDraft, readAi, reportSteps, roomOf as roomFor, storeKey, titleOf, whoOf, worthReading } from '../../talk/job-rules.js';

const PAGE = 40, MAX_BODY = 20_000, DAY = 864e5;
const MSG = `SELECT id, room, kind, email, author, text, job_id AS jobId, photos, at, rid LIKE 'line-%' AS line FROM talk_messages`;
const jobsIn = (r) => (r.results || []).map((x) => parse(x.data)).filter((j) => j && j.id && kindOf(j)).sort(jobSort);
const roomUrl = (room, jobId) => '/talk/#' + (jobId ? 'job-' + jobId : 'room-' + room);

async function withJobs(db, me, rows, env) {
  const msgs = rows.map(({ email, photos, line, ...m }) => ({ ...m, ...(line ? { line: true } : {}), mine: email === me.email, photos: parse(photos) || [] }));
  const texts = msgs.filter((m) => m.kind === 'text').map((m) => m.id);
  if (texts.length) {
    const marks = new Map((await db.prepare(`SELECT msg_id, state, job_id AS jobId, note, by_name AS "by" FROM talk_marks WHERE msg_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(texts)).all()).results.map(({ msg_id, ...k }) => [msg_id, k]));
    for (const m of msgs) if (marks.has(m.id)) m.mark = marks.get(m.id);
  }
  if (sitesOn(env)) { const l = await msgSites(db, msgs.filter((m) => m.photos.length).map((m) => m.id)); for (const m of msgs) if (l.has(m.id)) m.sites = l.get(m.id); }
  const ids = [...new Set(msgs.flatMap((m) => [m.jobId, m.mark && m.mark.jobId]).filter(Boolean))];
  const jobs = ids.length ? (await db.prepare(`SELECT data FROM jobs WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all()).results.map((x) => parse(x.data)).filter(Boolean) : [];
  return { msgs, jobs };
}
async function unreadOf(db, email) {
  const r = await db.prepare(
    `SELECT m.room, count(*) AS n FROM talk_messages m LEFT JOIN talk_reads r ON r.email = ?1 AND r.room = m.room
      WHERE m.id > COALESCE(r.last_id, 0) AND m.email <> ?1 AND m.kind NOT IN ('gone', 'mark') AND m.at > ?2 GROUP BY m.room`).bind(email, Date.now() - 30 * DAY).all();
  return Object.fromEntries((r.results || []).map((x) => [x.room, x.n]));
}

/** 아직 업무로 등록하지 않은 글 (사진만 있는 글과 개선 요청 방은 빼고) */
const LEFT = `FROM talk_messages m LEFT JOIN talk_marks k ON k.msg_id = m.id
  WHERE m.kind = 'text' AND m.room <> 'ideas' AND m.text <> '' AND m.at >= (SELECT CAST(v AS INTEGER) FROM talk_state WHERE k = 'marks_from') AND (k.msg_id IS NULL OR k.state IN ('change', 'pick'))`;
const leftOf = async (db) => Object.fromEntries(((await db.prepare(`SELECT m.room, count(*) AS n ${LEFT} GROUP BY m.room`).all()).results || []).map((x) => [x.room, x.n]));
/** 글에 표시를 남기고, 다른 사람 화면에도 알릴 한 줄을 넣는 문장들. guard 는 msgStmt 와 같다 */
function markStmts(db, m, k, guard) {
  const now = Date.now(), on = guard ? ` WHERE EXISTS (SELECT 1 FROM jobs WHERE id = ?7 AND data = ?8)` : ' WHERE true';
  return [
    db.prepare(`INSERT INTO talk_marks (msg_id, state, job_id, note, by_name, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6${on}
      ON CONFLICT(msg_id) DO UPDATE SET state = excluded.state, job_id = excluded.job_id, note = excluded.note, by_name = excluded.by_name, at = excluded.at`)
      .bind(m.id, k.state, k.jobId || '', k.note || '', k.by, now, ...(guard ? [guard.id, guard.data] : [])),
    msgStmt(db, { rid: 'mark-' + m.id + '-' + crypto.randomUUID(), room: m.room, kind: 'mark', email: '', author: '', text: JSON.stringify({ id: m.id, ...k }), jobId: k.jobId || '', at: now }, guard),
  ];
}
const textMsg = async (db, id) => (await db.prepare(`SELECT m.id, m.room, m.text, m.email, m.author, m.photos, k.state, k.job_id AS jobId, k.note FROM talk_messages m LEFT JOIN talk_marks k ON k.msg_id = m.id WHERE m.id = ?1 AND m.kind = 'text' AND m.room <> 'ideas'`).bind(Number(id) || 0).first());

/**
 * 기존 work 화면·LINE 에서 들어온 새 업무도 방에 한 줄로 보인다.
 * 새 업무 번호는 DB 가 talk_new 에 쌓아 둔다. 여러 명이 동시에 불러도 rid 가 같아 한 줄만 들어간다.
 */
async function bridge(ctx, me) {
  const db = ctx.env.JOBS_DB;
  const rows = (await db.prepare(`SELECT q.n, j.data FROM talk_new q LEFT JOIN jobs j ON j.id = q.job_id ORDER BY q.n LIMIT 30`).all()).results || [];
  if (!rows.length) return;
  const add = rows.map((x) => parse(x.data)).filter((j) => j && j.id && j.regVia !== 'talk' && kindOf(j));
  const stm = add.map((j) => {
    const root = (Array.isArray(j.thread) ? j.thread : []).find((e) => e && e.text);
    return msgStmt(db, { rid: 'work-' + j.id, room: roomFor(j), kind: 'job', email: '', author: j.createdBy || (root && root.author) || 'work', text: maskSecrets(String((root && root.text) || j.asRequest || j.notes || titleOf(j)).slice(0, 2000)), jobId: j.id, at: Date.now() });
  });
  const res = await db.batch([...stm, db.prepare(`DELETE FROM talk_new WHERE n <= ?1`).bind(rows[rows.length - 1].n)]);
  add.forEach((j, i) => {
    // LINE 에서 온 업무는 LINE 알림이 이미 갔으므로 휴대폰 알림은 보내지 않는다
    if ((res[i].results || []).length && !j.lineRaw) ctx.waitUntil(notify(ctx.env, me.mode, { room: roomFor(j), from: '', title: (j.storeName || '매장 확인 필요') + ' · ' + ROOMS[roomFor(j)], body: titleOf(j), tag: 'job-' + j.id, url: roomUrl('', j.id) }));
  });
}

/** 견적서·제안서 화면의 주소 (wrangler.toml TALK_QUOTE, TALK_OFFER). 비어 있으면 업무 카드에 단추가 나오지 않는다 */
const linksOf = (env) => Object.fromEntries([['quote', env.TALK_QUOTE], ['offer', env.TALK_OFFER]].filter(([, u]) => /^\/[a-z][a-z0-9/_-]*$/.test(String(u || ''))));

export async function onRequestGet(ctx) {
  const { request, env, data } = ctx, me = await staffOf(env, data);
  if (me.res) return me.res;
  const q = new URL(request.url).searchParams, db = env.JOBS_DB;

  if (q.has('after')) {
    const after = Number(q.get('after')) || 0;
    await bridge(ctx, me);
    const rows = (await db.prepare(`${MSG} WHERE id > ?1 ORDER BY id LIMIT 200`).bind(after).all()).results || [];
    if (!rows.length) return json({ last: after });
    return json({ last: rows[rows.length - 1].id, ...(await withJobs(db, me, rows, env)), unread: await unreadOf(db, me.email), left: await leftOf(db), ...(docsOn(env) ? { docs: await turnCount(db, me.email) } : {}) });
  }
  const room = q.get('room');
  if (room) {
    if (!ROOMS[room]) return json({ error: 'bad_request' }, 400);
    if (q.get('left')) return json({ ...(await withJobs(db, me, ((await db.prepare(`SELECT m.id, m.room, m.kind, m.email, m.author, m.text, m.job_id AS jobId, m.photos, m.at, m.rid LIKE 'line-%' AS line ${LEFT} AND m.room = ?1 ORDER BY m.id DESC LIMIT 100`).bind(room).all()).results || []).reverse(), env)), more: false });
    const before = Number(q.get('before')) || Number.MAX_SAFE_INTEGER;
    const rows = (await db.prepare(`${MSG} WHERE room = ?1 AND id < ?2 AND kind NOT IN ('gone', 'mark') ORDER BY id DESC LIMIT ?3`).bind(room, before, PAGE).all()).results || [];
    return json({ ...(await withJobs(db, me, rows.reverse(), env)), more: rows.length === PAGE });
  }
  if (q.get('job')) {
    const r = await db.prepare(`SELECT data FROM jobs WHERE id = ?1`).bind(q.get('job').slice(0, 120)).first();
    return r ? json({ job: parse(r.data) }) : json({ error: 'deleted', message: '삭제된 업무예요' }, 410);
  }
  if (q.get('quote')) {   // 견적서·제안서 화면이 주소의 #job= 번호로 매장과 요청 글을 받아 간다
    const r = await db.prepare(`SELECT data FROM jobs WHERE id = ?1`).bind(q.get('quote').slice(0, 120)).first(), j = r && parse(r.data);
    if (!j) return json({ error: 'deleted', message: '삭제된 업무예요' }, 410);
    return kindOf(j) === 'quote' ? json({ draft: quoteDraft(j) }) : json({ error: 'bad_request', message: '견적·제안 업무가 아니에요' }, 400);
  }
  const storeId = String(q.get('storeId') || '').slice(0, 80), name = String(q.get('name') || '').slice(0, 100);
  if (storeId || name) {
    // 매장 id 가 같은 것 + id 없이 이름만 같은 옛 기록 (이름은 법인 표기를 남긴 식별 키로 비교)
    return json({ jobs: jobsIn(await db.prepare(
      `SELECT data FROM jobs
        WHERE (?1 <> '' AND json_extract(data, '$.storeId') = ?1)
           OR (?2 <> '' AND COALESCE(json_extract(data, '$.storeId'), '') = ''
               AND lower(replace(COALESCE(json_extract(data, '$.storeName'), json_extract(data, '$.store'), ''), ' ', '')) = ?2)
        ORDER BY rowid DESC LIMIT 60`).bind(storeId, storeKey(name)).all()) });
  }
  if (q.get('recent')) return json({ jobs: jobsIn(await db.prepare(`SELECT data FROM jobs ORDER BY rowid DESC LIMIT 150`).all()) });

  await bridge(ctx, me);
  if (docsOn(env)) await seedDocs(db, me);
  const [last, prev, mute, from] = await db.batch([
    db.prepare(`SELECT COALESCE(max(id), 0) AS n FROM talk_messages`),
    db.prepare(`${MSG} WHERE id IN (SELECT max(id) FROM talk_messages WHERE kind NOT IN ('gone', 'mark') GROUP BY room)`),
    db.prepare(`SELECT room FROM talk_mute WHERE email = ?1`).bind(me.email),
    db.prepare(`SELECT CAST(v AS INTEGER) AS n FROM talk_state WHERE k = 'marks_from'`),
  ]);
  const left = await leftOf(db), unread = await unreadOf(db, me.email), off = new Set((mute.results || []).map((r) => r.room));
  return json({
    on: true, sites: sitesOn(env), links: linksOf(env), ...(docsOn(env) ? { docs: await turnCount(db, me.email) } : {}), me: { email: me.email, name: me.name }, staff: me.staff, last: last.results[0].n, vapid: (await vapidOf(db)).pub, marksFrom: from.results[0].n,
    rooms: Object.entries(ROOMS).map(([id, n]) => { const p = (prev.results || []).find((m) => m.room === id); return { id, name: n, unread: unread[id] || 0, left: left[id] || 0, mute: off.has(id), last: p ? { author: p.author, text: p.text, at: p.at } : null }; }),
  });
}

export async function onRequestPost(ctx) {
  const { request, env, data } = ctx, me = await staffOf(env, data);
  if (me.off) return json({ error: 'off', message: '업무 메신저가 꺼져 있어요' }, 403);
  if (me.res) return me.res;
  // 다른 사이트가 폼으로 흉내 낸 요청은 이 형식을 보낼 수 없다
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'bad_request' }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too_big', message: '글이 너무 길어요' }, 413);
  const p = parse(raw), f = p && Object.hasOwn(OPS, p.op) && OPS[p.op];
  if (!f || (['create', 'act', 'say'].includes(p.op) && !isRid(p.rid))) return json({ error: 'bad_request', message: '요청을 읽지 못했어요' }, 400);
  if (typeof p.text === 'string') p.text = maskSecrets(p.text);
  if (p.quiet && docsOn(env)) me.mode = 'quiet';   // 테스트 메신저에서만: 직원 알림 없이 저장
  try { return await f(ctx, me, p, env.JOBS_DB); } catch (e) { return failed(e); }
}

const roomOf = (r) => { if (!ROOMS[r]) throw new RegError('bad_request', '방을 다시 골라 주세요'); return r; };
const mailOf = (me, name) => me.people.filter((u) => u.name && u.name === name).map((u) => u.email);

/** 이미 업무에 이어진 글의 표시 */
const LINKED = ['job', 'step', 'end'];
const OPS = {
  async create(ctx, me, p, db) {
    // 대화방 글에서 만든 업무면 그 글을 "등록됨"으로 바꾼다. AI 는 누가 먼저 등록한 글을 또 등록하지 않는다
    const src = p.msgId ? await textMsg(db, p.msgId) : null;
    if (p.ai && !src) throw new RegError('bad_request', '글을 찾지 못했어요');
    // AI 등록은 글을 쓴 사람이 한 것으로 적는다 (다른 사람이 "AI로 등록"을 눌러도)
    const by = p.ai ? { email: src.email, name: src.author } : me, now = Date.now(), jobs = buildJobs(p, by.name, now);
    if (p.ai && src.state === 'job' && src.jobId !== jobs[0].id) throw new RegError('already', '이미 등록된 글이에요', 409);
    const ids = JSON.stringify(jobs.map((j) => j.id)), n = jobs.length;
    // 묶음 하나로 저장 → 품목이 여러 개여도, 업무와 글도, 전부 들어가거나 전부 안 들어간다
    const res = await db.batch([
      ...jobs.map((j) => db.prepare(
        `INSERT INTO jobs (id, data, mtime, version, saved_at)
           SELECT ?1, ?2, ?3, 1, ?3 WHERE NOT EXISTS (SELECT 1 FROM deleted_jobs WHERE id = ?1)
         ON CONFLICT(id) DO NOTHING RETURNING id`).bind(j.id, JSON.stringify(j), now)),
      ...jobs.map((j, i) => msgStmt(db, { rid: p.rid + (i ? '-' + i : ''), room: roomFor(j), kind: 'job', email: by.email, author: by.name, text: j.thread[0].text, jobId: j.id, photos: i ? [] : (j.thread[0].attachments || []).map((a) => a.key), at: now }, { id: j.id, data: JSON.stringify(j) })),
      db.prepare(`SELECT data FROM jobs WHERE id IN (SELECT value FROM json_each(?1))`).bind(ids),
      ...(src ? markStmts(db, src, { state: 'job', jobId: jobs[0].id, by: me.name }, { id: jobs[0].id, data: JSON.stringify(jobs[0]) }) : []),
    ]);
    const saved = (res[n * 2].results || []).map((x) => parse(x.data)).filter(Boolean), fresh = res.slice(0, n).some((r) => (r.results || []).length);
    if (!saved.length) throw new RegError('deleted', '이미 삭제된 업무예요', 410);
    if (fresh) {
      const j = saved[0], room = roomFor(j);
      ctx.waitUntil(notify(ctx.env, me.mode, { room, from: me.email, title: (p.ai ? '확인 요청 · ' : '') + (j.asUrgency === 'now' ? '장사 멈춤 · ' : '') + j.storeName + ' · ' + ROOMS[room], body: (p.ai ? 'AI가 ' + by.name + ' 님 글을 읽고 등록했어요. 매장과 품목, 수량을 확인해 주세요. ' : me.name + ': ') + jobs.map((x) => x.thread[0].text).join(', '), tag: 'job-' + j.id, url: roomUrl(room, j.id), must: mailOf(me, whoOf(j)) }));
    }
    return json({ ok: true, jobs: saved, dup: !fresh });
  },

  async act(ctx, me, p, db) {
    if (p.action === 'installed' || p.action === 'trouble' || p.action === 'quoted' || p.action === 'ask' || p.action === 'undo') throw new RegError('bad_request', '알 수 없는 처리예요');
    const r = await actOnJob(db, { ...p, ai: false, quiet: false }, me.name, me.email);
    if (!r.dup) ctx.waitUntil(notify(ctx.env, me.mode, { room: r.room, from: me.email, title: r.job.storeName + ' · ' + ROOMS[r.room], body: me.name + ': ' + r.text, tag: 'job-' + r.job.id, url: roomUrl(r.room, r.job.id), must: p.action === 'assign' || p.action === 'check' ? mailOf(me, whoOf(r.job)) : [] }));
    return json({ ok: true, job: r.job, dup: r.dup });
  },

  /** 견적서 화면에서 저장한 견적을 업무에 잇는다. 번호·금액·유효기간은 화면이 보낸 말이 아니라 저장된 견적에서 읽는다 */
  async quoted(ctx, me, p, db) {
    if (!linksOf(ctx.env).quote) throw new RegError('off', '견적서 화면이 아직 이어져 있지 않아요', 403);
    await ensureQuotes(db);
    const r = await db.prepare(`SELECT id, no, data FROM quotes WHERE id = ?1 AND removed = 0`).bind(String(p.quoteId || '').slice(0, 80)).first(); if (!r) throw new RegError('deleted', '지워진 견적이에요', 410);
    const q = cleanQuote(parse(r.data)), x = await actOnJob(db, { action: 'quoted', rid: p.rid, jobId: p.jobId, quoteId: r.id, quoteNo: r.no, valid: q.valid, amount: totals(q).total }, me.name, me.email);
    return json({ ok: true, job: x.job });
  },

  async say(ctx, me, p, db) {
    const room = roomOf(p.room), text = String(p.text || '').replace(/\u0000/g, '').trim().slice(0, 2000), photos = (Array.isArray(p.photos) ? p.photos : []).filter(isPhotoKey).slice(0, 10);
    if (!text && !photos.length) throw new RegError('need_text', '내용을 적어 주세요');
    const r = await msgStmt(db, { rid: p.rid, room, kind: 'text', email: me.email, author: me.name, text, photos, at: Date.now() }).all(), fresh = ((r.results || [])[0] || {}).id;
    if (fresh) ctx.waitUntil(notify(ctx.env, me.mode, { room, from: me.email, title: ROOMS[room], body: me.name + ': ' + (text || '사진 ' + photos.length + '장'), tag: 'room-' + room, url: roomUrl(room) }));
    const id = fresh || ((await db.prepare(`SELECT id FROM talk_messages WHERE rid = ?1 AND email = ?2`).bind(p.rid, me.email).first()) || {}).id;
    if (!id) throw new RegError('deleted', '이미 지운 글이에요', 410);
    if (fresh && room !== 'ideas' && text && !worthReading(text)) await db.batch(markStmts(db, { id, room }, { state: 'chat', by: '' }));   // "네", "." 같은 글
    return json({ ok: true, id, dup: !fresh });
  },

  async mark(ctx, me, p, db) {
    const m = await textMsg(db, p.id); if (!m) throw new RegError('deleted', '이미 지운 글이에요', 410);
    if (!['chat', 'done'].includes(p.state)) throw new RegError('bad_request', '알 수 없는 처리예요');
    if (LINKED.includes(m.state)) throw new RegError('already', '이미 업무로 등록된 글이에요', 409);
    await db.batch(markStmts(db, m, { state: p.state, by: me.name }));
    return json({ ok: true });
  },

  /** 글 하나를 AI 가 읽는다. 업무가 아니면 여기서 표시하고, 업무면 읽은 칸을 돌려준다 */
  async ai(ctx, me, p, db) {
    const m = await textMsg(db, p.id); if (!m) throw new RegError('deleted', '이미 지운 글이에요', 410);
    if (LINKED.includes(m.state)) throw new RegError('already', '이미 업무로 등록된 글이에요', 409);
    const r = await runQwen(ctx.env, { feature: 'talk-read', maxTokens: 200, temperature: 0, timeoutMs: 25000, messages: [{ role: 'system', content: aiPrompt(me.staff) }, { role: 'user', content: '[' + ROOMS[m.room] + ' 방] ' + forAi(m.text) }] });
    if (!r.ok) return json({ ok: false, reason: r.reason, message: r.message });
    const a = readAi(r.text, me.staff, m.text); if (!a) return json({ ok: false, reason: 'unclear', message: 'AI가 이 글을 분류하지 못했어요' });
    if (a.t !== 'work') await db.batch(markStmts(db, m, a.t === 'change' ? { state: 'change', note: a.store, by: 'AI' } : a.t === 'step' || a.t === 'done' ? { state: 'pick', note: JSON.stringify(a), by: 'AI' } : { state: 'chat', by: 'AI' }));
    return json({ ok: true, read: a, text: m.text });
  },

  /** 진행·완료 보고를 고른 업무에 적는다. 보고한 사람은 글을 쓴 사람이다 */
  async report(ctx, me, p, db) {
    const m = await textMsg(db, p.id); if (!m) throw new RegError('deleted', '이미 지운 글이에요', 410);
    const a = m.state === 'pick' && parse(m.note), id = String(p.jobId || '').slice(0, 120); if (!a) throw new RegError('already', '이미 업무에 적은 글이에요', 409);
    const cur = await db.prepare(`SELECT data FROM jobs WHERE id = ?1`).bind(id).first(), job = cur && parse(cur.data); if (!job) throw new RegError('deleted', '삭제된 업무예요', 410);
    // 두 사람이 함께 눌러도 한 번만 적히게 먼저 자리를 잡는다. 적지 못하면 되돌린다
    if (!(await db.prepare(`UPDATE talk_marks SET state = 'step', job_id = ?2 WHERE msg_id = ?1 AND state = 'pick' RETURNING msg_id`).bind(m.id, id).first())) throw new RegError('already', '이미 업무에 적은 글이에요', 409);
    let r = null, left = ''; const also = [], lost = (Array.isArray(p.lost) ? p.lost : []).slice(0, 5).map((x) => String(x).slice(0, 60));
    const write = async (job, id) => {
      let r = null;
      const steps = reportSteps(job, a, m.text, Date.now()), open = openRoots(job), rootId = open.length > 1 ? open[open.length - 1].threadId : '';
      for (const [i, s] of steps.entries()) {
        const last = i === steps.length - 1;
        // 요청이 여러 개면 메모는 맨 나중 요청에 적고, 완료는 사람이 고르게 둔다
        try { r = await actOnJob(db, { ...s, ...(last && rootId ? { rootId } : {}), rid: 'airep' + crypto.randomUUID().replaceAll('-', '').slice(0, 24), jobId: id, ai: true, msgId: m.id, quiet: true, photos: parse(m.photos) || [] }, m.author, m.email); break; } catch (e) {
          if (last || !(e instanceof RegError) || ['deleted', 'busy', 'already_done', 'not_supported'].includes(e.code)) throw e;
          if (a.t === 'done') left = left || e.message;
        }
      }
      return r;
    };
    try { r = await write(job, id); } catch (e) { await db.prepare(`UPDATE talk_marks SET state = 'pick', job_id = '' WHERE msg_id = ?1 AND state = 'step'`).bind(m.id).run(); throw e; }
    // 매장이 여러 곳인 보고: 나머지 업무에도 적는다. 하나가 안 되어도 앞의 것은 그대로 두고 이름을 남긴다
    for (const x of [...new Set((Array.isArray(p.also) ? p.also : []).map(String))].filter((y) => y !== id).slice(0, 4)) {
      const c = await db.prepare(`SELECT data FROM jobs WHERE id = ?1`).bind(x).first(), o = c && parse(c.data); if (!o) { lost.push('삭제된 업무'); continue; }
      try { also.push((await write(o, x)).job); } catch (e) { console.error('[talk] report', x, e && e.message); lost.push(o.storeName); }
    }
    if (lost.length) left = [left, lost.join(', ') + '에는 적지 못했어요'].filter(Boolean).join(' · ');
    await db.batch(markStmts(db, m, { state: isDone(r.job) && also.every(isDone) ? 'end' : 'step', jobId: id, note: left, by: me.name }));
    return json({ ok: true, job: r.job, also, left });
  },
  async undo(ctx, me, p, db) {
    const m = await textMsg(db, p.id); if (!m || !['step', 'end'].includes(m.state)) throw new RegError('deleted', '이미 취소한 글이에요', 410);
    const r = await actOnJob(db, { action: 'undo', rid: 'aiundo' + crypto.randomUUID().replaceAll('-', '').slice(0, 24), jobId: m.jobId, msgId: m.id, quiet: true }, me.name, me.email);
    // 한 글이 여러 매장의 업무에 적혔으면 모두 되돌린다. 그 뒤에 다른 기록이 붙은 업무는 그대로 둔다
    for (const x of (await db.prepare(`SELECT id FROM jobs WHERE id <> ?1 AND instr(data, ?2) > 0`).bind(m.jobId, `"msgId":${m.id}`).all()).results || []) {
      try { await actOnJob(db, { action: 'undo', rid: 'aiundo' + crypto.randomUUID().replaceAll('-', '').slice(0, 24), jobId: x.id, msgId: m.id, quiet: true }, me.name, me.email); } catch (e) { if (!(e instanceof RegError)) throw e; }
    }
    await db.batch([...markStmts(db, m, { state: '', jobId: m.jobId, by: me.name }), db.prepare(`DELETE FROM talk_marks WHERE msg_id = ?1`).bind(m.id)]);
    return json({ ok: true, job: r.job });
  },

  /** 내 글만. 업무 글은 지울 수 없다 (업무 기록이라서) */
  async del(ctx, me, p, db) {
    const id = Number(p.id) || 0;
    const r = await db.prepare(`DELETE FROM talk_messages WHERE id = ?1 AND email = ?2 AND kind = 'text' RETURNING room`).bind(id, me.email).all();
    if (!(r.results || []).length) throw new RegError('not_mine', '내가 쓴 글만 지울 수 있어요', 403);
    await db.prepare(`DELETE FROM talk_marks WHERE msg_id = ?1`).bind(id).run();
    // 다른 사람 화면에서도 사라지게 "지움" 한 줄을 남긴다 (내용은 없음)
    await msgStmt(db, { rid: 'gone-' + id, room: r.results[0].room, kind: 'gone', email: me.email, author: '', text: String(id), at: Date.now() }).all();
    return json({ ok: true });
  },

  async read(ctx, me, p, db) {
    await db.prepare(`INSERT INTO talk_reads (email, room, last_id) VALUES (?1, ?2, ?3) ON CONFLICT(email, room) DO UPDATE SET last_id = max(last_id, excluded.last_id)`).bind(me.email, roomOf(p.room), Number(p.id) || 0).run();
    return json({ ok: true });
  },

  async sub(ctx, me, p, db) {
    const s = p.sub || {}, k = s.keys || {};
    if (!okEndpoint(s.endpoint) || !okKeys(k.p256dh, k.auth)) throw new RegError('bad_request', '이 브라우저에서는 알림을 켤 수 없어요');
    // 한 휴대폰을 다른 직원이 이어 쓰면 알림도 새 직원에게 간다
    await db.prepare(`INSERT INTO talk_push (endpoint, email, p256dh, auth, label, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label`)
      .bind(s.endpoint, me.email, k.p256dh, k.auth, String(p.label || '').slice(0, 40), Date.now()).run();
    return json({ ok: true });
  },
  async unsub(ctx, me, p, db) { await db.prepare(`DELETE FROM talk_push WHERE endpoint = ?1`).bind(String(p.endpoint || '')).run(); return json({ ok: true }); },
  async mute(ctx, me, p, db) {
    const room = roomOf(p.room);
    await (p.on ? db.prepare(`INSERT INTO talk_mute (email, room) VALUES (?1, ?2) ON CONFLICT DO NOTHING`) : db.prepare(`DELETE FROM talk_mute WHERE email = ?1 AND room = ?2`)).bind(me.email, room).run();
    return json({ ok: true });
  },
  async test(ctx, me, p, db) {
    const s = await db.prepare(`SELECT endpoint, email, p256dh, auth FROM talk_push WHERE endpoint = ?1 AND email = ?2`).bind(String(p.endpoint || ''), me.email).first();
    if (!s) throw new RegError('no_sub', '이 기기의 알림을 먼저 켜 주세요', 409);
    const { sendPush } = await import('../_shared/webpush.js');
    const r = await sendPush(s, { title: '업무 메신저', body: '알림이 잘 와요', tag: 'test', url: '/talk/' }, await vapidOf(db));
    if (r === 'gone') await db.prepare(`DELETE FROM talk_push WHERE endpoint = ?1`).bind(s.endpoint).run();
    if (r !== 'ok') throw new RegError('push_failed', '알림을 보내지 못했어요. 알림을 껐다가 다시 켜 주세요', 502);
    return json({ ok: true });
  },

  /** 휴대폰 앱에 넣을 연결 번호 (5분, 한 번). 로그인된 화면에서만 만들 수 있다 → functions/api/auth/pair.js */
  async pair(ctx, me, p, db) {
    const abc = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', code = [...crypto.getRandomValues(new Uint8Array(32))].filter((b) => b < 248).slice(0, 8).map((b) => abc[b % 31]).join('');
    const now = Date.now();
    await db.batch([
      db.prepare(`DELETE FROM talk_pair WHERE email = ?1 OR expires < ?2`).bind(me.email, now),
      db.prepare(`INSERT INTO talk_pair (hash, email, expires) VALUES (?1, ?2, ?3)`).bind(await sha('pair:' + code), me.email, now + 5 * 60e3),
    ]);
    return json({ ok: true, code });
  },

  /** 설치 확인 링크 (14일). 새로 만들면 같은 업무의 앞 링크는 못 쓴다 */
  async confirm(ctx, me, p, db) {
    const token = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join(''), hash = await sha('ok:' + token), now = Date.now();
    const r = await actOnJob(db, { rid: p.rid, jobId: p.jobId, action: 'ask', to: p.to, qr: p.qr === true }, me.name, me.email, (job, d) => [
      db.prepare(`DELETE FROM talk_confirms WHERE job_id = ?1 AND done_at IS NULL AND EXISTS (SELECT 1 FROM jobs WHERE id = ?1 AND data = ?2)`).bind(job.id, d),
      db.prepare(`INSERT INTO talk_confirms (hash, job_id, asked_by, asked_email, created_at, expires) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM jobs WHERE id = ?2 AND data = ?7)`)
        .bind(hash, job.id, me.name, me.email, now, now + 14 * DAY, d),
    ]);
    if (r.dup) throw new RegError('again', '링크를 다시 만들어 주세요', 409);
    return json({ ok: true, job: r.job, url: new URL('/ok/#' + token, ctx.request.url).toString(), until: kstDay(now + 14 * DAY) });
  },
};
