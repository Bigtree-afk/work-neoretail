/**
 * 💬 업무 메신저 서버 공용 (2026-12-23) — 스위치, 표, 직원 확인, 알림 보내기, 업무에 기록 붙이기
 *
 * 스위치 wrangler.toml TALK
 *   "off"   아무것도 읽거나 쓰지 않는다
 *   "admin" 관리자 계정(ADMIN_EMAILS)만 쓴다 — 실제 휴대폰으로 먼저 써 볼 때
 *   "on"    등록된 직원 모두
 * 작업 저장소가 D1 일 때만 켜진다. 표는 작업과 같은 D1(work-jobs)에 처음 쓸 때 만든다 (작업 표는 안 바꿈).
 */
import { jobsUseD1, mtimeMs } from './jobs-d1.js';
import { loadWhitelist, isAllowed, ADMIN_EMAILS } from './auth.js';
import { newVapid, sendPush } from './webpush.js';
import { RegError, applyAction, canShip, isRid, roomOf, threadIdOf } from '../../talk/job-rules.js';

export const json = (obj, status = 200, extra) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) },
});
export const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
export const talkMode = (env) => { const m = String((env && env.TALK) || '').trim().toLowerCase(); return (m === 'on' || m === 'admin') && jobsUseD1(env) ? m : 'off'; };

