/**
 * 관제(ops.neoretail.net)의 새 매장을 work 로 가져오기 (2026-12-30 사용자). 보내는 쪽은 ops-notify.js.
 *
 *   pullNewStores(env)      관제에서 바뀐 매장을 받아, work 에 없는 사업자번호만 stores 끝에 붙인다
 *   schedulePull(context)   _middleware.js 가 직원이 쓰는 동안 부른다. 전체에서 2분에 한 번만 실제로 돈다
 *
 * 넣는 매장: 관제에서 사용 중이고, 거래 중지·폐업이 아니고, 사업자번호가 맞는 곳.
 * 이미 있는 매장은 고치지 않는다. work 에 한 번이라도 있던 사업자번호(ops_pulled)는 지워져도 다시 넣지 않는다.
 * KV 는 동시에 저장하면 한쪽이 사라질 수 있어, 넣은 매장은 5분 뒤 남아 있는지 보고 없으면 다시 붙인다 (지운 기록이 있으면 그대로 둔다).
 * 테스트: node scripts/ops/test.mjs
 */
import { validBiz } from './ops-notify.js';

const EVERY = 2 * 60000;
const RECHECK = 5 * 60000;
const PAGES = 20;
const BLOCKED = new Set(['거래 중지', '거래중지', '폐업', '휴업']);
const CREATE = [
  `CREATE TABLE IF NOT EXISTS ops_pull_state (id INTEGER PRIMARY KEY CHECK (id = 1), since INTEGER NOT NULL DEFAULT 0, after TEXT NOT NULL DEFAULT '',
    next_at INTEGER NOT NULL DEFAULT 0, error TEXT, done_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS ops_pulled (biz_no TEXT PRIMARY KEY, at INTEGER NOT NULL, store TEXT)`, // store: 넣고 아직 확인 전인 매장
  `INSERT OR IGNORE INTO ops_pull_state (id) VALUES (1)`,
];

const t = (v) => (v == null ? '' : String(v).trim());
const digits = (v) => t(v).replace(/\D/g, '');
const nameKey = (v) => t(v).toLowerCase().replace(/\s+/g, ''); // 화면의 _normStoreKey 와 같은 규칙

/** 관제 매장 → work 매장. 넣지 않을 매장이면 null */
export function toWork(x, now, first) {
  const b = validBiz(x && x.biz_no), name = t(x && (x.biz_name || x.sign_name || x.name));
  if (!b || !name || x.enabled === false || BLOCKED.has(t(x.trade_status))) return null;
  const s = {
    id: 'OPS-' + x.ops_site_id, name, ceo: t(x.owner_name), tel: t(x.store_phone),
    biz: `${b.slice(0, 3)}-${b.slice(3, 5)}-${b.slice(5)}`, addr: t(x.address),
    van: '', tid: '', pos: '0', memo: '관제에서 가져옴', status: '거래중', createdAt: now,
  };
  // 처음 한 번은 예전부터 있던 매장이 한꺼번에 오므로 등록일을 비운다 (등록일 순 목록 맨 위를 덮지 않게)
  if (!first) s.storeRegDate = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
  if (t(x.sign_name)) s.signageName = t(x.sign_name);
  return s;
}

async function fetchChanged(env, since, after) {
  const items = [];
  for (let i = 0; i < PAGES; i++) {
    const res = await fetch(`${env.OPS_URL || 'https://ops.neoretail.net'}/v1/service/stores?since=${since}&after=${encodeURIComponent(after)}`, {
      headers: { authorization: `Bearer ${env.OPS_SERVICE_KEY}` }, signal: AbortSignal.timeout(20000),
    });
    if (res.status !== 200) throw new Error('http ' + res.status);
    const b = await res.json();
    if (!Array.isArray(b.items)) throw new Error('bad reply');
    items.push(...b.items);
    const last = b.items[b.items.length - 1];
    if (last) { since = last.updated_at; after = last.ops_site_id; }
    if (!b.next) break;
  }
  return { items, since, after };
}

