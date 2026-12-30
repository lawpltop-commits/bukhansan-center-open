/* /api/admin/notices/:id
 *   PUT    — 공지 수정 { badge, title, body, pinned, sortOrder }
 *   DELETE — 공지 삭제 */
import { json, fail, readJson, guardOrigin } from '../../_lib/http.js';
import { requireAdmin } from '../../_lib/auth.js';
import {
  getDB, dbMissing, dbError, first, run, noticeOut,
  markNoticesManaged, parseNotice
} from '../../_lib/store.js';

function noticeId(context) {
  const n = Number(context.params && context.params.id);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export async function onRequestPut(context) {
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;
  const db = getDB(context.env);
  if (!db) return dbMissing();

  const id = noticeId(context);
  if (!id) return fail(400, 'BAD_ID', '공지 번호가 올바르지 않습니다.');

  const parsed = await readJson(context.request);
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.message);
  const v = parseNotice(parsed.body);
  if (!v.ok) return fail(400, 'INVALID_INPUT', v.message);

  try {
    const existing = await first(db, 'SELECT * FROM notices WHERE id = ?', id);
    if (!existing) return fail(404, 'NOT_FOUND', '해당 공지를 찾을 수 없습니다.');
    await run(
      db,
      'UPDATE notices SET badge = ?, title = ?, body = ?, pinned = ?, sort_order = ? WHERE id = ?',
      v.data.badge, v.data.title, v.data.body, v.data.pinned, v.data.sortOrder, id
    );
    await markNoticesManaged(db);
    const row = await first(db, 'SELECT * FROM notices WHERE id = ?', id);
    return json({ ok: true, notice: noticeOut(row) });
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
  const id = noticeId(context);
  if (!id) return fail(400, 'BAD_ID', '공지 번호가 올바르지 않습니다.');

  try {
    const r = await run(db, 'DELETE FROM notices WHERE id = ?', id);
    if (!r.changes) return fail(404, 'NOT_FOUND', '해당 공지를 찾을 수 없습니다.');
    await markNoticesManaged(db);
    return json({ ok: true, deleted: id });
  } catch (e) {
    return dbError();
  }
}
