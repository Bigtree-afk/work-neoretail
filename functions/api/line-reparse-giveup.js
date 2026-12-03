/**
 * 일회성 유지보수 — 파싱 실패로 'giveup' 처리된 LINE 메시지를 재처리 큐로 되돌림.
 *
 *   POST /api/line-reparse-giveup
 *     Body: { sinceKst?: 'YYYY-MM-DD'(기본 2026-12-01), dryRun?: bool(기본 true), confirm?: bool }
 *     - dryRun(기본): 되돌릴 대상 수만 리포트(변경 없음).
 *     - 실제 실행: dryRun:false + confirm:true 필요.
 *
 * 동작: line_raw_queue 에서 processedStatus==='giveup' 이고 ts>=sinceKst 인 메시지의
 *   처리마크(processedAt/processedStatus/parseAttempts/lastParseError)를 제거 →
 *   다음 파싱 cron 이 재파싱(모델 교체 후 정상 파싱됨). 커서(line_parse_lastrun)도
 *   가장 오래된 대상 ts 직전으로 내려 재파싱 대상에 포함되게 함.
 *
 * 보호: admin_pin(미설정 시 누구나 — line-config 와 동일 정책). 기존 메시지 재파싱만 하므로 저위험.
 */
const RAW_KEY = 'line_raw_queue';
const LASTRUN_KEY = 'line_parse_lastrun';

function json(o, s = 200) {
  return new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
}

async function checkAdmin(env, request) {
  const pin = new URL(request.url).searchParams.get('admin') || '';
  const stored = await env.STORES_KV.get('admin_pin');
  if (!stored) return true;             // admin_pin 미설정 → 오픈(기존 정책)
  return pin && pin === stored;
}

export async function onRequestPost({ request, env }) {
  if (!env.STORES_KV) return json({ error: 'KV not bound' }, 500);
  if (!await checkAdmin(env, request)) return json({ error: 'unauthorized' }, 401);

  let body = {};
  try { body = await request.json(); } catch (_) {}
  const sinceKst = String(body.sinceKst || '2026-12-01');
  const dryRun = body.dryRun !== false;   // 기본 true
  const confirm = body.confirm === true;
  const sinceTs = Date.parse(sinceKst + 'T00:00:00+09:00');
  if (!Number.isFinite(sinceTs)) return json({ error: 'bad_sinceKst', sinceKst }, 400);

  const queue = (await env.STORES_KV.get(RAW_KEY, 'json')) || { items: [] };
  const items = Array.isArray(queue.items) ? queue.items : [];

  const targets = items.filter(m => m && m.processedStatus === 'giveup' && Number(m.ts || 0) >= sinceTs);
  const totalGiveup = items.filter(m => m && m.processedStatus === 'giveup').length;
  const minTs = targets.reduce((a, m) => { const t = Number(m.ts || 0); return (t > 0 && (a === 0 || t < a)) ? t : a; }, 0);
  const sample = targets.slice(0, 5).map(m => ({ at: m.msgAtKst || m.ts, room: m.roomName || m.room, text: String(m.text || '').slice(0, 60) }));

  if (dryRun || !confirm) {
    return json({ ok: true, dryRun: true, sinceKst, wouldReset: targets.length, totalGiveupInQueue: totalGiveup, queueSize: items.length, oldestTargetTs: minTs, sample, note: '실제 실행하려면 { dryRun:false, confirm:true }' }, 200);
  }

  // 실제 실행 — 처리마크 제거
  let reset = 0;
  for (const m of targets) {
    delete m.processedAt; delete m.processedStatus; delete m.parseAttempts; delete m.lastParseError;
    reset++;
  }
  await env.STORES_KV.put(RAW_KEY, JSON.stringify({ ...queue, items }));

  // 커서를 가장 오래된 대상 직전으로 — 재파싱 대상에 포함(fresh 필터 ts>lastRun)
  let newCursor = null;
  if (minTs > 0) {
    const lastRun = Number(await env.STORES_KV.get(LASTRUN_KEY) || '0');
    newCursor = Math.min(lastRun, minTs - 1);
    await env.STORES_KV.put(LASTRUN_KEY, String(newCursor));
  }

  return json({ ok: true, reset, sinceKst, newCursor, sample, note: '다음 파싱 cron(업무시간 매시 45/50/55분)에서 재파싱됩니다.' }, 200);
}

export async function onRequestOptions() { return json({}, 204); }