/** 넣은 매장 수. 차례가 아니거나 열쇠가 없으면 0 */
export async function pullNewStores(env, now = Date.now()) {
  const db = env.JOBS_DB, kv = env.STORES_KV;
  if (!db || !kv || !env.OPS_SERVICE_KEY) return 0;
  for (const q of CREATE) await db.prepare(q).run();
  const state = (await db.prepare('UPDATE ops_pull_state SET next_at = ? WHERE id = 1 AND next_at <= ? RETURNING since, after, done_at').bind(now + EVERY, now).all()).results[0];
  if (!state) return 0;
  try {
    const got = await fetchChanged(env, state.since, state.after);
    const first = !state.done_at;
    const cand = new Map();
    for (const x of got.items) { const s = toWork(x, now, first); if (s && !cand.has(digits(s.biz))) cand.set(digits(s.biz), s); }
    const pulled = new Map((await db.prepare('SELECT biz_no, at, store FROM ops_pulled').all()).results.map((r) => [r.biz_no, r]));
    const due = [...pulled.values()].filter((r) => r.store && r.at <= now - RECHECK);
    const wanted = [...cand].filter(([b]) => !pulled.has(b));
    let adds = [];
    if (wanted.length || due.length) {
      const dead = new Set(((await kv.get('deleted_stores', 'json').catch(() => null)) || []).map((d) => t(d && d.id)));
      const plan = (text) => {
        const cur = JSON.parse(text || 'null'), arr = Array.isArray(cur) ? cur : cur && cur.stores;
        if (!Array.isArray(arr) || !arr.length) throw new Error('stores empty'); // KV 를 잘못 읽은 것일 수 있다 — 아무것도 쓰지 않는다
        const biz = new Set(), ids = new Set(), noBizName = new Set();
        for (const s of arr) {
          if (!s) continue;
          ids.add(t(s.id));
          const b = digits(s.biz || s.bizno);
          if (b.length === 10) biz.add(b); else noBizName.add(nameKey(s.name || s.storeName));
        }
        const add = [], here = [], gone = [];
        for (const [b, s] of wanted) {
          if (biz.has(b)) here.push(b);
          else if (dead.has(s.id) || ids.has(s.id)) gone.push(b);
          else if (!noBizName.has(nameKey(s.name))) add.push(s); // 번호 없이 등록된 같은 이름은 같은 매장일 수 있어 넣지 않는다
        }
        for (const r of due) {
          const s = JSON.parse(r.store);
          if (biz.has(r.biz_no) || ids.has(s.id) || dead.has(s.id)) here.push(r.biz_no); else add.push(s);
        }
        return { add, settled: here.concat(gone), text: Array.isArray(cur) ? JSON.stringify(arr.concat(add)) : JSON.stringify({ ...cur, stores: arr.concat(add) }) };
      };
      const text = await kv.get('stores', 'text');
      let p = plan(text);
      if (p.add.length) {
        const fresh = await kv.get('stores', 'text'); // 쓰기 직전 다시 읽기
        if (fresh !== text) p = plan(fresh);
      }
      if (p.add.length) await kv.put('stores', p.text);
      adds = p.add;
      const save = 'INSERT INTO ops_pulled (biz_no, at, store) SELECT json_extract(value, \'$.b\'), ?, json_extract(value, \'$.s\') FROM json_each(?) WHERE true ON CONFLICT(biz_no) DO UPDATE SET at = excluded.at, store = excluded.store';
      const rows = [...adds.map((s) => ({ b: digits(s.biz), s: JSON.stringify(s) })), ...p.settled.map((b) => ({ b, s: null }))];
      for (let i = 0; i < rows.length; i += 500) await db.prepare(save).bind(now, JSON.stringify(rows.slice(i, i + 500))).run();
    }
    await db.prepare('UPDATE ops_pull_state SET since = ?, after = ?, done_at = ?, error = NULL WHERE id = 1').bind(got.since, got.after, now).run();
    return adds.length;
  } catch (e) {
    await db.prepare('UPDATE ops_pull_state SET error = ? WHERE id = 1').bind(t(e && e.message).slice(0, 100)).run();
    return 0;
  }
}

let lastTry = 0;
export function schedulePull(context) {
  if (!context.env.OPS_SERVICE_KEY || !context.env.JOBS_DB || Date.now() - lastTry < 60000) return;
  lastTry = Date.now();
  context.waitUntil(pullNewStores(context.env).catch((e) => console.error('[ops pull]', e && e.message)));
}
