/** 자동완성 — PC(app/app-03.js)의 window.Autocomplete 와 같은 사용법. 그것이 없는 모바일 화면에서만 쓴다 */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function makeAutocomplete() {
  const reg = {}, st = {}, box = (k, key) => document.getElementById(k + 'Suggest-' + key);
  const pick = (k, key, i) => { const s = st[k + key], x = s && s.r[i]; if (x) reg[k].onPick(x, key); };
  const draw = (k, key) => {
    const el = box(k, key), s = st[k + key], c = reg[k]; if (!el) return;
    el.style.display = '';
    el.innerHTML = s.r.length ? s.r.map((x, i) => `<div data-i="${i}" role="button" style="cursor:pointer;border-bottom:1px solid #F3F4F6;background:${i === s.i ? '#DBEAFE' : '#fff'}">${c.renderItem(x, i === s.i)}</div>`).join('') : `<div style="padding:10px;font-size:13px;color:#4B5563">${esc(c.emptyMessage || '결과 없음')}</div>`;
    // 입력칸의 blur 보다 먼저 고른다. 손가락으로 목록을 밀 때는 고르지 않게 click 을 쓴다
    el.onmousedown = (e) => e.preventDefault();
    el.onclick = (e) => { const d = e.target.closest('[data-i]'); if (d) pick(k, key, +d.dataset.i); };
  };
  return {
    register(k, c) { reg[k] = c; },
    live(k, key, input) { st[k + key] = { r: (reg[k].search((input.value || '').trim(), key) || []).slice(0, reg[k].maxItems || 8), i: 0 }; draw(k, key); },
    hide(k, key) { const el = box(k, key); if (el) el.style.display = 'none'; },
    key(k, key, e) {
      const s = st[k + key]; if (e.key === 'Escape') return this.hide(k, key); if (!s || !s.r.length) return;
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); s.i = Math.max(0, Math.min(s.r.length - 1, s.i + d)); draw(k, key); } else if (e.key === 'Enter') { e.preventDefault(); pick(k, key, s.i); }
    },
  };
}
