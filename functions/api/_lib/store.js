/* D1 접근 도우미 + 공지·날짜 일정 변환/검증 */
import { fail, cleanText, cleanMultiline } from './http.js';

export const BADGES = ['안내', '휴관', '보수', '청소', '예약'];
export const BADGE_TONE = { '안내': 'blue', '휴관': 'red', '보수': 'amber', '청소': 'amber', '예약': 'green' };
export const KINDS = ['closed', 'maintenance', 'cleaning', 'hours', 'notice'];
export const DEFAULT_LABEL = { closed: '휴관', maintenance: '보수', cleaning: '청소', hours: '단축', notice: '안내' };
export const KIND_NAME = { closed: '임시휴관', maintenance: '보수', cleaning: '청소', hours: '시간변경', notice: '안내' };

export function getDB(env) {
  return env && env.DB ? env.DB : null;
}

export function dbMissing() {
  return fail(
    503,
    'DB_NOT_CONFIGURED',
    'D1 데이터베이스(DB)가 아직 연결되지 않았습니다. README 의 「Cloudflare D1 연결 3단계」를 따라 DB 바인딩을 추가한 뒤 다시 배포해 주세요.'
  );
}

export function dbError() {
  return fail(
    500,
    'DB_ERROR',
    'D1 오류가 발생했습니다. migrations/0001_init.sql 스키마가 적용되었는지 확인한 뒤 다시 시도해 주세요.'
  );
}

export async function all(db, sql, ...args) {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
  const r = await stmt.all();
  return (r && r.results) || [];
}

export async function first(db, sql, ...args) {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
  const r = await stmt.first();
  return r || null;
}

export async function run(db, sql, ...args) {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
  const r = await stmt.run();
  const meta = (r && r.meta) || {};
  return { changes: Number(meta.changes) || 0, lastRowId: Number(meta.last_row_id) || 0 };
}

export function noticeOut(r) {
  return {
    id: r.id,
    badge: r.badge,
    title: r.title,
    body: r.body || '',
    pinned: !!r.pinned,
    sortOrder: Number(r.sort_order) || 0,
    createdAt: r.created_at || ''
  };
}

export function eventOut(r) {
  return {
    date: r.date,
    kind: r.kind,
    label: r.label || '',
    title: r.title,
    message: r.message || '',
    openTime: r.open_time || null,
    closeTime: r.close_time || null,
    updatedAt: r.updated_at || ''
  };
}

export const NOTICES_ORDER_SQL = 'ORDER BY pinned DESC, sort_order ASC, created_at DESC, id DESC';

/* D1에 관리자가 직접 넣은 공지가 있는지(또는 기본 공지를 한 번 불러왔는지).
 * false 면 입주민 화면은 data/schedule.json 의 기본 공지를 그대로 보여 줍니다. */
export async function noticesReady(db) {
  const n = await first(db, 'SELECT COUNT(*) AS c FROM notices');
  if (n && Number(n.c) > 0) return true;
  const s = await first(db, "SELECT value FROM settings WHERE key = 'notices_seeded'");
  return !!(s && s.value === '1');
}

export async function markNoticesManaged(db) {
  await run(
    db,
    "INSERT INTO settings (key, value) VALUES ('notices_seeded', '1') ON CONFLICT(key) DO UPDATE SET value = '1'"
  );
}

export function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const p = String(s).split('-').map(Number);
  if (p[0] < 2000 || p[0] > 2100) return false;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

export function isValidTime(s) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));
}

export function hmMin(t) {
  const p = String(t).split(':').map(Number);
  return p[0] * 60 + p[1];
}

/* 공지 입력 검증: { badge, title, body, pinned, sortOrder } */
export function parseNotice(body) {
  const b = body || {};
  const badge = cleanText(b.badge, 8) || '안내';
  if (BADGES.indexOf(badge) === -1) {
    return { ok: false, message: '배지는 안내·휴관·보수·청소·예약 중 하나여야 합니다.' };
  }
  const title = cleanMultiline(b.title, 80);
  if (!title) return { ok: false, message: '공지 제목을 입력해 주세요.' };
  const text = cleanMultiline(b.body, 400);
  if (!text) return { ok: false, message: '공지 내용을 입력해 주세요.' };
  const pinned = b.pinned === true || b.pinned === 1 || b.pinned === '1' || b.pinned === 'true' ? 1 : 0;
  let sortOrder = b.sortOrder == null || b.sortOrder === '' ? 0 : Number(b.sortOrder);
  if (!Number.isFinite(sortOrder)) sortOrder = 0;
  sortOrder = Math.max(0, Math.min(9999, Math.round(sortOrder)));
  return { ok: true, data: { badge, title, body: text, pinned, sortOrder } };
}

/* 날짜 일정 입력 검증: { kind, label, title, message, openTime, closeTime } */
export function parseEvent(body) {
  const b = body || {};
  const kind = cleanText(b.kind, 20);
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, message: '구분(보수·청소·임시휴관·시간변경·안내)을 선택해 주세요.' };
  }
  let label = cleanText(b.label, 8);
  if (!label) label = DEFAULT_LABEL[kind];
  label = Array.from(label).slice(0, 6).join('');
  const title = cleanMultiline(b.title, 60);
  if (!title) return { ok: false, message: '제목을 입력해 주세요.' };
  const message = cleanMultiline(b.message, 300);

  let openTime = null;
  let closeTime = null;
  if (kind !== 'closed') {
    const o = cleanText(b.openTime, 5);
    const c = cleanText(b.closeTime, 5);
    if (kind === 'hours' || o || c) {
      if (!isValidTime(o) || !isValidTime(c)) {
        return { ok: false, message: '운영시간을 바꾸려면 여는 시간과 닫는 시간을 모두 HH:MM 형식으로 입력해 주세요.' };
      }
      if (hmMin(o) >= hmMin(c)) {
        return { ok: false, message: '닫는 시간은 여는 시간보다 늦어야 합니다.' };
      }
      openTime = o;
      closeTime = c;
    }
  }
  return { ok: true, data: { kind, label, title, message, openTime, closeTime } };
}
