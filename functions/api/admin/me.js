/* GET /api/admin/me — 로그인 상태 + 설정 상태 확인 (관리자 화면이 처음 열릴 때 호출)
 * 로그인 전에도 200 으로 답해, 화면이 pinConfigured · dbReady 안내 배너를 띄울 수 있게 합니다. */
import { json } from '../_lib/http.js';
import { adminConfigured, getSession } from '../_lib/auth.js';
import { getDB, noticesReady } from '../_lib/store.js';

export async function onRequestGet(context) {
  const env = context.env || {};
  const pinConfigured = adminConfigured(env);
  const db = getDB(env);
  let dbReady = !!db;
  let ready = false;
  if (db) {
    try {
      ready = await noticesReady(db);
    } catch (e) {
      // D1 바인딩은 있지만 표(마이그레이션)가 아직 없는 경우 등
      dbReady = false;
      ready = false;
    }
  }
  const session = pinConfigured ? await getSession(context) : null;
  return json({
    ok: true,
    authenticated: !!session,
    pinConfigured: pinConfigured,
    dbReady: dbReady,
    noticesReady: dbReady ? ready : false,
    expiresAt: session ? new Date(session.exp).toISOString() : null
  });
}
