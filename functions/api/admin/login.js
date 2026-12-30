/* POST /api/admin/login  { pin }
 * env.ADMIN_PIN(Cloudflare Secret)과 비교 → 서명된 HttpOnly 쿠키 발급 (12시간) */
import { json, fail, readJson, guardOrigin } from '../_lib/http.js';
import {
  adminConfigured, SETUP_MESSAGE, constantTimeEqual, createSessionToken,
  sessionCookie, SESSION_TTL_SEC, sleep
} from '../_lib/auth.js';

export async function onRequestPost(context) {
  const env = context.env || {};
  if (!adminConfigured(env)) return fail(503, 'ADMIN_PIN_NOT_CONFIGURED', SETUP_MESSAGE);

  const originBad = guardOrigin(context.request);
  if (originBad) return originBad;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.message);
  const pin = typeof parsed.body.pin === 'string' ? parsed.body.pin : '';
  if (!pin) return fail(400, 'BAD_PIN', '비밀번호를 입력해 주세요.');
  if (pin.length > 128) return fail(400, 'BAD_PIN', '비밀번호가 너무 깁니다.');

  const ok = await constantTimeEqual(pin, String(env.ADMIN_PIN));
  if (!ok) {
    await sleep(600); // 무차별 대입 속도를 늦춥니다
    return fail(401, 'INVALID_PIN', '비밀번호가 맞지 않습니다.');
  }

  const { token, payload } = await createSessionToken(env);
  return json(
    { ok: true, authenticated: true, expiresAt: new Date(payload.exp).toISOString() },
    200,
    { 'Set-Cookie': sessionCookie(token, SESSION_TTL_SEC) }
  );
}
