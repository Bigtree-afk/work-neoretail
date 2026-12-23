/** POST /api/talk/photo — 본문이 JPEG 그대로. 직원만. → { key }  (보관소: functions/_shared/photo-store.js) */
import { json, staffOf } from '../../_shared/talk.js';
import { savePhoto } from '../../_shared/photo-store.js';

export async function onRequestPost({ request, env, data }) {
  const me = await staffOf(env, data);
  if (me.off) return json({ error: 'off', message: '업무 메신저가 꺼져 있어요' }, 403);
  if (me.res) return me.res;
  if (request.headers.get('content-type') !== 'image/jpeg') return json({ error: 'not_photo' }, 415);
  const r = await savePhoto(env, await request.arrayBuffer(), { uploadedBy: encodeURIComponent(me.name) });
  return r.key ? json({ ok: true, key: r.key }) : json({ error: r.error, message: r.error === 'too_big' ? '사진이 너무 커요' : '사진을 올리지 못했어요' }, r.error === 'no_store' ? 500 : 400);
}
