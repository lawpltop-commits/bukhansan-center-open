/* GET /api/admin/events — 날짜별 보수·청소·임시휴관·시간변경·안내 일정 목록 (날짜순) */
import { json } from '../../_lib/http.js';
import { requireAdmin } from '../../_lib/auth.js';
import { getDB, dbMissing, dbError, all, eventOut } from '../../_lib/store.js';

export async function onRequestGet(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const db = getDB(context.env);
  if (!db) return dbMissing();
  try {
    const rows = await all(db, 'SELECT * FROM day_events ORDER BY date ASC');
    return json({ ok: true, events: rows.map(eventOut), dbReady: true });
  } catch (e) {
    return dbError();
  }
}
