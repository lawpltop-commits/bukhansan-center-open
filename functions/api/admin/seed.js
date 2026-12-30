/* POST /api/admin/seed — data/schedule.json 의 기본 공지를 D1 notices 로 불러옵니다.
 * D1에 공지가 하나도 없을 때만 동작합니다. (인증 필수) */
import { json, fail, guardOrigin, cleanMultiline } from '../_lib/http.js';
import { requireAdmin } from '../_lib/auth.js';
import {
  getDB, dbMissing, dbError, all, run, noticeOut,
  markNoticesManaged, BADGES, NOTICES_ORDER_SQL
} from '../_lib/store.js';

async function loadBaseSchedule(context) {
  try {
    const url = new URL('/data/schedule.json', context.request.url);
    const res = await context.env.ASSETS.fetch(new Request(url.toString()));
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

export async function onRequestPost(context) {
  const originBad = guardOrigin(context.request);
  if (originBad) return originBad;
  const authFail = await requireAdmin(context);
  if (authFail) return authFail;

  const db = getDB(context.env);
  if (!db) return dbMissing();

  try {
    const existing = await all(db, 'SELECT id FROM notices LIMIT 1');
    if (existing.length) {
      return fail(409, 'ALREADY_HAS_NOTICES', '이미 D1에 등록된 공지가 있어 불러오지 않았습니다.');
    }
    const base = await loadBaseSchedule(context);
    if (!base || !Array.isArray(base.notices)) {
      return fail(500, 'BASE_NOT_FOUND', '기본 data/schedule.json 공지를 읽지 못했습니다.');
    }
    const now = new Date().toISOString();
    let imported = 0;
    for (let i = 0; i < base.notices.length; i++) {
      const n = base.notices[i] || {};
      const badge = BADGES.indexOf(n.tag) !== -1 ? n.tag : '안내';
      const title = cleanMultiline(n.title, 80);
      const body = cleanMultiline(n.body, 400);
      if (!title || !body) continue;
      await run(
        db,
        'INSERT INTO notices (badge, title, body, pinned, sort_order, created_at) VALUES (?, ?, ?, 0, ?, ?)',
        badge, title, body, i, now
      );
      imported++;
    }
    await markNoticesManaged(db);
    const rows = await all(db, 'SELECT * FROM notices ' + NOTICES_ORDER_SQL);
    return json({ ok: true, imported: imported, notices: rows.map(noticeOut), noticesReady: true });
  } catch (e) {
    return dbError();
  }
}
