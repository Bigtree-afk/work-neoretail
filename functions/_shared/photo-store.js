/**
 * 🖼 메신저 사진 보관소 (2026-12-23)
 *
 * 사진 파일은 DB 에 넣지 않는다. 여기 두 함수로만 넣고, DB(작업·메시지)에는 이름(key)만 남긴다.
 * 지금은 work 첨부와 같은 R2 버킷(ATTACHMENTS). 보관할 곳을 바꾸려면 이 파일만 고치면 된다.
 *   - 네오 자료실(aiflyer.uk)은 로그인 없이 누구나 볼 수 있는 곳이라 매장 사진을 두지 않는다.
 *   - 볼 때는 /api/file?key=… (로그인한 직원만). 공개 주소(PUBLIC_R2_BASE)는 화면에 돌려주지 않는다.
 */
export const MAX_PHOTO = 5 * 1024 * 1024;   // 화면이 긴 변 1600~2400px JPEG 로 줄여 보낸다 (보통 0.3MB)

/** @return { key } | { error } */
export async function savePhoto(env, bytes, meta) {
  if (!env.ATTACHMENTS) return { error: 'no_store' };
  const b = new Uint8Array(bytes);
  if (!b.length || b.length > MAX_PHOTO) return { error: 'too_big' };
  if (!(b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)) return { error: 'not_photo' };   // JPEG 만
  const d = new Date(), key = `images/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID().replace(/-/g, '')}.jpg`;
  await env.ATTACHMENTS.put(key, b, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { category: 'talk', ...meta } });
  return { key };
}
