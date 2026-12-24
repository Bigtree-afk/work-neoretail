/**
 * 📑 받는 분이 여는 제안서 — 로그인 없음 (_middleware.js 의 OPEN_ROUTES)
 *   POST /api/proposal-view { t } → { data }
 *
 * 링크 번호(140비트 난수)를 아는 사람만, 그 링크를 만들 때의 제안서 한 장만 돌려준다.
 * 제안서 번호, 만든 직원 계정, 다른 제안서나 업무는 돌려주지 않는다. 링크 번호는 주소의 # 뒤에 있어 서버 기록에 남지 않는다.
 */
import { ensure, json, parse, readBody, TOKEN } from '../_shared/proposals.js';
import { clean } from '../../proposal/model.js';

export async function onRequestPost({ request, env }) {
  const db = env.JOBS_DB; if (!db) return json({ error: 'db_not_bound', message: '지금은 열 수 없어요. 잠시 뒤에 다시 열어 주세요' }, 500);
  const { p, res } = await readBody(request, 500); if (res) return res;
  const t = String(p.t || '');
  const gone = () => json({ error: 'bad_link', message: '없거나 닫힌 링크예요. 보내 드린 담당자에게 다시 받아 주세요' }, 404);
  if (!TOKEN.test(t)) return gone();
  await ensure(db);
  const l = await db.prepare(`SELECT data, expires, off FROM proposal_links WHERE token = ?1`).bind(t).first();
  if (!l || l.off) return gone();
  if (l.expires <= Date.now()) return json({ error: 'expired', message: '유효기간이 지난 제안서예요. 담당자에게 새 제안서를 받아 주세요' }, 410);
  return json({ data: clean(parse(l.data)) });
}
