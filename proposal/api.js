/** 서버와 주고받기 — 로그인은 /api/_middleware.js 가 확인한다 */
async function call(url, opt) {
  let r; try { r = await fetch(url, { credentials: 'same-origin', ...opt }); } catch (_) { throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || (r.status === 401 ? '로그인이 필요해요' : '처리하지 못했어요. 다시 눌러 주세요')), { status: r.status });
  return j;
}
export const list = () => call('/api/proposals');
export const read = (id) => call('/api/proposals?id=' + encodeURIComponent(id));
export const post = (body) => call('/api/proposals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const open = (t) => call('/api/proposal-view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t }) });
export const stores = () => call('/api/stores').then((j) => (j.stores || []).map((s) => ({ name: s.name || '', addr: s.addr || s.address || '' })).filter((s) => s.name));
export const linkOf = (t) => location.origin + '/p/#' + t;
export const DEMO = false;
