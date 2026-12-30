/* /api/admin/events/:date  (date = YYYY-MM-DD)
 *   PUT    — 그 날짜의 일정을 새로 넣거나 덮어쓰기 (upsert)
 *            { kind, label, title, message, openTime, closeTime }
 *   DELETE — 그 날짜 일정 삭제 */
import { json, fail, readJson, guardOrigin } from '../../_lib/http.js';
import { requireAdmin } from '../../_lib/auth.js';
import {
  getDB, dbMissing, dbError, first, run, eventOut,
  isValidDate, parseEvent
} from '../../_lib/store.js';

export async function onRequestPut(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const db = getDB(context.env);
  if (!db) return dbMissing();

  const date = String((context.params && context.params.date) || '');
  if (!isValidDate(date)) return fail(400, 'BAD_DATE', '날짜는 YYYY-MM-DD 형식이어야 합니다.');

  const parsed = await readJson(context.request);
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.message);
  const v = parseEvent(parsed.body);
  if (!v.ok) return fail(400, 'INVALID_INPUT', v.message);

  try {
    const now = new Date().toISOString();
    await run(
      db,
      'INSERT INTO day_events (date, kind, label, title, message, open_time, close_time, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(date) DO UPDATE SET kind = excluded.kind, label = excluded.label, title = excluded.title, ' +
      'message = excluded.message, open_time = excluded.open_time, close_time = excluded.close_time, updated_at = excluded.updated_at',
      date, v.data.kind, v.data.label, v.data.title, v.data.message, v.data.openTime, v.data.closeTime, now
    );
    const row = await first(db, 'SELECT * FROM day_events WHERE date = ?', date);
    return json({ ok: true, event: eventOut(row) });
  } catch (e) {
    return dbError();
  }
}

export async function onRequestDelete(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const originBad = guardOrigin(context.request);
  if (originBad) return originBad;

  const db = getDB(context.env);
  if (!db) return dbMissing();
  const date = String((context.params && context.params.date) || '');
  if (!isValidDate(date)) return fail(400, 'BAD_DATE', '날짜는 YYYY-MM-DD 형식이어야 합니다.');

  try {
    const r = await run(db, 'DELETE FROM day_events WHERE date = ?', date);
    if (!r.changes) return fail(404, 'NOT_FOUND', '해당 날짜에 등록된 일정이 없습니다.');
    return json({ ok: true, deleted: date });
  } catch (e) {
    return dbError();
  }
}
