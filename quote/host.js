/** work 화면(PC·모바일)에서 견적서를 띄운다. 로그인·매장 검색·자동완성은 그 화면의 것을 빌린다 */
import { mountQuotes } from './editor.js';
import { saveFile } from './pdf.js';
import { makeAutocomplete } from './ac.js';

async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }).catch(() => null);
  if (!r) throw new Error('인터넷 연결을 확인하고 다시 눌러 주세요');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || (r.status === 401 ? '로그인이 필요해요. work 첫 화면에서 로그인한 뒤 다시 열어 주세요' : '처리하지 못했어요. 잠시 뒤에 다시 눌러 주세요'));
  return j;
}
const stores = () => (typeof window.getStores === 'function' ? window.getStores() || [] : []);

export const start = (el, more = {}) => mountQuotes(el, {
  api, save: (b, n) => saveFile(b, n),
  photo: async (u) => { const r = await fetch(u).catch(() => null); return r && r.ok ? r.blob() : null; },
  me: () => { for (const k of ['_currentUserName', '_currentAuthName']) { const n = typeof window[k] === 'function' && window[k](); if (n && n !== '익명') return n; } return ''; },
  searchStores: (q) => (typeof window._searchStores === 'function' ? window._searchStores(q, 8) : []).map((s) => ({ ...s, name: s.name || s.storeName || '' })),
  store: (id) => stores().find((s) => String(s.id) === String(id)),
  ac: window.Autocomplete || makeAutocomplete(),
  linkUrl: (t) => location.origin + '/q/#' + t,
  copy: (s) => navigator.clipboard.writeText(s).catch(() => { throw new Error('복사하지 못했어요. 주소를 길게 눌러 복사해 주세요'); }),
  canShare: (f) => { try { return !!navigator.share && (!f || !!(navigator.canShare && navigator.canShare({ files: [f] }))); } catch (_) { return false; } },
  share: (d) => navigator.share(d), ...more,
});
