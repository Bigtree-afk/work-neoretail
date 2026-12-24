/**
 * 📝 업무 메신저 — 업무 규칙 모음 (2026-12-23)
 *
 * 화면(talk/) · 서버(functions/api/talk.js) · 테스트(scripts/talk/test.mjs)가 같이 쓴다.
 * 저장소·네트워크·화면을 건드리지 않는 순수 계산만 둔다. 저장 여부는 서버가 이 규칙으로 최종 판단한다.
 *
 * 작업 모양은 기존 화면(m/as, app/supplies-reg.js)과 같다 → 메신저에서 만든 업무도 기존 목록에 그대로 보인다.
 */

export const KINDS = { as: 'A/S', supplies: '용지·라벨', equip: '장비 출고' };
/** 대화방. 업무 종류와 이름이 같은 방에 그 업무의 글이 쌓인다. all 과 ideas 는 업무가 없는 방 */
export const ROOMS = { all: '전체', as: 'A/S', supplies: '용지·라벨', equip: '장비·설치', ideas: '메신저 개선 요청' };

/** app/supplies-reg.js 의 품목과 같은 type·단위 */
export const ITEMS = [
  { type: '소모품/POS용지',   label: '3" POS용지',     unit: '박스' },
  { type: '소모품/단말용지',   label: '2" 단말용지',     unit: '박스' },
  { type: '소모품/가격라벨',   label: '40×23 가격라벨',  unit: '롤' },
  { type: '소모품/프라이스텍', label: '70×35 프라이스텍', unit: '롤' },
  { type: '소모품/저울라벨',   label: '58×40 저울라벨',  unit: '박스' },
  { type: '소모품/기타',       label: '기타',           unit: '개' },
];
export const ITEM_BY = Object.fromEntries(ITEMS.map((i) => [i.type, i]));
export const MODES = { support: '지원', prepaid: '선불', postpaid: '후불' };
export const URGENCY = { now: '장사를 못 하고 있음', today: '오늘 안에', later: '천천히' };
export const AS_HOW = ['전화', '원격', '방문', '택배'];
export const SHIP_HOW = ['택배', '직접 전달'];
/** 장비를 보내는 방법. 직배는 담당을 정하고, 배정받은 사람이 일정을 적는다 */
export const SEND = { parcel: '택배 발송', direct: '직배' };
export const EQUIP_HOW = { parcel: '택배', direct: '직배' };
export const COND = { new: '신품', used: '중고' };
export const phoneText = (n) => String(n || '').replace(/^(02|0\d{2,3}?)(\d{3,4})(\d{4})$/, '$1-$2-$3');
export const GRADES = ['상', '중', '하'];   // 중고 등급 (선택). 직원에게만 보인다 — 매장이 보는 equipText 에는 넣지 않는다
export const ROLES = ['사장', '점장', '직원'];

// ── 시각 (KST) ─────────────────────────────────────────────────────────
const KST = 9 * 3600 * 1000;
export const kstStamp = (ms) => new Date(ms + KST).toISOString().slice(0, 16).replace('T', ' ');
export const kstDay = (ms) => new Date(ms + KST).toISOString().slice(0, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const mdLabel = (d) => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));

