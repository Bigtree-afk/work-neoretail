/* ═══════════════════════════════════════════════════════════════════════
 * 🚚 택배방 메시지 읽기 + 매장 맞추기 (순수 계산 — 화면·네트워크 없음)
 *   LINE 택배방은 메시지 두 종류로 돈다.
 *     요청:     "햇살마트 포스용지3박스 요청"
 *     발송완료: "-----2026.12.22 가나완료 / - 햇살마트 포스2, 무선1 / - 달빛마트 포스1 …" (가나 = 보낸 업체)
 *   발송완료는 적는 모양이 거의 정해져 있어 코드로 읽는다. AI(Qwen)는 코드가 매장을
 *   확신하지 못한 줄에서 후보 중 하나를 고를 때만 쓴다 (functions/api/delivery.js).
 *   테스트: node scripts/delivery/test.mjs
 * ═══════════════════════════════════════════════════════════════════════ */
(function (root) {
  // 보낸 업체 이름은 코드에 적어 두지 않고 머리줄("가나완료")에서 읽는다
  const bare = (s) => s.replace(/^-+\s*/, '').replace(/^[\d.\s]+/, '').trim();
  const viaOf = (head) => { const m = /([가-힣A-Za-z&]+)\s*완료/.exec(head); return m ? m[1] : (/^[가-힣A-Za-z&]{2,8}$/.test(bare(head)) ? bare(head) : ''); };
  // 무성 = 무선 오타. 프라이스텍 = 노란색 바코드 = 노랑 라벨 (직원들이 섞어 부름)
  const ITEM = /(포스|무선|무성|이동\s*단말기?|단말기?|프라이스텍|노란색?\s*바코[드트](?:롤지)?|노[란랑]색?\s*라벨지?)\s*(?:용지)?(?:\s*A4)?\s*(\d+)?\s*(박스|box|롤|봉지|묶음)?/gi;
  const kindOf = (w) => /포스/.test(w) ? 'pos' : /무선|무성|단말/.test(w) ? 'van' : 'tag';
  const TYPE = { pos: '소모품/POS용지', van: '소모품/단말용지', tag: '소모품/프라이스텍' };
  const UNIT = { pos: '박스', van: '박스', tag: '롤' };
  // 용지가 아닌 것(장비·AS)이 섞인 줄은 소모품으로 등록하지 않는다
  const NOT_PAPER = /\bAS\b|리더기|스캐너|키보드|프린터|토스|프론트|장비|커버|계수기|단말기\s*\d*\s*(?:대|box|박스)/i;

  /** 품목들 뽑기 → { store, items:[{kind,qty,unit}] } | null(품목 없음) */
  function splitLine(s) {
    ITEM.lastIndex = 0;
    let m, first = -1; const items = [];
    while ((m = ITEM.exec(s))) {
      if (m.index === ITEM.lastIndex) ITEM.lastIndex++;
      if (!m[2] && !/용지|바코|라벨|프라이스텍/.test(m[0])) continue;   // 숫자도 '용지'도 없으면 상호의 일부일 수 있음
      if (first < 0) first = m.index;
      const kind = kindOf(m[1]);
      items.push({ kind, qty: Number(m[2] || 0), unit: /롤/.test(m[3] || '') ? '롤' : /박스|box/i.test(m[3] || '') ? '박스' : (m[3] || UNIT[kind]) });
    }
    if (first < 0) {
      const b = /^(.*?)\s*(\d+)\s*(박스|box)/i.exec(s);                  // "햇살마트 3박스" — 품목이 안 적힘
      return b ? { store: b[1].trim(), items: [{ kind: '', qty: Number(b[2]), unit: '박스' }] } : null;
    }
    return { store: s.slice(0, first).replace(/[-:/\s]+$/, '').trim(), items };
  }

  const isShipment = (text) => /^\s*-{3,}/m.test(String(text || '')) && /\d/.test(text);
  const isRequest = (text) => !isShipment(text) && /요청|보내|부탁|발주|필요/.test(text) && /용지|바코|라벨|프라이스텍/.test(text);

  /** 발송완료 메시지 → [{ line, via, store, items, notPaper }] */
  function parseShipment(text) {
    const out = []; let via = '';
    for (let ln of String(text || '').split('\n')) {
      ln = ln.trim();
      if (!ln || /^\*/.test(ln)) continue;
      if (/^-{3,}/.test(ln) || /^\d{2,4}\.\d/.test(ln)) {                 // 머리줄: 날짜 + 업체
        via = viaOf(ln) || via;
        ln = bare(ln);
        if (!splitLine(ln) || /완료|없음/.test(ln)) continue;             // "26.12.21 햇살마트 8박스 발송" 은 내용 줄로도 읽음
      }
      let segs = [ln];
      const a = /^(.{1,14}?)\s*-\s*>\s*(.*)$/.exec(ln);
      if (a) {
        const list = a[2].split(/\s*\/\s*|,\s*(?=[가-힣]+[^,]*\s[가-힣])/), head = splitLine(list[0]);
        if (head && head.store) { via = a[1].trim(); segs = list; }        // "가나 -> 햇살마트 포스1 / 달빛마트 포스2" (앞이 업체)
        else segs = [a[1] + ' ' + a[2]];                                   // "햇살마트 -> 포스 10" (앞이 매장)
      }
      for (let s of segs) {
        s = s.replace(/^[-·\s]+/, '').trim();
        if (!s) continue;
        const own = /\(\s*([가-힣A-Za-z]+)\s*(?:출고|발송)[^)]*\)/.exec(s);
        const v = own ? own[1] : via;
        const body = own ? s.replace(own[0], '').trim() : s;
        const p = splitLine(body);
        const notPaper = NOT_PAPER.test(body) && !/용지/.test(body);
        if (!p && !notPaper) continue;
        const store = ((p && p.store) || body).replace(/\s*(?:에서|으로)$/, '');
        out.push({ line: s, via: v, store, items: notPaper ? [] : p.items, notPaper });
      }
    }
    return out;
  }

  // ── 매장 맞추기 ──────────────────────────────────────────────────────
  const core = (s) => String(s || '').replace(/주식회사|\(주\)|㈜|유한회사|농업회사법인|\(유\)|\(개인\)/g, '').toLowerCase().replace(/[\s()·,.\-/]/g, '');
  function lcs(a, b) {                                                     // 가장 긴 공통 조각 (2글자 이상만)
    let best = 0;
    for (let i = 0; i < a.length; i++) for (let k = Math.max(2, best + 1); i + k <= a.length; k++) { if (b.includes(a.slice(i, i + k))) best = k; else break; }
    return best;
  }
  function buildIndex(stores) {
    return (stores || []).filter((s) => s && s.id && !/폐업|^X/.test(s.name || '')).map((s) => ({
      id: s.id, name: s.name || '', addr: s.addr || s.address || '',
      names: [...new Set([s.name, s.signageName, ...(Array.isArray(s.aliases) ? s.aliases : [])].map(core).filter(Boolean))],
      where: String(s.addr || s.address || '').replace(/\s/g, '') + core(s.name),
    }));
  }
  /**
   * @param ctx.used   { storeId: 예전 소모품 건수 }   자주 보내는 매장에 약간의 가산
   * @param ctx.open   { storeId: true }              아직 안 끝난 소모품 등록이 있는 매장에 가산
   * @returns [{ id, name, addr, score, cover }] 점수순
   */
  function rankStores(text, index, ctx) {
    const used = (ctx && ctx.used) || {}, open = (ctx && ctx.open) || {};
    const toks = String(text || '').toLowerCase().replace(/[()·,.\-/]/g, ' ').split(/\s+/).filter((t) => t && !/^(주식회사|주)$/.test(t));
    const total = toks.reduce((n, t) => n + t.length, 0) || 1;
    const res = [];
    for (const s of index) {
      let hit = 0, nameHit = 0;
      for (const t of toks) {
        let b = 0;
        for (const c of s.names) { if (c.includes(t)) { b = t.length; break; } b = Math.max(b, lcs(t, c)); }
        const w = s.where.includes(t) ? t.length : lcs(t, s.where);
        hit += b >= w ? b : w * 0.9;
        nameHit += b;
      }
      if (nameHit < 2) continue;
      const cover = hit / total;
      const score = cover + 0.15 * Math.min(1, nameHit / Math.min(...s.names.map((c) => c.length)))
        + 0.08 * Math.min(4, Math.log2(1 + (used[s.id] || 0))) + (open[s.id] ? 0.25 : 0);
      res.push({ id: s.id, name: s.name, addr: s.addr, score, cover, open: !!open[s.id] });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, 8);
  }
  /** 코드만으로 확신할 수 있나 */
  const isSure = (c) => !!(c.length && c[0].cover >= 0.85 && (c.length < 2 || c[0].score - c[1].score >= 0.12));

  // ── 확인 화면에 보일 줄 만들기 ────────────────────────────────────────
  const DAY = 86400000;
  const kstDay = (ms) => new Date(Number(ms) + 9 * 3600000).toISOString().slice(0, 10);
  const jobKind = (j) => /POS용지/.test(j.type) ? 'pos' : /단말용지/.test(j.type) ? 'van' : /프라이스텍/.test(j.type) ? 'tag' : '';
  const jobQty = (j) => parseInt(j.supplyQty, 10) || 0;                    // 모바일 등록은 "1 박스" 처럼 글자로 저장됨

  /** 직원이 전에 확인한 이름 중 비슷한 것 (AI 에게 보여 줄 사례) */
  function similarNames(text, names, limit) {
    const k = core(text); const out = [];
    if (!k) return out;
    for (const n of names || []) {
      const nk = core(n.written); if (!nk) continue;
      const r = lcs(k, nk) / Math.min(k.length, nk.length);
      if (r >= 0.5) out.push([r, n]);
    }
    return out.sort((a, b) => b[0] - a[0]).slice(0, limit || 3).map((x) => x[1]);
  }

  /**
   * @param o.messages [{ id, ts, sender, text }] 택배방 메시지
   * @param o.stores / o.jobs   화면이 이미 갖고 있는 목록
   * @param o.names    [{ written, storeId, storeName }]   직원이 확인한 이름
   * @param o.handled  Set(rowKey)      이미 확인한 줄
   * @param o.picks    { rowKey: storeId }  AI 가 고른 매장
   * @param o.isDone   (job) => bool
   * @param o.sinceMs  이 시각 이후의 발송완료만 보여 줌
   */
  function buildRows(o) {
    const index = o.index || buildIndex(o.stores);
    const byId = new Map(index.map((s) => [s.id, s]));
    const isDone = o.isDone || ((j) => /^(완료|처리완료|done)$/.test(j.status || ''));
    const supplies = (o.jobs || []).filter((j) => j && jobKind(j));
    const used = {};
    for (const j of supplies) if (j.storeId) used[j.storeId] = (used[j.storeId] || 0) + 1;
    const handled = o.handled || new Set(), picks = o.picks || {};
    const msgs = (o.messages || []).slice().sort((a, b) => a.ts - b.ts);

    const rows = [], seen = new Set(), claimed = new Set();
    for (const m of msgs) {
      if (!isShipment(m.text) || m.ts < (o.sinceMs || 0)) continue;
      const day = kstDay(m.ts), dup = {};
      for (const r of parseShipment(m.text)) {
        if (r.notPaper) continue;
        // 같은 목록을 고쳐서 다시 올리는 날이 있다 → 같은 날 같은 업체의 같은 줄은 한 번만
        const same = day + '|' + r.via + '|' + r.line.replace(/\s/g, '');
        if (!dup[same] && seen.has(same)) continue;
        dup[same] = true; seen.add(same);
        const open = {};
        for (const j of supplies) if (j.storeId && !isDone(j) && Number(j.createdAt) > m.ts - 14 * DAY) open[j.storeId] = true;
        const cands = rankStores(r.store, index, { used, open });
        const examples = similarNames(r.store, o.names, 3);
        for (const n of examples) {
          const s = byId.get(n.storeId);
          if (s && !cands.some((c) => c.id === s.id)) cands.push({ id: s.id, name: s.name, addr: s.addr, score: 0, cover: 0, open: !!open[s.id] });
        }
        const sureStore = isSure(cands);
        r.items.forEach((it, i) => {
          const key = m.id + '#' + r.line.replace(/\s/g, '') + '#' + i;
          if (handled.has(key)) return;
          const pick = picks[key];
          const storeId = sureStore ? cands[0].id : (pick && byId.has(pick) ? pick : '');
          rows.push({
            key, msgId: m.id, ts: m.ts, day, sender: m.sender || '', line: r.line, via: r.via, written: r.store,
            kind: it.kind || 'pos', qty: it.qty, unit: it.unit, cands, examples, storeId,
            how: sureStore ? 'sure' : (storeId ? 'ai' : 'none'),
            clear: !!it.kind && it.qty > 0,                                // 품목과 수량이 다 적혀 있나
            used: cands.map((c) => used[c.id] || 0),
          });
        });
      }
    }
    for (const row of rows) Object.assign(row, planFor(row, supplies, isDone, claimed));
    return rows;
  }

  /** 매장이 정해진 줄을 어떻게 처리할지: 기존 등록 완료 / 이미 끝남 / 새로 등록 */
  function planFor(row, supplies, isDone, claimed) {
    if (!row.storeId) return { plan: 'pick', jobId: '' };
    const d0 = Date.parse(row.day + 'T00:00:00Z');
    const near = supplies.filter((j) => j.storeId === row.storeId && jobKind(j) === row.kind && !claimed.has(j.id));
    const open = near.filter((j) => !isDone(j) && Number(j.createdAt) > row.ts - 14 * DAY)
      .sort((a, b) => (jobQty(b) === row.qty) - (jobQty(a) === row.qty) || a.createdAt - b.createdAt)[0];
    if (open) { claimed.add(open.id); return { plan: 'finish', jobId: open.id, jobQty: jobQty(open) }; }
    const done = near.find((j) => isDone(j) && jobQty(j) === row.qty
      && Math.abs(Date.parse((j.shipDate || kstDay(j.createdAt)) + 'T00:00:00Z') - d0) <= 3 * DAY);
    if (done) { claimed.add(done.id); return { plan: 'already', jobId: done.id }; }
    return { plan: 'new', jobId: '' };
  }

  /** 발송 기록이 아직 없는 요청 (마지막 발송완료보다 먼저 올라온 것만) */
  function openRequests(o, shippedRows) {
    const index = o.index || buildIndex(o.stores);
    const ships = (o.messages || []).filter((m) => isShipment(m.text));
    const last = ships.reduce((t, m) => Math.max(t, m.ts), 0);
    const shipped = [];
    for (const m of ships) for (const r of parseShipment(m.text)) shipped.push({ ts: m.ts, id: (rankStores(r.store, index, {})[0] || {}).id, k: core(r.store) });
    const chosen = new Set((shippedRows || []).filter((r) => r.storeId).map((r) => r.storeId));
    const out = [];
    for (const m of o.messages || []) {
      if (!isRequest(m.text) || m.ts > last || m.ts < (o.sinceMs || 0)) continue;
      const p = splitLine(m.text.replace(/\s*\n\s*/g, ' ')); if (!p || !p.store) continue;
      const top = rankStores(p.store, index, {})[0], k = core(p.store);
      const hit = shipped.some((s) => s.ts > m.ts && ((top && s.id === top.id) || (k.length > 2 && (s.k.includes(k) || k.includes(s.k) || lcs(s.k, k) >= 4))));
      if (!hit && !(top && chosen.has(top.id))) out.push({ ts: m.ts, sender: m.sender || '', text: m.text });
    }
    return out;
  }

  const api = { buildRows, planFor, openRequests, similarNames, kstDay, jobKind, jobQty,  parseShipment, splitLine, isShipment, isRequest, buildIndex, rankStores, isSure, core, TYPE, UNIT };
  root.DeliveryMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
