/**
 * 💬 LINE 글을 테스트 메신저에 넣기 (2026-12-29 사용자 결정, 테스트 메신저에만)
 *
 * 부르는 곳은 scripts/talk/test-site/line-feed/api.js 하나다 (테스트 사이트에만 있는 주소).
 *   1) 새 글을 비밀번호·전화번호를 가려서 대화방에 넣는다. 글마다 rid 가 정해져 있어 두 번 들어가지 않는다
 *   2) 넣은 글을 AI 가 읽어 등록·진행·완료로 적는다. 화면이 쓰는 순서(talk/read-core.js)와 같고 하루 상한도 같이 쓴다
 * 휴대폰 알림은 보내지 않는다. LINE 으로 보내는 것도 없다.
 */
import { onRequestGet, onRequestPost } from '../api/talk.js';
import { worthReading } from '../../talk/job-rules.js';
import { mixSites, readFlow, searchProducts } from '../../talk/read-core.js';
import { maskSecrets } from './line-text.js';
import { loadWhitelist } from './auth.js';
import { ensure, msgStmt, parse } from './talk.js';
import { CATEGORIES, ensureProducts, toPublic } from './products.js';
import { briefSites, ensureSites, sitesOn } from './talk-sites.js';

const PER_RUN = 2, TRIES = 3, KEEP = 2 * 864e5;
const BIZ = /\d{3}-\d{2}-\d{5}(?!\d)/g;
/** 비밀번호, 전화번호, 주민번호, 계좌번호를 가린다. 사업자번호와 TID 는 업무에 필요해 남긴다 */
export function maskLine(text) {
  const keep = [], out = maskSecrets(String(text || '').replace(/\u0000/g, '')).replace(BIZ, (b) => '\u0000' + (keep.push(b) - 1) + '\u0000')
    .replace(/(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/g, '(주민번호 가림)')
    .replace(/(?<![\dA-Za-z-])\(?(?:\+?82[-.\s)]{0,2}\(?0?|0)(?:1\d|2|[3-7]\d|50\d)[-.\s)]{0,3}\d{3,4}[-.\s]{0,3}\d{4}(?!\d)/g, '(전화번호 가림)')
    .split('\n').map((l) => (/계좌|은행|농협|예금주/.test(l) ? l.replace(/(?<![\dA-Za-z])\d[\d-]{8,18}\d(?![\dA-Za-z])/g, (n) => (n.replace(/\D/g, '').length >= 10 ? '(계좌번호 가림)' : n)) : l)).join('\n');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}
/** LINE 방 이름 → 메신저 방. 이름을 모르면 전체 방 */
export function roomFor(name) {
  const n = String(name || '').replace(/\s/g, '');
  return /밴|VAN/i.test(n) ? 'van' : /A\/?S/i.test(n) ? 'as' : /장비/.test(n) ? 'sale' : /라벨|용지|소모품/.test(n) ? 'supplies' : /재고/.test(n) ? 'stock' : 'all';
}
/** LINE 이름에 직원 이름이 들어 있으면 그 직원 ("가나테크 홍길동차장") */
export const staffFor = (users, sender) => users.find((u) => u.name && u.name === sender) || users.find((u) => u.name && u.name.length >= 3 && String(sender || '').replace(/\s/g, '').includes(u.name)) || null;

/**
 * @param env   테스트 사이트와 같은 바인딩 (JOBS_DB, STORES_KV, AI …)
 * @param items LINE 글 [{ id, ts, room, sender, text }]
 * @param state { from: 이 시각부터, seen: [넣은 글], wait: [[메신저 글 번호, 메일, 시도]] }  → 새 state 를 돌려준다
 */
export async function feedLine(env, items, state, now = Date.now()) {
  const db = env.JOBS_DB, users = ((await loadWhitelist(env)).data.users || []).map((u) => ({ name: String(u.name || '').trim(), email: String(u.email || '').trim().toLowerCase() })).filter((u) => u.email);
  if (!users.length) throw new Error('직원 명단이 없어요');
  await ensure(db);
  const rooms = parse(((await db.prepare(`SELECT v FROM talk_state WHERE k = 'line_rooms'`).first()) || {}).v) || {};   // LINE 방 번호 → 이름
  const from = Math.max(Number(state.from) || now, now - KEEP), had = new Set(state.seen || []), wait = [...(state.wait || [])];
  const live = items.filter((x) => x && x.id && Number(x.ts) >= from && Number(x.ts) <= now + 6e4);
  let added = 0; const seen = live.filter((x) => had.has(x.id)).map((x) => x.id);
  for (const x of live.filter((y) => !had.has(y.id)).sort((a, b) => a.ts - b.ts)) {
    const text = maskLine(x.text).trim().slice(0, 2000), who = staffFor(users, x.sender);
    if (text) {
      const r = await msgStmt(db, { rid: 'line-' + x.id, room: roomFor(rooms[x.room]), kind: 'text', email: who ? who.email : 'line', author: who ? who.name : String(x.sender || 'LINE').slice(0, 40), text, at: Number(x.ts) }).all(), fresh = ((r.results || [])[0] || {}).id;
      // 지난번에 넣기만 하고 끊긴 글이면 이어서 읽는다
      const id = fresh || ((await db.prepare(`SELECT m.id FROM talk_messages m LEFT JOIN talk_marks k ON k.msg_id = m.id WHERE m.rid = ?1 AND k.msg_id IS NULL`).bind('line-' + x.id).first()) || {}).id;
      if (fresh) added++;
      if (id && !wait.some((w) => w[0] === id)) { wait.push([id, who ? who.email : users[0].email, 0]); }
    }
    seen.push(x.id);
  }
  // 등록·처리는 메신저 서버의 같은 문을 지난다: 규칙, 하루 상한, 두 번 등록 막기가 그대로 걸린다
  const later = [], ctx = (email, url, init) => ({ env, data: { nsUser: { email } }, waitUntil: (p) => later.push(p), request: new Request('https://talk.invalid/api/talk' + url, init) });
  const answer = async (res) => { const j = await res.json(); if (!res.ok) { const e = new Error(j.message || 'error'); e.code = j.error; throw e; } return j; };
  let stores = null, products = null; const left = [], done = []; let stop = '';
  const loadStores = async () => {
    if (stores) return stores;
    const [s, d] = await Promise.all(['stores', 'deleted_stores'].map((k) => env.STORES_KV.get(k).then(parse))), gone = new Set((d || []).map((x) => String((x && x.id) || x)));
    const raw = (s || []).filter((x) => x && x.id && !gone.has(String(x.id))).map((x) => ({ id: String(x.id), name: x.name || x.storeName || '', address: x.address || x.addr || '', bizNo: x.bizNo || x.biz || x.bizno || '', aliases: Array.isArray(x.aliases) ? x.aliases : [] }));
    if (!sitesOn(env)) return (stores = raw);
    await ensureSites(db); return (stores = mixSites(raw, await briefSites(db)));
  };
  const loadProducts = async () => { await ensureProducts(db); const eq = new Set(CATEGORIES.filter((c) => c.equipment).map((c) => c.name)); products = ((await db.prepare(`SELECT data, version, updated_at FROM products`).all()).results || []).map((x) => toPublic(x)).filter((p) => p && p.name && !p.hidden && eq.has(p.category)); };
  for (const [i, w] of wait.entries()) {
    if (stop || i >= PER_RUN) { left.push(w); continue; }
    const [id, email, tries] = w, post = (b) => onRequestPost(ctx(email, '', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...b, quiet: true }) })).then(answer);
    try {
      const m = await db.prepare(`SELECT text FROM talk_messages WHERE id = ?1 AND kind = 'text'`).bind(id).first(); if (!m) continue;   // 그사이 지운 글
      if (!worthReading(m.text)) { await post({ op: 'mark', id, state: 'chat' }); done.push([id, 'chat']); continue; }
      if (!products) await loadProducts();
      const r = await readFlow(id, [], { fresh: true, post, stores: loadStores, find: (q, n) => searchProducts(products, q, n), jobsAt: (s) => onRequestGet(ctx(email, '?storeId=' + encodeURIComponent(s.id) + '&name=' + encodeURIComponent(s.name))).then(answer).then((x) => x.jobs) });
      if (r.reason === 'site_limit' || r.reason === 'account_limit' || r.reason === 'off') { stop = r.reason; left.push(w); }   // 한도가 다시 차면 이어서 읽는다
      else if (r.why && tries + 1 < TRIES) left.push([id, email, tries + 1]);
      else done.push([id, r.why ? r.reason : 'ok']);
    } catch (e) {
      if (e.code === 'already' || e.code === 'deleted') continue;
      console.error('[line-feed]', id, e && e.message);
      if (tries + 1 < TRIES) left.push([id, email, tries + 1]);   // 끝내 못 읽으면 "아직 등록 안 됨"으로 남아 사람이 누른다
    }
  }
  await Promise.allSettled(later);
  return { state: { from, seen, wait: left.slice(-300) }, added, done, stop };
}