const TABLES = [
  // 대화 글. 업무 등록·처리도 글 한 줄로 남는다. rid 가 같으면 두 번 들어가지 않는다
  `CREATE TABLE IF NOT EXISTS talk_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, rid TEXT NOT NULL UNIQUE, room TEXT NOT NULL, kind TEXT NOT NULL,
     email TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, job_id TEXT NOT NULL DEFAULT '', photos TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS talk_messages_room ON talk_messages (room, id)`,
  `CREATE TABLE IF NOT EXISTS talk_reads (email TEXT NOT NULL, room TEXT NOT NULL, last_id INTEGER NOT NULL, PRIMARY KEY (email, room))`,
  `CREATE TABLE IF NOT EXISTS talk_push (endpoint TEXT PRIMARY KEY, email TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS talk_mute (email TEXT NOT NULL, room TEXT NOT NULL, PRIMARY KEY (email, room))`,
  // 서버가 스스로 만드는 값: 알림 열쇠
  `CREATE TABLE IF NOT EXISTS talk_state (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  // 새로 들어온 업무 번호를 온 순서대로 쌓는다 → 방에 한 줄로 옮기고 지운다 (talk.js bridge).
  // jobs 의 줄 번호는 맨 끝 업무를 지우면 다시 쓰이므로, 줄 번호로 "그 뒤에 온 것"을 찾으면 빠뜨린다
  `CREATE TABLE IF NOT EXISTS talk_new (n INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL)`,
  `CREATE TRIGGER IF NOT EXISTS talk_jobs_ai AFTER INSERT ON jobs BEGIN INSERT INTO talk_new (job_id) VALUES (new.id); END`,
  // 휴대폰 연결 번호, 설치 확인 링크 — 번호와 링크 그대로는 저장하지 않고 SHA-256 만 남긴다
  `CREATE TABLE IF NOT EXISTS talk_pair (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS talk_tries (at INTEGER NOT NULL, who TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS talk_confirms (hash TEXT PRIMARY KEY, job_id TEXT NOT NULL, asked_by TEXT NOT NULL, asked_email TEXT NOT NULL, created_at INTEGER NOT NULL,
     expires INTEGER NOT NULL, photos INTEGER NOT NULL DEFAULT 0, done_at INTEGER, done_by TEXT, done_req TEXT)`,
  // 글마다 업무로 등록했는지. state: job 등록됨 · chat 업무 아님 · change 등록된 업무의 변경(아직 반영 전) · done 반영함
  //   · pick 진행·완료 보고인데 어느 업무인지 모름(note 는 읽은 내용) · step 보고를 업무에 적음(note 는 끝내지 못한 까닭) · end 보고로 업무를 완료함.
  // 줄이 없으면 "아직 등록 안 됨". 이 기능을 켜기 전의 글은 표시하지 않는다 (marks_from)
  `CREATE TABLE IF NOT EXISTS talk_marks (msg_id INTEGER PRIMARY KEY, state TEXT NOT NULL, job_id TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL, at INTEGER NOT NULL)`,
  `INSERT INTO talk_state (k, v) VALUES ('marks_from', CAST(strftime('%s', 'now') AS INTEGER) * 1000) ON CONFLICT(k) DO NOTHING`,
  // 방을 큰 업무마다 나누기 전의 "장비·설치" 방 → 설치 / 장비 판매. 옮긴 뒤에는 할 일이 없다
  ...['install', 'sale'].flatMap((r) => ['talk_reads (email, room, last_id) SELECT email, ?, last_id FROM talk_reads', 'talk_mute (email, room) SELECT email, ? FROM talk_mute'].map((s) => `INSERT OR IGNORE INTO ${s.replace('?', `'${r}'`)} WHERE room = 'equip'`)),
  `UPDATE talk_messages SET room = CASE WHEN EXISTS (SELECT 1 FROM jobs j WHERE j.id = talk_messages.job_id AND (json_extract(j.data, '$.big') = 'install' OR json_extract(j.data, '$.lineCategory') = 'open_store')) THEN 'install' ELSE 'sale' END WHERE room = 'equip'`,
  `DELETE FROM talk_reads WHERE room = 'equip'`, `DELETE FROM talk_mute WHERE room = 'equip'`,
];
const ready = new WeakSet();
export async function ensure(db) {
  if (ready.has(db)) return;
  await db.batch(TABLES.map((s) => db.prepare(s)));
  ready.add(db);
}

/** 직원 확인. 명단에서 빠진 사람은 세션이 남아 있어도 바로 막는다 */
export async function staffOf(env, data) {
  const email = data && data.nsUser && data.nsUser.email;
  if (!email) return { res: json({ error: 'login_required' }, 401, { 'x-ns-auth': 'required' }) };
  const wl = await loadWhitelist(env), admin = ADMIN_EMAILS.includes(email), mode = talkMode(env);
  if (!isAllowed(wl, email)) return { res: json({ error: 'login_required' }, 401, { 'x-ns-auth': 'required' }) };
  if (mode === 'off' || (mode === 'admin' && !admin)) return { off: true, res: json({ on: false }) };
  const users = Array.isArray(wl.data && wl.data.users) ? wl.data.users : [];
  const me = users.find((u) => u && String(u.email || '').trim().toLowerCase() === email);
  await ensure(env.JOBS_DB);
  return {
    email, admin, mode, name: String((me && me.name) || '').trim() || email.split('@')[0],
    staff: [...new Set(users.map((u) => String((u && u.name) || '').trim()).filter(Boolean))],
    people: users.map((u) => ({ email: String((u && u.email) || '').trim().toLowerCase(), name: String((u && u.name) || '').trim() })).filter((u) => u.email),
  };
}

export async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** 알림 열쇠: 처음 한 번 서버가 만들어 D1 에 둔다. 동시에 만들어도 먼저 들어간 하나만 쓴다 */
export async function vapidOf(db) {
  const get = () => db.prepare(`SELECT v FROM talk_state WHERE k = 'vapid'`).first();
  let r = await get();
  if (!r) { await db.prepare(`INSERT INTO talk_state (k, v) VALUES ('vapid', ?1) ON CONFLICT(k) DO NOTHING`).bind(JSON.stringify(await newVapid())).run(); r = await get(); }
  return parse(r.v);
}

/**
 * 알림 보내기 (저장이 끝난 뒤, 응답을 기다리게 하지 않고)
 * @param o { room, from(email), title, body, tag, url, must:[email], only:[email] }  only: 있으면 이 사람들에게만.  must: 그 방 알림을 꺼도 받는 사람(담당이 된 직원 등)
 */
export async function notify(env, mode, o, fetcher) {
  if (mode === 'quiet') return 0;   // 테스트 메신저에 알림 없이 올리는 샘플 글
  const db = env.JOBS_DB, wl = await loadWhitelist(env);
  const [subs, mute] = await db.batch([
    db.prepare(`SELECT endpoint, email, p256dh, auth FROM talk_push WHERE email <> ?1`).bind(o.from || ''),
    db.prepare(`SELECT email FROM talk_mute WHERE room = ?1`).bind(o.room),
  ]);
  const quiet = new Set((mute.results || []).map((r) => r.email)), must = new Set(o.only || o.must || []);
  const to = (subs.results || []).filter((s) => isAllowed(wl, s.email) && (!o.only || must.has(s.email)) && (mode === 'on' || ADMIN_EMAILS.includes(s.email)) && (!quiet.has(s.email) || must.has(s.email)));
  if (!to.length) return 0;
  const vapid = await vapidOf(db), gone = []; let ok = 0;
  const payload = { title: o.title.slice(0, 80), body: o.body.slice(0, 180), tag: o.tag, url: o.url };
  await Promise.all(to.map(async (s) => { const r = await sendPush(s, payload, vapid, fetcher); if (r === 'gone') gone.push(s.endpoint); else if (r === 'ok') ok++; }));
  if (gone.length) await db.prepare(`DELETE FROM talk_push WHERE endpoint IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(gone)).run();
  return ok;
}

/** 대화 글 넣기 문장. guard 가 있으면 그 작업이 정확히 그 내용으로 저장된 때만 넣는다 */
export function msgStmt(db, m, guard) {
  const v = [m.rid, m.room, m.kind, m.email, m.author, m.text, m.jobId || '', JSON.stringify(m.photos || []), m.at];
  const cols = `INSERT INTO talk_messages (rid, room, kind, email, author, text, job_id, photos, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9`;
  return guard
    ? db.prepare(`${cols} WHERE EXISTS (SELECT 1 FROM jobs WHERE id = ?10 AND data = ?11) ON CONFLICT(rid) DO NOTHING RETURNING id`).bind(...v, guard.id, guard.data)
    : db.prepare(`${cols} WHERE true ON CONFLICT(rid) DO NOTHING RETURNING id`).bind(...v);
}

const RETRY = 6;
/**
 * 작업 하나에 기록을 붙이고 대화 글을 함께 저장한다.
 * version 이 그대로일 때만 고치고, 그사이 바뀌었으면 다시 읽어 붙인다. 업무와 글은 한 묶음이라 하나만 남지 않는다.
 * @param extra (job) => D1 문장들. 같은 묶음에 넣는다
 * @param at 기록에 적을 시각. 사라진 기록을 되살릴 때만 넣는다 (없으면 지금)
 */
export async function actOnJob(db, p, who, email, extra, at) {
  const id = String(p.jobId || '').slice(0, 120);
  if (!id || !isRid(p.rid)) throw new RegError('bad_request', '업무를 다시 골라 주세요');
  for (let i = 0; i < RETRY; i++) {
    const [row, dead] = await db.batch([
      db.prepare(`SELECT data, version FROM jobs WHERE id = ?1`).bind(id),
      db.prepare(`SELECT thread_id FROM deleted_threads WHERE thread_id IN (?1, ?2)
                  UNION SELECT thread_id FROM deleted_thread_children WHERE thread_id = ?2`).bind(threadIdOf(p.rid), String(p.rootId || '')),
    ]);
    const cur = (row.results || [])[0], job = cur && parse(cur.data);
    if (!job) throw new RegError('deleted', '삭제된 업무예요', 410);
    if ((dead.results || []).length) throw new RegError('deleted', '삭제된 기록이에요', 410);
    const now = Date.now(), r = applyAction(job, p, who, at || now);
    if (!r.changed) return { job, dup: true };
    // 저장된 시각보다 항상 뒤로 → 직원 PC 시계가 조금 빨라도 이 기록이 옛 것으로 밀리지 않는다
    r.job.updatedAt = Math.max(now, mtimeMs(job) + 1);
    const data = JSON.stringify(r.job), added = r.job.thread.find((e) => e.threadId === threadIdOf(p.rid));
    const room = roomOf(r.job);
    const res = await db.batch([
      db.prepare(`UPDATE jobs SET data = ?1, mtime = ?2, version = version + 1, saved_at = ?3 WHERE id = ?4 AND version = ?5 RETURNING version`)
        .bind(data, r.job.updatedAt, now, id, cur.version),
      ...(p.quiet ? [] : [msgStmt(db, { rid: p.rid, room, kind: 'step', email, author: who, text: added.text, jobId: id, photos: (added.attachments || []).map((a) => a.key), at: now }, { id, data })]),
      ...(extra ? extra(r.job, data) : []),
    ]);
    if ((res[0].results || []).length) return { job: r.job, dup: false, text: added.text, room, msgId: p.quiet ? 0 : ((res[1].results || [])[0] || {}).id };
    await new Promise((ok) => setTimeout(ok, 15 + Math.random() * 40 * (i + 1)));   // 다른 사람이 먼저 저장함 → 다시 읽는다
  }
  throw new RegError('busy', '여러 명이 함께 저장하고 있어요. 다시 눌러 주세요', 503);
}
/**
 * 매장이 누른 설치 확인 되살리기. work 화면은 업무를 통째로 저장하므로, 확인 전 내용을 들고 있던 화면이 바로 뒤에
 * 저장하면 확인이 사라진다. 직원 기록은 그 직원의 메신저가 다시 보내지만 매장 화면은 이미 닫혔을 수 있어 서버가 한다.
 * 작업을 저장한 뒤 그 작업들만 본다 (functions/api/jobs.js). 직원이 일부러 지운 확인은 되살리지 않는다.
 */
export async function restoreInstalls(env, jobs) {
  if (talkMode(env) === 'off') return 0;
  const db = env.JOBS_DB, ids = (Array.isArray(jobs) ? jobs : []).filter((j) => j && j.id && !j.installOkAt && canShip(j)).map((j) => String(j.id));
  if (!ids.length) return 0;
  await ensure(db);
  const lost = (await db.prepare(
    `SELECT c.job_id, c.done_at, c.done_by, c.done_req FROM talk_confirms c JOIN jobs j ON j.id = c.job_id
      WHERE c.job_id IN (SELECT value FROM json_each(?1)) AND c.done_at IS NOT NULL AND json_extract(j.data, '$.installOkAt') IS NULL`).bind(JSON.stringify(ids)).all()).results || [];
  let n = 0;
  for (const c of lost) {
    try { if (!(await actOnJob(db, { ...parse(c.done_req), jobId: c.job_id, action: 'installed' }, c.done_by, 'store:' + c.job_id, null, c.done_at)).dup) n++; } catch (e) { if (!(e instanceof RegError && e.code === 'deleted')) console.error('[talk] 설치 확인 되살리기', e && e.message); }
  }
  return n;
}
export const failed = (e) => {
  if (e instanceof RegError) return json({ error: e.code, message: e.message }, e.status);
  console.error('[talk]', e && e.message);
  return json({ error: 'save_failed', message: '저장하지 못했어요. 다시 눌러 주세요' }, 500);
};
