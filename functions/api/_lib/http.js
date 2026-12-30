/* Cloudflare Pages Functions 공용 HTTP 도우미 */

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store'
};

export function json(data, status, extraHeaders) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(JSON.stringify(data), { status: status || 200, headers });
}

export function fail(status, code, message, extra, headers) {
  return json(Object.assign({ ok: false, error: code, message: message }, extra || {}), status, headers);
}

/* 같은 사이트에서 온 요청인지 확인 (브라우저가 보내는 Origin 헤더가 있으면 주소와 같아야 함)
 * Origin 헤더가 없는 요청(curl, 서버 간 요청)은 통과시키고, 브라우저의 교차 출처 요청은 막습니다. */
export function guardOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  let own = '';
  try { own = new URL(request.url).origin; } catch (e) { own = ''; }
  if (!own || origin !== own) return fail(403, 'BAD_ORIGIN', '허용되지 않은 출처의 요청입니다.');
  return null;
}

/* JSON 본문만 받습니다 (교차 출처 양식 전송 차단). 결과: { ok:true, body } 또는 { ok:false, status, code, message } */
export async function readJson(request, opts) {
  const maxBytes = (opts && opts.maxBytes) || 8192;
  const bad = guardOrigin(request);
  if (bad) return { ok: false, status: 403, code: 'BAD_ORIGIN', message: '허용되지 않은 출처의 요청입니다.' };
  const ct = String(request.headers.get('Content-Type') || '').toLowerCase();
  if (ct.indexOf('application/json') === -1) {
    return { ok: false, status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'JSON 형식의 요청만 받습니다.' };
  }
  let text = '';
  try { text = await request.text(); } catch (e) {
    return { ok: false, status: 400, code: 'BAD_REQUEST', message: '요청을 읽을 수 없습니다.' };
  }
  if (text.length > maxBytes) {
    return { ok: false, status: 413, code: 'TOO_LARGE', message: '요청이 너무 큽니다.' };
  }
  try {
    const body = JSON.parse(text || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, status: 400, code: 'BAD_JSON', message: '요청 형식이 올바르지 않습니다.' };
    }
    return { ok: true, body: body };
  } catch (e) {
    return { ok: false, status: 400, code: 'BAD_JSON', message: '요청 형식이 올바르지 않습니다.' };
  }
}

/* 사용자 입력 문자열 정리: 앞뒤 공백 제거, 제어문자 제거, 길이 제한 */
export function cleanText(value, maxLen) {
  if (value == null) return '';
  const s = String(value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(s).slice(0, maxLen).join('');
}

/* 여러 줄 입력 정리: 줄바꿈은 살리고, 빈 줄 3개 이상은 2개로 줄입니다 */
export function cleanMultiline(value, maxLen) {
  if (value == null) return '';
  let s = String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  s = s.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return Array.from(s).slice(0, maxLen).join('');
}
