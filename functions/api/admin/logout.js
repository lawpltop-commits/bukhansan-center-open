/* POST /api/admin/logout — 세션 쿠키 삭제 */
import { json, guardOrigin } from '../_lib/http.js';
import { clearSessionCookie } from '../_lib/auth.js';

export async function onRequestPost(context) {
  const originBad = guardOrigin(context.request);
  if (originBad) return originBad;
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
}
