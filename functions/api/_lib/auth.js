/* 관리자 로그인 — ADMIN_PIN 환경변수 + HMAC-SHA256 서명 쿠키 (HttpOnly; Secure; SameSite=Lax) */
import { fail } from './http.js';

export const COOKIE_NAME = 'center_admin';
export const SESSION_TTL_SEC = 12 * 60 * 60; // 12시간

export const SETUP_MESSAGE =
  '아직 관리자 비밀번호(ADMIN_PIN)가 설정되지 않았습니다. ' +
  'Cloudflare Pages 프로젝트 → Settings → Variables and Secrets 에서 ADMIN_PIN 을 추가(Secret)한 뒤 다시 배포해 주세요.';

const enc = new TextEncoder();

function b64urlEncode(input) {
  const bytes = input instanceof Uint8Array ? input : enc.encode(String(input));
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlDecode(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function adminConfigured(env) {
  return !!(env && typeof env.ADMIN_PIN === 'string' && env.ADMIN_PIN.trim().length > 0);
}

/* 서명 키: SESSION_SECRET 이 있으면 그것, 없으면 ADMIN_PIN */
export function sessionSecret(env) {
  if (!env) return '';
  const s = env.SESSION_SECRET != null ? String(env.SESSION_SECRET).trim() : '';
  if (s) return s;
  return env.ADMIN_PIN != null ? String(env.ADMIN_PIN).trim() : '';
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/* 길이가 달라도 걸리는 시간이 같은 문자열 비교 (SHA-256 다이제스트 비교) */
export async function constantTimeEqual(a, b) {
  const da = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(a))));
  const db = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(b))));
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

export async function createSessionToken(env, nowMs) {
  const now = nowMs || Date.now();
  const payload = { sub: 'admin', iat: now, exp: now + SESSION_TTL_SEC * 1000, v: 1 };
  const data = b64urlEncode(JSON.stringify(payload));
  const key = await hmacKey(sessionSecret(env));
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return { token: data + '.' + b64urlEncode(new Uint8Array(sig)), payload: payload };
}

export async function verifySessionToken(env, token, nowMs) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const data = parts[0];
  let sigBytes;
  try { sigBytes = b64urlDecode(parts[1]); } catch (e) { return null; }
  try {
    const key = await hmacKey(sessionSecret(env));
    const good = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(data));
    if (!good) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(data)));
    if (!payload || payload.sub !== 'admin' || typeof payload.exp !== 'number') return null;
    if ((nowMs || Date.now()) >= payload.exp) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

export function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('Cookie') || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

export function sessionCookie(token, maxAgeSec) {
  return COOKIE_NAME + '=' + token + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + maxAgeSec;
}

export function clearSessionCookie() {
  return COOKIE_NAME + '=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';
}

export async function getSession(context) {
  if (!adminConfigured(context.env)) return null;
  const token = parseCookies(context.request)[COOKIE_NAME];
  if (!token) return null;
  return verifySessionToken(context.env, token);
}

/* 로그인 확인 — 통과하면 null, 아니면 401/503 응답을 돌려줍니다 */
export async function requireAdmin(context) {
  if (!adminConfigured(context.env)) return fail(503, 'ADMIN_PIN_NOT_CONFIGURED', SETUP_MESSAGE);
  const session = await getSession(context);
  if (!session) return fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다. 다시 로그인해 주세요.');
  return null;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
