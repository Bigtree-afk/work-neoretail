/**
 * 새 매장을 관제(ops.neoretail.net)에 바로 알리기 (2026-12-30 사용자). 매장 원본은 관제에 있다.
 *
 *   noteNewStores(env, stores, by)  알릴 매장을 D1 에 남긴다 (사업자번호가 맞는 것만)
 *   sendNewStores(env)              남은 것을 보낸다. 관제가 받으면 지우고, 못 보내면 남겨 두었다가 다시 (1분 → 최대 1시간 간격)
 *   retryNewStores(context)         _middleware.js 가 직원이 쓰는 동안 1분에 한 번 부른다
 *
 * 관제는 사업자번호가 이미 있으면 아무것도 바꾸지 않으므로 두 번 보내도 괜찮다.
 * 열쇠: Pages 비밀값 OPS_SERVICE_KEY (관제 설정에서 work 서비스로 발급). 없으면 쌓아 두기만 하고, 넣으면 그때 나간다.
 * 테스트: node scripts/ops/test.mjs
 */
const SEND_MAX = 50;
const NEVER = 9e15;
const CREATE = `CREATE TABLE IF NOT EXISTS ops_new_stores (biz_no TEXT PRIMARY KEY, data TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL)`;

/** 국세청 검증번호 규칙에 맞는 10자리면 숫자만, 아니면 '' */
export function validBiz(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length !== 10) return '';
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const sum = w.reduce((a, x, i) => a + Number(d[i]) * x, Math.floor((Number(d[8]) * 5) / 10));
  return (10 - (sum % 10)) % 10 === Number(d[9]) ? d : '';
}

const t = (v) => (v == null ? '' : String(v).trim());

/** work 매장 → 관제 매장 칸. 메모·담당자·장비는 보내지 않는다. */
export function toOps(s, by) {
  const biz_no = validBiz(s.biz || s.bizno), biz_name = t(s.name || s.storeName);
  if (!biz_no || !biz_name) return null;
  const o = { biz_no, biz_name, sign_name: t(s.signageName), owner_name: t(s.ceo), address: t(s.addr || s.address), store_phone: t(s.tel || s.phone), by: t(by) };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v));
}

export async function noteNewStores(env, stores, by) {
  const db = env.JOBS_DB, items = stores.map((s) => toOps(s, by)).filter(Boolean);
  if (!db || !items.length) return 0;
  await db.prepare(CREATE).run();
  const now = Date.now();
  await db.prepare(`INSERT OR IGNORE INTO ops_new_stores (biz_no, data, created_at) SELECT json_extract(value, '$.biz_no'), value, ? FROM json_each(?)`)
    .bind(now, JSON.stringify(items)).run();
  return items.length;
}

export async function sendNewStores(env, now = Date.now()) {
  const db = env.JOBS_DB;
  if (!db || !env.OPS_SERVICE_KEY) return 0;
  await db.prepare(CREATE).run();
  const rows = (await db.prepare(`SELECT biz_no, data, tries FROM ops_new_stores WHERE next_at <= ? ORDER BY created_at LIMIT ${SEND_MAX}`).bind(now).all()).results;
  if (!rows.length) return 0;
  let status = 0, results = null;
  try {
    const res = await fetch((env.OPS_URL || 'https://ops.neoretail.net') + '/v1/service/stores/notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.OPS_SERVICE_KEY}` },
      body: JSON.stringify({ items: rows.map((r) => JSON.parse(r.data)) }),
      signal: AbortSignal.timeout(20000),
    });
    status = res.status;
    const b = await res.json().catch(() => null);
    if (status === 200 && b && Array.isArray(b.results) && b.results.length === rows.length) results = b.results;
  } catch (e) { console.error('[ops notify]', e && e.name); }
  await db.batch(rows.map((r, i) => {
    const x = results && results[i];
    if (x && x.result !== 'invalid') return db.prepare('DELETE FROM ops_new_stores WHERE biz_no = ?').bind(r.biz_no);
    const wait = Math.min(60, 2 ** Math.min(r.tries, 6)) * 60000;
    return db.prepare('UPDATE ops_new_stores SET tries = tries + 1, next_at = ?, error = ? WHERE biz_no = ?')
      .bind(x ? NEVER : now + wait, x ? `invalid ${x.field}` : `http ${status}`, r.biz_no);
  }));
  return results ? rows.length : 0;
}

/** 저장이 끝난 뒤 뒤에서 알린다. 실패해도 매장 저장에는 영향이 없다. */
export async function notifyNewStores(context, stores, by) {
  try {
    if (await noteNewStores(context.env, stores, by)) {
      context.waitUntil(sendNewStores(context.env).catch((e) => console.error('[ops notify]', e && e.message)));
    }
  } catch (e) { console.error('[ops notify]', e && e.message); }
}

let lastTry = 0;
export function retryNewStores(context) {
  if (!context.env.OPS_SERVICE_KEY || !context.env.JOBS_DB || Date.now() - lastTry < 60000) return;
  lastTry = Date.now();
  context.waitUntil(sendNewStores(context.env).catch((e) => console.error('[ops notify]', e && e.message)));
}
