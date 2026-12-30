/* /api/admin/notices
 *   GET  — 공지 목록 (관리자, 최신 정렬: 상단 고정 → 순서 → 최신)
 *   POST — 공지 추가 { badge, title, body, pinned, sortOrder } */
import { json, fail, readJson } from '../../_lib/http.js';
import { requireAdmin } from '../../_lib/auth.js';
import {
  getDB, dbMissing, dbError, all, first, run, noticeOut,
  noticesReady, markNoticesManaged, parseNotice, NOTICES_ORDER_SQL
} from '../../_lib/store.js';

export async function onRequestGet(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const db = getDB(context.env);
  if (!db) return dbMissing();
  try {
    const rows = await all(db, 'SELECT * FROM notices ' + NOTICES_ORDER_SQL);
    const ready = await noticesReady(db);
    return json({ ok: true, notices: rows.map(noticeOut), noticesReady: ready, dbReady: true });
  } catch (e) {
    return dbError();
  }
}

export async function onRequestPost(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const db = getDB(context.env);
  if (!db) return dbMissing();

  const parsed = await readJson(context.request);
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.message);
  const v = parseNotice(parsed.body);
  if (!v.ok) return fail(400, 'INVALID_INPUT', v.message);

  try {
    const now = new Date().toISOString();
    const r = await run(
      db,
      'INSERT INTO notices (badge, title, body, pinned, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      v.data.badge, v.data.title, v.data.body, v.data.pinned, v.data.sortOrder, now
    );
    await markNoticesManaged(db);
    const row = await first(db, 'SELECT * FROM notices WHERE id = ?', r.lastRowId);
    return json({ ok: true, notice: row ? noticeOut(row) : null }, 201);
  } catch (e) {
    return dbError();
  }
}
