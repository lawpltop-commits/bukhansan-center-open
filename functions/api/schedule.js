/* GET /api/schedule — 입주민 화면용 공개 데이터 (D1의 공지 · 날짜별 일정)
 *
 * · D1 미연결/오류여도 항상 200 + { ok:true, dbConfigured:false } 로 답합니다.
 *   → 입주민 화면(assets/app.js)은 이 응답이 비어 있으면 data/schedule.json 기본값을 그대로 사용합니다.
 * · noticesReady:false 이면 D1에 관리 공지가 없다는 뜻 → 기본 공지(data/schedule.json)를 표시.
 */
import { json } from './_lib/http.js';
import { getDB, all, noticeOut, eventOut, noticesReady, NOTICES_ORDER_SQL } from './_lib/store.js';

export async function onRequestGet(context) {
  const db = getDB(context.env);
  if (!db) {
    return json({ ok: true, dbConfigured: false, noticesReady: false, notices: [], dayEvents: [] });
  }
  try {
    const noticeRows = await all(db, 'SELECT * FROM notices ' + NOTICES_ORDER_SQL);
    const eventRows = await all(db, 'SELECT * FROM day_events ORDER BY date ASC');
    const ready = await noticesReady(db);
    return json({
      ok: true,
      dbConfigured: true,
      noticesReady: ready,
      notices: ready ? noticeRows.map(noticeOut) : [],
      dayEvents: eventRows.map(eventOut)
    });
  } catch (e) {
    // 표가 아직 없거나 D1이 일시 장애여도 입주민 화면은 기본 schedule.json 으로 동작해야 합니다.
    return json({ ok: true, dbConfigured: true, dbError: true, noticesReady: false, notices: [], dayEvents: [] });
  }
}