// ── 매장 검색: m-core.js · app/app-02.js 의 _scoreStore / _searchStores 와 같은 규칙 ──
//    (세 곳이 항상 같아야 한다. scripts/talk/test.mjs 가 m-core.js 와 결과를 비교한다)
export function normalizeSearch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(주\)|\(유\)|\(합\)|\(재\)|\(사\)/g, '')
    .replace(/주식회사|유한회사|합자회사|합명회사|유한책임회사|재단법인|사단법인/g, '')
    .replace(/[()[\]{}<>「」]/g, '')
    .replace(/[._\-·/\\,'"!?@#%&*+=:;|~`]/g, '')
    .replace(/\s+/g, '');
}
/** 매장 식별 키 — 법인 표기를 남긴다 (검색용과 구분) */
export const storeKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

export function scoreStore(s, tokens) {
  const norm = storeKey;
  const name = norm(s.name || s.storeName), nameCore = normalizeSearch(s.name || s.storeName);
  const addr = norm(s.address || s.addr);
  const bizNo = String(s.bizNo || s.biz || s.bizno || '').replace(/\D/g, '');
  const ceo = norm(s.ceo || s.ceoName), code = norm(s.code);
  const aliases = (Array.isArray(s.aliases) ? s.aliases : []).map(norm);
  let score = 0, matchedTokens = 0;
  for (const t of tokens) {
    const nt = norm(t); if (!nt) continue;
    const dt = String(t).replace(/\D/g, '');
    let hit = false;
    if (name === nt) { score += 10; hit = true; } else if (name.includes(nt)) { score += 4; hit = true; }
    const ntCore = normalizeSearch(t);
    if (ntCore && nameCore.startsWith(ntCore)) { score += 6; hit = true; }
    if (aliases.some((a) => a === nt)) { score += 8; hit = true; } else if (aliases.some((a) => a.includes(nt))) { score += 3; hit = true; }
    if (addr.includes(nt)) { score += 2; hit = true; }
    if (code && code.includes(nt)) { score += 3; hit = true; }
    if (dt.length >= 3 && bizNo.includes(dt)) { score += (bizNo === dt ? 9 : 2); hit = true; }
    if (ceo.includes(nt)) { score += 1; hit = true; }
    if (hit) matchedTokens++;
  }
  if (matchedTokens === tokens.length && tokens.length >= 2) score += 5;
  return { score, matchedTokens };
}
export function searchStores(stores, val, limit = 8) {
  if (!val || !String(val).trim()) return [];
  const tokens = String(val).trim().split(/[\s/,·;|]+/).filter((t) => t.length > 0);
  if (!tokens.length) return [];
  return (stores || []).map((s) => ({ s, ...scoreStore(s, tokens) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.matchedTokens - a.matchedTokens)
    .slice(0, limit).map((x) => x.s);
}

// ── 비밀번호로 보이는 글 (알리기만 하고 막지는 않는다) ─────────────────────
export const looksSecret = (t) => /(비밀번호|비번|패스워드|암호|password|passwd|\bpw\b)\s*(은|는|이|가)?\s*[:=]?\s*[A-Za-z0-9!@#$%^&*]{4,}/i.test(String(t || ''));

// ── 작업 읽기 ─────────────────────────────────────────────────────────
/** 메신저가 다루는 업무만: 'as' | 'supplies' | 'equip' | ''
 *  m-core classifyJobCategory 의 순서를 따르고, 거기서 소모품으로 보는 장비출고만 따로 뗀다 */
export function kindOf(j) {
  const lc = String((j && j.lineCategory) || '').toLowerCase();
  if (/^(pos_as|van_as|device_mgmt|as_pos)$/.test(lc)) return 'as';
  if (lc === 'equip_out') return 'equip';
  if (/^(label|delivery)$/.test(lc)) return 'supplies';
  if (/^(open_store|new_open|newopen|van_doc|churn)$/.test(lc)) return '';
  const all = lc + ' ' + String((j && (j.type || j.category)) || '').toLowerCase();
  if (/장비출고/.test(all) && !/van_doc|open_store/.test(lc)) return 'equip';
  if (/label|equip_out|delivery|라벨|영수증|프라이스텍|소모품|택배/.test(all)) return 'supplies';
  if (/van_doc|밴서류|van.*(신규|재신고|정산|계약|변경)|open_store|오픈|신규|new_open|newopen|churn|폐업|매각|해지|이탈/.test(all)) return '';
  return 'as';   // 나머지는 기존 화면도 A/S 로 보여 준다
}

/**
 * 번호(threadId)가 없는 옛 기록에 번호를 붙인다 (m-core _threadMigrate 와 같은 묶기).
 * 번호는 작업 id + 순서로 정해, 여러 번 읽어도 같은 번호가 나온다.
 */
export function normThread(job) {
  const src = Array.isArray(job && job.thread) ? job.thread : [];
  const out = []; let lastRoot = null;
  src.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const e = { ...raw };
    e.status = !e.status || e.status === '접수' ? '요청접수' : e.status;
    if (e.threadId && e.parentId !== undefined) {
      if (e.parentId === null && e.status === '요청접수') lastRoot = e.threadId;
      out.push(e); return;
    }
    const nid = e.threadId || 'TR-' + job.id + '-m' + i;
    if (e.status === '요청접수') { e.threadId = nid; e.parentId = null; lastRoot = nid; } else {
      if (!lastRoot) {
        lastRoot = 'TR-' + job.id + '-m' + i + 'r';
        out.push({ ts: e.ts || '', author: e.author || '담당자', status: '요청접수', text: '(이전 요청)', threadId: lastRoot, parentId: null });
      }
      e.threadId = nid; e.parentId = lastRoot;
    }
    out.push(e);
  });
  return out;
}
export const rootsOf = (thread) => thread.filter((e) => e.parentId == null);
const kidsOf = (thread, id) => thread.filter((e) => e.parentId === id);
export const rootDone = (thread, id) => kidsOf(thread, id).some((k) => k.status === '완료');
const DONE = /^(완료|처리완료|done)$/;
export function isDone(j) {
  if (!j) return false;
  if (DONE.test(String(j.status || ''))) return true;
  const th = normThread(j), roots = rootsOf(th);
  return roots.length > 0 && roots.every((r) => rootDone(th, r.threadId));
}

/** 화면에 보일 단계 이름 */
export function stageOf(j) {
  if (isDone(j)) return '완료';
  const kids = normThread(j).filter((e) => e.parentId != null);
  if (kindOf(j) === 'supplies') return j.regPrepAt ? '발송 준비' : '요청';
  if (kindOf(j) === 'equip') return j.installAskedAt ? '설치 확인 대기' : j.shippedAt ? '출고함' : j.regPrepAt ? '출고 준비' : isDirect(j) && j.scheduleDate ? '일정 잡힘' : isDirect(j) && whoOf(j) ? '담당 정함' : '요청';
  if (kids.some((k) => k.status === '진행' && !k.regStep)) return '처리 중';
  return whoOf(j) ? '담당 정함' : '접수';
}
export function whoOf(j) {
  const th = normThread(j), open = rootsOf(th).filter((r) => !rootDone(th, r.threadId));
  return (open.length ? open : rootsOf(th)).map((r) => r.assignee).find(Boolean) || j.engineer || j.assignee || '';
}
export const isDirect = (j) => kindOf(j) === 'equip' && j.sendBy === 'direct';
/** 직배 일정 '12/26 14:00' (없으면 빈 글) */
export const planText = (j) => (isDirect(j) && isDay(String(j.scheduleDate || '')) ? mdLabel(j.scheduleDate) + (j.scheduleTime ? ' ' + j.scheduleTime : '') : '');
export const needsDeposit = (j) => kindOf(j) === 'supplies' && j.supplyMode === 'prepaid' && !j.depositConfirmedAt && !j.arPaid;
const qtyNum = (v) => parseInt(String(v == null ? '' : v).replace(/,/g, ''), 10) || 0;   // 모바일 등록은 "1 박스" 처럼 저장됨

/** 아직 모르는 것 (노란 표시) */
export function missingOf(j) {
  if (isDone(j)) return [];
  const m = [];
  if (!j.storeId) m.push('매장 확인');
  if (kindOf(j) === 'as') { if (!whoOf(j)) m.push('담당 미정'); if (j.regVia && !j.asUrgency) m.push('급한 정도'); } else if (kindOf(j) === 'equip') {
    if (isDirect(j) && !j.shippedAt) { if (!whoOf(j)) m.push('담당 미정'); else if (!j.scheduleDate) m.push('일정 미정'); }
    if (j.shippedAt && !j.installAskedAt) m.push('설치 확인 요청 전');
  } else {
    if (!qtyNum(j.supplyQty)) m.push('수량 확인');
    if (needsDeposit(j)) m.push('입금 확인');
  }
  return m;
}
const equipLine = (e, staff) => (e.condition && COND[e.condition] ? COND[e.condition] + (staff && e.grade ? '(' + e.grade + ')' : '') + ' ' : '') + e.name + ' ' + (qtyNum(e.qty) || 1) + '대';
export const equipText = (j) => (Array.isArray(j.equipment) ? j.equipment : []).filter((e) => e && e.name).map((e) => equipLine(e)).join(', ');
export function titleOf(j) {
  if (kindOf(j) === 'equip') return equipText(j) || '장비 출고';
  if (kindOf(j) !== 'supplies') return 'A/S';
  const it = ITEM_BY[j.type], q = qtyNum(j.supplyQty);
  const name = j.type === '소모품/기타' && j.supplyEtcName ? j.supplyEtcName : it ? it.label : String(j.type || '').replace('소모품/', '') || '소모품';
  return name + (q ? ' ' + q.toLocaleString('ko-KR') + (j.supplyUnit || (it && it.unit) || '') : '');
}
const doneMs = (j) => { for (const v of [j.completedAt, j.doneAt, j.createdAt]) { const n = Number(v) || Date.parse(v); if (n) return n; } return 0; };
/** 미완료 먼저(등록 최신순) → 완료(완료 최신순) — 전 메뉴 공통 정렬과 같다 */
export function jobSort(a, b) {
  const x = isDone(a), y = isDone(b);
  if (x !== y) return x ? 1 : -1;
  const reg = (j) => Number(j.createdAt) || Date.parse(j.createdAt) || 0;
  return x ? doneMs(b) - doneMs(a) : reg(b) - reg(a);
}

// ── 등록 ──────────────────────────────────────────────────────────────
const str = (v, max) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, max);
export class RegError extends Error { constructor(code, message, status) { super(message); this.code = code; this.status = status || 400; } }
const fail = (code, message, status) => { throw new RegError(code, message, status); };

/** 사진은 DB 에 넣지 않는다. 사진 보관소의 이름(key)만 남기고, 볼 때는 로그인해야 열리는 주소를 쓴다 */
export const isPhotoKey = (k) => /^images\/\d{4}\/\d{2}\/[a-f0-9]{32}\.jpg$/.test(String(k || ''));
export const photoUrl = (k) => '/api/file?key=' + encodeURIComponent(k);
export function photosOf(p, who, now) {
  return [...new Set((Array.isArray(p.photos) ? p.photos : []).map(String).filter(isPhotoKey))].slice(0, 10)
    .map((key) => ({ kind: 'image', key, url: photoUrl(key), uploadedAt: new Date(now).toISOString(), uploadedBy: who }));
}

/** 요청 번호. 같은 번호로 여러 번 보내도 한 번만 저장된다 */
export const isRid = (r) => typeof r === 'string' && /^[a-z0-9]{12,40}$/.test(r);
export const jobIdOf = (rid, i) => 'JOB-T' + rid.toUpperCase() + (i ? '-' + i : '');
export const threadIdOf = (rid, i) => 'TR-talk-' + rid + (i ? '-' + i : '');

/**
 * 등록 내용 → 저장할 작업들 (용지·라벨은 품목 하나가 작업 하나)
 * @param p   { rid, kind, store:{id,name,address,bizNo}, contactName, contactPhone, text, urgency, assignee, items:[{type,qty,etcName}], mode, amount, fromJobId,
 *              sendBy:'parcel'|'direct', equip:[{category,name,model,condition,grade,qty,productId}] }
 * @param who 저장하는 직원 이름 (서버가 로그인 계정에서 정한다)
 */
export function buildJobs(p, who, now) {
  if (!isRid(p && p.rid)) fail('bad_request', '요청 번호가 올바르지 않아요');
  if (!KINDS[p.kind]) fail('need_kind', '업무를 골라 주세요');
  const st = p.store && typeof p.store === 'object' ? p.store : {};
  const storeId = str(st.id, 80), known = !!storeId;
  const contactName = str(p.contactName, 40), contactPhone = str(p.contactPhone, 30);
  let storeName = str(st.name, 100);
  if (known && !storeName) fail('need_store', '매장을 다시 골라 주세요');
  if (!known && !storeName && !contactPhone) fail('need_store', '매장을 고르거나, 들은 이름이나 전화번호를 적어 주세요');
  if (!storeName) storeName = '매장 확인 필요';
  const text = str(p.text, 2000), ts = kstStamp(now);
  const photos = photosOf(p, who, now);
  const root = (i, t, extra) => ({ ts, author: who, status: '요청접수', text: t, ...(extra || {}), ...(photos.length ? { attachments: photos } : {}), threadId: threadIdOf(p.rid, i), parentId: null });
  const base = (i) => ({
    id: jobIdOf(p.rid, i), storeName, store: storeName, storeId, unregistered: !known,
    contactName, contactRole: '', contactPhone,
    completed: false, doneAt: '', attachments: [], createdAt: now, updatedAt: now, createdBy: who, regVia: 'talk',
    ...(p.fromJobId ? { prevJobId: str(p.fromJobId, 80) } : {}),
  });

  if (p.kind === 'as') {
    if (!text) fail('need_text', '증상을 적어 주세요');
    const urgency = URGENCY[p.urgency] ? p.urgency : '', assignee = str(p.assignee, 40);
    return [{
      ...base(0), type: 'AS 처리', category: 'as', lineCategory: 'pos_as', bizNo: str(st.bizNo, 20),
      ...(str(p.asEquip, 60) ? { asTargets: [str(p.asEquip, 60)] } : { asTargets: [] }), asReceivedAt: ts, asDueDate: urgency === 'now' || urgency === 'today' ? kstDay(now) : '', asDueTime: '', asRequest: text, asUrgency: urgency,
      notes: text, memo: '', equipment: [], equipTotal: 0, status: '접수',
      thread: [root(0, text, { assignee })],
    }];
  }

  if (p.kind === 'equip') {
    const equipment = (Array.isArray(p.equip) ? p.equip : []).map((e) => ({ category: str(e && e.category, 40), name: str(e && e.name, 80), ...(e && e.model ? { model: str(e.model, 60) } : {}), condition: COND[e && e.condition] ? e.condition : '', ...(e && e.condition === 'used' && GRADES.includes(e.grade) ? { grade: e.grade } : {}), ...(e && e.productId ? { productId: str(e.productId, 80) } : {}), qty: Math.min(qtyNum(e && e.qty) || 1, 999) })).filter((e) => e.name).slice(0, 20);
    if (!equipment.length) fail('need_item', '보낼 장비를 골라 주세요');
    if (!SEND[p.sendBy]) fail('need_how', '택배 발송인지 직배인지 골라 주세요');
    const assignee = p.sendBy === 'direct' ? str(p.assignee, 40) : '';
    return [{
      ...base(0), type: '장비출고', category: 'supplies', lineCategory: 'equip_out', address: str(st.address, 200), shipDate: '',
      sendBy: p.sendBy, equipment, notes: text, status: '요청접수',
      thread: [root(0, '[장비 출고 · ' + SEND[p.sendBy] + '] ' + equipment.map((e) => (e.category ? e.category + ' ' : '') + equipLine(e, true)).join(', ') + (text ? '\n' + text : ''), assignee ? { assignee } : null)],
    }];
  }

  const items = (Array.isArray(p.items) ? p.items : []).filter((x) => x && ITEM_BY[x.type]);
  if (!items.length) fail('need_item', '품목을 골라 주세요');
  if (items.length > 10) fail('too_many', '한 번에 10개 품목까지 등록할 수 있어요');
  const mode = MODES[p.mode] ? p.mode : fail('need_mode', '지원, 선불, 후불 중 하나를 골라 주세요');
  return items.map((x, i) => {
    const it = ITEM_BY[x.type], qty = Math.min(qtyNum(x.qty), 99999), etc = x.type === '소모품/기타' ? str(x.etcName, 60) : '';
    if (x.type === '소모품/기타' && !etc) fail('need_item', '기타 품목의 이름을 적어 주세요');
    const amount = mode === 'support' ? 0 : Math.min(qtyNum(i === 0 ? p.amount : 0), 999999999);
    const line = '[' + MODES[mode] + '] ' + (etc || it.label) + ' ' + (qty ? qty + it.unit : '수량 확인 필요') + (text ? '\n' + text : '');
    return {
      ...base(i), type: x.type, category: 'supplies', address: str(st.address, 200),
      shipDate: '', supplyMode: mode, amount, supplyQty: qty, supplyUnit: it.unit,
      ...(etc ? { supplyEtcName: etc } : {}), ...(text ? { supplyMemo: text } : {}), ...(mode === 'postpaid' ? { arDueDate: '' } : {}),
      notes: '', status: '요청접수', thread: [root(i, line)],
    };
  });
}

// ── 이어 처리 ─────────────────────────────────────────────────────────
/**
 * 작업에 처리 기록 하나를 붙인 새 작업을 돌려준다 (원본은 그대로).
 * @param p { rid, action:'note'|'assign'|'plan'|'deposit'|'prep'|'ship'|'ask'|'done', rootId?, text?, photos?, assignee?, how?, qty?, shipBy?, date?, time?, to? }
 *   'installed' | 'trouble' 는 매장이 설치 확인 화면에서 누른 것. 서버만 보낸다 (직원 요청은 받지 않음)
 * @return  { job, changed }  이미 반영된 요청이면 changed:false
 */
export function applyAction(job, p, who, now) {
  if (!isRid(p && p.rid)) fail('bad_request', '요청 번호가 올바르지 않아요');
  const kind = kindOf(job);
  if (!kind) fail('not_supported', '메신저에서는 A/S, 용지·라벨, 장비 출고만 처리할 수 있어요');
  const thread = normThread(job), tid = threadIdOf(p.rid);
  if (thread.some((e) => e.threadId === tid)) return { job, changed: false };
  const store = p.action === 'installed' || p.action === 'trouble';
  if (isDone(job) && !store) fail('already_done', '이미 끝난 업무예요. 다시 접수해 주세요', 409);

  const next = { ...job, thread };
  if (!rootsOf(thread).length) {
    thread.push({ ts: kstStamp(Number(job.createdAt) || now), author: job.createdBy || who, status: '요청접수', text: job.asRequest || job.notes || '(이전 요청)', threadId: 'TR-' + job.id + '-r', parentId: null });
  }
  const open = store ? rootsOf(thread) : rootsOf(thread).filter((r) => !rootDone(thread, r.threadId));
  let root = p.rootId ? open.find((r) => r.threadId === p.rootId) : open.length === 1 || store ? open[0] : null;
  if (!root) p.rootId ? fail('root_closed', '그 요청은 이미 끝났어요. 다시 열어 확인해 주세요', 409) : fail('pick_request', '어느 요청을 처리한 건지 골라 주세요');

  const text = str(p.text, 2000), today = kstDay(now), photos = photosOf(p, who, now);
  const add = (status, t, extra) => thread.push({ ts: kstStamp(now), author: who, status, text: t, ...(extra || {}), ...(photos.length ? { attachments: photos } : {}), threadId: tid, parentId: root.threadId });

  if (p.action === 'note') {
    if (!text && !photos.length) fail('need_text', '내용을 적거나 사진을 올려 주세요');
    add('진행', text || '사진 ' + photos.length + '장');
  } else if (p.action === 'assign' && (kind === 'as' || (kind === 'equip' && job.sendBy !== 'parcel'))) {
    if (job.shippedAt) fail('already_shipped', '이미 출고한 장비예요', 409);
    const a = str(p.assignee, 40); if (!a) fail('need_assignee', '담당을 골라 주세요');
    const i = thread.indexOf(root); root = thread[i] = { ...root, assignee: a };
    if (kind === 'equip') {
      next.sendBy = 'direct';
      if (a !== whoOf(job)) { next.scheduleDate = ''; next.scheduleTime = ''; }   // 일정은 새 담당이 다시 적는다
    }
    add('진행', (kind === 'equip' ? '직배 담당 ' : '담당 ') + a, { regStep: 'assign' });
  } else if (p.action === 'plan' && isDirect(job)) {
    const mine = whoOf(job), d = str(p.date, 10), tm = str(p.time, 5);
    if (!mine) fail('need_assignee', '직배 담당을 먼저 정해 주세요', 409);
    if (mine !== who) fail('not_yours', '배정받은 ' + mine + ' 님이 일정을 적을 수 있어요', 403);
    if (job.shippedAt) fail('already_shipped', '이미 출고한 장비예요', 409);
    if (!isDay(d)) fail('need_date', '날짜를 골라 주세요');
    if (d < today) fail('past_date', '지난 날짜로는 일정을 잡을 수 없어요');
    if (tm && !/^([01]\d|2[0-3]):[0-5]\d$/.test(tm)) fail('need_time', '시각을 다시 골라 주세요');
    Object.assign(next, { scheduleDate: d, scheduleTime: tm });   // scheduleDate 는 work 달력도 읽는 칸
    add('진행', '직배 일정 ' + mdLabel(d) + (tm ? ' ' + tm : '') + (text ? ' · ' + text : ''), { regStep: 'plan' });
  } else if (p.action === 'deposit' && kind === 'supplies') {
    if (!needsDeposit(job)) fail('no_deposit', '입금 확인이 필요 없는 업무예요', 409);
    Object.assign(next, { depositConfirmedAt: new Date(now).toISOString(), depositConfirmedBy: who });
    add('진행', '입금 확인', { regStep: 'deposit' });
  } else if (p.action === 'prep' && kind !== 'as') {
    next.regPrepAt = new Date(now).toISOString();
    add('진행', (kind === 'equip' ? '출고 준비' : '발송 준비') + (text ? ' · ' + text : ''), { regStep: 'prep' });
  } else if (p.action === 'ship' && kind === 'equip') {
    const d = str(p.date, 10); if (!isDay(d)) fail('need_date', '날짜를 골라 주세요');
    if (d > today) fail('future_date', '아직 오지 않은 날짜로는 출고할 수 없어요');
    if (!Object.hasOwn(EQUIP_HOW, p.sendBy)) fail('need_how', '택배인지 직배인지 골라 주세요');
    Object.assign(next, { shippedAt: new Date(now).toISOString(), shipDate: d, sendBy: p.sendBy, shipHow: EQUIP_HOW[p.sendBy] });
    add('진행', mdLabel(d) + ' 출고 · ' + EQUIP_HOW[p.sendBy] + (text ? ' · ' + text : ''), { regStep: 'ship' });
  } else if (p.action === 'ask' && kind === 'equip') {
    if (!job.shippedAt) fail('need_ship', '출고를 먼저 적어 주세요', 409);
    const to = str(p.to, 20), n = to.replace(/\D/g, '');
    if (to && !/^0\d{8,11}$/.test(n)) fail('bad_phone', '받는 분 번호를 다시 확인해 주세요');   // 비워 두면 그 자리에서 확인받는 것
    Object.assign(next, { installAskedAt: new Date(now).toISOString(), installAskedBy: who, installAskedTo: phoneText(n) });
    add('진행', '매장에 설치 확인을 요청함' + (n ? ' · ' + phoneText(n) : ''), { regStep: 'ask' });
  } else if (p.action === 'installed' && kind === 'equip') {
    Object.assign(next, { installOkAt: new Date(now).toISOString(), installOkBy: who });
    add('완료', kstStamp(now) + ' ' + who + ' 님이 설치 확인 완료함' + (text ? ' · ' + text : ''), { regStep: 'installed', byStore: true });
  } else if (p.action === 'trouble' && kind === 'equip') {
    add('진행', '매장에서 문제를 알려 옴 · ' + (text || '내용 없음'), { regStep: 'trouble', byStore: true });
  } else if (p.action === 'done') {
    let line;
    if (kind === 'as') {
      if (!AS_HOW.includes(p.how)) fail('need_how', '처리 방법을 골라 주세요');
      if (!text) fail('need_text', '한 일을 적어 주세요');
      line = '[' + p.how + '] ' + text; next.asDoneHow = p.how;
    } else if (kind === 'equip') {
      // 매장이 확인하면 저절로 끝난다. 직원이 끝낼 때는 확인을 못 받은 까닭을 남긴다
      if (!text) fail('need_text', '매장 확인 없이 끝내는 까닭을 적어 주세요');
      line = '매장 확인 없이 완료 · ' + text;
    } else {
      if (needsDeposit(job)) fail('need_deposit', '선불은 입금을 확인한 뒤에 끝낼 수 있어요', 409);
      const q = qtyNum(p.qty) || qtyNum(job.supplyQty); if (!q) fail('need_qty', '보낸 수량을 적어 주세요');
      const d = str(p.date, 10); if (!isDay(d)) fail('need_date', '날짜를 골라 주세요');
      if (d > today) fail('future_date', '아직 오지 않은 날짜로는 끝낼 수 없어요');
      if (p.shipBy !== 'direct' && p.shipBy !== 'vendor') fail('need_how', '직접 보냈는지, 업체에 요청했는지 골라 주세요');
      if (p.shipBy === 'direct' && !SHIP_HOW.includes(p.how)) fail('need_how', '보낸 방법을 골라 주세요');
      if (q !== qtyNum(job.supplyQty)) next.supplyQty = q;
      Object.assign(next, { shipDate: d, shipBy: p.shipBy, shipHow: p.shipBy === 'direct' ? p.how : '업체 발송' });
      line = mdLabel(d) + (p.shipBy === 'direct' ? (p.how === '택배' ? ' 택배 발송' : ' 직접 전달') : ' 용지 업체에 발송 요청') + ' · ' + q + (job.supplyUnit || '') + (text ? ' · ' + text : '');
    }
    add('완료', line);
  } else fail('bad_request', '알 수 없는 처리예요');

  if (isDone(job)) { /* 끝난 뒤에 온 매장 확인 — 기록만 붙인다 */ } else if (rootsOf(thread).every((r) => rootDone(thread, r.threadId))) {
    const iso = new Date(now).toISOString();
    Object.assign(next, { status: '완료', completed: true, completedAt: iso, doneAt: iso, completedBy: who });
  } else Object.assign(next, { status: '진행중', completed: false });
  next.lastEditedBy = who;
  return { job: next, changed: true };
}

/** 다른 화면이 옛 내용으로 덮었는지 — 저장한 요청이 아직 남아 있나 */
export const hasRequest = (job, rid) => normThread(job).some((e) => e.threadId === threadIdOf(rid));

/** LINE 방에 직접 붙여 넣을 글 (자동으로 보내지 않는다) */
export function lineText(j) {
  const th = normThread(j), last = th[th.length - 1] || {}, root = rootsOf(th)[0] || {};
  const head = '[' + KINDS[kindOf(j)] + '] ' + (j.storeName || '');
  return [head, root.text || '', last !== root && last.text ? '→ ' + last.text : '', (last.author || j.createdBy || '')].filter(Boolean).join('\n');
}
