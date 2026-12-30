/* API 통합 테스트 — 실제 SQLite(node:sqlite) 위에서 Pages Functions 핸들러를 그대로 호출 */
import { D1Shim } from './d1-shim.mjs';
import { makeCtx, readJson, MIGRATION_SQL, BASE_SCHEDULE, makeAssets } from './harness.mjs';

import * as scheduleMod from '../functions/api/schedule.js';
import * as loginMod from '../functions/api/admin/login.js';
import * as logoutMod from '../functions/api/admin/logout.js';
import * as meMod from '../functions/api/admin/me.js';
import * as seedMod from '../functions/api/admin/seed.js';
import * as noticesIndex from '../functions/api/admin/notices/index.js';
import * as noticeId from '../functions/api/admin/notices/[id].js';
import * as eventsIndex from '../functions/api/admin/events/index.js';
import * as eventDate from '../functions/api/admin/events/[date].js';

const PIN = '246810';
const SECRET = 'test-session-secret-abcdef';

function cookieFrom(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  const raw = list.filter(Boolean).join('; ');
  const m = raw.match(/center_admin=([^;]*)/);
  return m ? m[1] : '';
}

async function newDb() {
  const db = new D1Shim(':memory:');
  await db.exec(MIGRATION_SQL);
  return db;
}

function makeEnv(db, extra) {
  return Object.assign({ DB: db, ADMIN_PIN: PIN, SESSION_SECRET: SECRET, ASSETS: makeAssets() }, extra || {});
}

async function login(env) {
  const res = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: { pin: PIN }, env }));
  const token = cookieFrom(res);
  return { res, cookie: 'center_admin=' + token };
}

export default async function apiTest(t) {
  /* ── 1. 설정 전 상태 ── */
  t.section('설정 전(ADMIN_PIN·DB 없음)');
  {
    const env = {};
    const me = await readJson(await meMod.onRequestGet(makeCtx({ path: '/api/admin/me', env })));
    t.eq(me.ok, true, 'me: ok');
    t.eq(me.authenticated, false, 'me: 로그인 안 됨');
    t.eq(me.pinConfigured, false, 'me: pinConfigured false');
    t.eq(me.dbReady, false, 'me: dbReady false');

    const loginRes = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: { pin: PIN }, env }));
    t.eq(loginRes.status, 503, 'ADMIN_PIN 없으면 로그인 503');
    const lj = await readJson(loginRes);
    t.eq(lj.error, 'ADMIN_PIN_NOT_CONFIGURED', '503 코드');

    const sch = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env })));
    t.eq(sch.ok, true, 'schedule: D1 없어도 ok');
    t.eq(sch.dbConfigured, false, 'schedule: dbConfigured false');
    t.eq(sch.notices, [], 'schedule: notices 빈 배열');
    t.eq(sch.dayEvents, [], 'schedule: dayEvents 빈 배열');
  }

  /* ── 2. 로그인 · 로그아웃 ── */
  const db = await newDb();
  const env = makeEnv(db);
  let cookie = '';
  t.section('로그인 · 세션 쿠키');
  {
    const bad = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: { pin: '000000' }, env }));
    t.eq(bad.status, 401, '틀린 PIN → 401');
    t.eq((await readJson(bad)).error, 'INVALID_PIN', '틀린 PIN 코드');

    const empty = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: { pin: '' }, env }));
    t.eq(empty.status, 400, '빈 PIN → 400');

    const wrongOrigin = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: { pin: PIN }, env, origin: 'https://evil.example' }));
    t.eq(wrongOrigin.status, 403, '다른 출처 Origin → 403');

    const notJson = await loginMod.onRequestPost(makeCtx({ path: '/api/admin/login', method: 'POST', body: 'pin=246810', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, env }));
    t.eq(notJson.status, 415, 'JSON 아닌 본문 → 415');

    const { res, cookie: c } = await login(env);
    cookie = c;
    t.eq(res.status, 200, '맞는 PIN → 200');
    const sc = (res.headers.getSetCookie ? res.headers.getSetCookie().join(' ') : res.headers.get('set-cookie')) || '';
    t.match(sc, /center_admin=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=43200/, '서명 쿠키 속성');
    const lj = await readJson(res);
    t.eq(lj.authenticated, true, '로그인 응답 authenticated');
    t.ok(lj.expiresAt && !isNaN(Date.parse(lj.expiresAt)), '만료 시각 포함');

    const me1 = await readJson(await meMod.onRequestGet(makeCtx({ path: '/api/admin/me', env, headers: { Cookie: cookie } })));
    t.eq(me1.authenticated, true, 'me: 쿠키로 로그인 확인');
    t.eq(me1.pinConfigured, true, 'me: pinConfigured true');
    t.eq(me1.dbReady, true, 'me: dbReady true');

    // 변조한 쿠키는 거부
    const tampered = cookie.slice(0, -2) + (cookie.endsWith('A') ? 'BB' : 'AA');
    const me2 = await readJson(await meMod.onRequestGet(makeCtx({ path: '/api/admin/me', env, headers: { Cookie: tampered } })));
    t.eq(me2.authenticated, false, '변조 쿠키 → 미인증');

    // 다른 PIN 으로 서명한 쿠키도 거부
    const env2 = makeEnv(db, { ADMIN_PIN: '999999', SESSION_SECRET: 'another-session-secret' });
    const me3 = await readJson(await meMod.onRequestGet(makeCtx({ path: '/api/admin/me', env: env2, headers: { Cookie: cookie } })));
    t.eq(me3.authenticated, false, '다른 PIN 환경의 쿠키 → 미인증');

    const lo = await logoutMod.onRequestPost(makeCtx({ path: '/api/admin/logout', method: 'POST', env, headers: { Cookie: cookie } }));
    const loCookie = (lo.headers.getSetCookie ? lo.headers.getSetCookie().join(' ') : lo.headers.get('set-cookie')) || '';
    t.match(loCookie, /center_admin=; .*Max-Age=0/, '로그아웃: 쿠키 삭제');
  }

  /* ── 3. 인증 없이는 관리 API 거부 ── */
  t.section('인증 없는 관리 API 접근 차단');
  {
    const noAuth = await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env }));
    t.eq(noAuth.status, 401, 'GET notices 미인증 → 401');
    const noAuthPost = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '안내', title: 'x', body: 'y' }, env }));
    t.eq(noAuthPost.status, 401, 'POST notices 미인증 → 401');
    const noAuthDel = await noticeId.onRequestDelete(makeCtx({ path: '/api/admin/notices/1', method: 'DELETE', env, params: { id: '1' } }));
    t.eq(noAuthDel.status, 401, 'DELETE notice 미인증 → 401');
    const noAuthEv = await eventsIndex.onRequestGet(makeCtx({ path: '/api/admin/events', env }));
    t.eq(noAuthEv.status, 401, 'GET events 미인증 → 401');
    const noAuthEvPut = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'cleaning', title: '청소' }, env, params: { date: '2027-01-05' } }));
    t.eq(noAuthEvPut.status, 401, 'PUT event 미인증 → 401');
    const noAuthSeed = await seedMod.onRequestPost(makeCtx({ path: '/api/admin/seed', method: 'POST', env }));
    t.eq(noAuthSeed.status, 401, 'POST seed 미인증 → 401');

    // DB 없을 때(로그인은 됨) → 503 + 한글 안내
    const envNoDb = { ADMIN_PIN: PIN, SESSION_SECRET: SECRET };
    const res = await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env: envNoDb, headers: { Cookie: cookie } }));
    t.eq(res.status, 503, 'DB 바인딩 없으면 503');
    t.match((await readJson(res)).message, /D1/, 'DB 안내 문구');
  }

  /* ── 4. 공지 CRUD ── */
  t.section('공지사항 CRUD');
  let noticeId1 = 0;
  {
    const auth = { Cookie: cookie };
    // 처음에는 공지 없음 → noticesReady false
    const sch0 = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env })));
    t.eq(sch0.dbConfigured, true, 'schedule: dbConfigured true');
    t.eq(sch0.noticesReady, false, 'schedule: 공지 없으면 noticesReady false');
    t.eq(sch0.dayEvents, [], 'schedule: dayEvents 빈 배열');

    const list0 = await readJson(await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env, headers: auth })));
    t.eq(list0.notices.length, 0, '관리 목록: 처음 0건');
    t.eq(list0.noticesReady, false, '관리 목록: noticesReady false');

    // 입력 검증
    const badBadge = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '기타', title: '제목', body: '내용' }, env, headers: auth }));
    t.eq(badBadge.status, 400, '잘못된 배지 → 400');
    const noTitle = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '안내', title: '   ', body: '내용' }, env, headers: auth }));
    t.eq(noTitle.status, 400, '제목 없음 → 400');
    const noBody = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '안내', title: '제목', body: '' }, env, headers: auth }));
    t.eq(noBody.status, 400, '내용 없음 → 400');

    // 추가: 안내(고정 아님) → 예약(고정)
    const r1 = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '안내', title: '첫 공지', body: '첫 내용' }, env, headers: auth }));
    t.eq(r1.status, 201, '공지 추가 → 201');
    const j1 = await readJson(r1);
    noticeId1 = j1.notice.id;
    t.ok(noticeId1 > 0, '공지 id 발급');
    t.eq(j1.notice.badge, '안내', '공지 배지');
    t.eq(j1.notice.pinned, false, '기본 pinned false');

    const r2 = await noticesIndex.onRequestPost(makeCtx({ path: '/api/admin/notices', method: 'POST', body: { badge: '예약', title: '고정 공지', body: '고정 내용', pinned: true }, env, headers: auth }));
    t.eq(r2.status, 201, '고정 공지 추가');

    const list1 = await readJson(await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env, headers: auth })));
    t.eq(list1.notices.map((n) => n.title), ['고정 공지', '첫 공지'], '고정 공지가 먼저 정렬');
    t.eq(list1.noticesReady, true, '공지가 생기면 noticesReady true');

    // 공개 API 에도 노출
    const sch1 = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env })));
    t.eq(sch1.noticesReady, true, 'schedule: noticesReady true');
    t.eq(sch1.notices.map((n) => n.badge), ['예약', '안내'], 'schedule: 공지 배지 순서');

    // 수정
    const id2 = list1.notices[0].id;
    const upd = await noticeId.onRequestPut(makeCtx({ path: '/api/admin/notices/' + id2, method: 'PUT', body: { badge: '휴관', title: '수정된 공지', body: '수정된 내용', pinned: false, sortOrder: 5 }, env, headers: auth, params: { id: String(id2) } }));
    t.eq(upd.status, 200, '공지 수정 → 200');
    const uj = await readJson(upd);
    t.eq(uj.notice.title, '수정된 공지', '제목 수정 반영');
    t.eq(uj.notice.badge, '휴관', '배지 수정 반영');
    t.eq(uj.notice.pinned, false, '고정 해제 반영');
    t.eq(uj.notice.sortOrder, 5, 'sortOrder 반영');

    const upd404 = await noticeId.onRequestPut(makeCtx({ path: '/api/admin/notices/99999', method: 'PUT', body: { badge: '안내', title: 'x', body: 'y' }, env, headers: auth, params: { id: '99999' } }));
    t.eq(upd404.status, 404, '없는 공지 수정 → 404');
    const badId = await noticeId.onRequestPut(makeCtx({ path: '/api/admin/notices/abc', method: 'PUT', body: { badge: '안내', title: 'x', body: 'y' }, env, headers: auth, params: { id: 'abc' } }));
    t.eq(badId.status, 400, '잘못된 공지 번호 → 400');

    // sort_order 정렬 확인: 둘 다 pinned false → sortOrder 5 vs 0 → 첫 공지(sortOrder0)가 앞
    const list2 = await readJson(await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env, headers: auth })));
    t.eq(list2.notices.map((n) => n.title), ['첫 공지', '수정된 공지'], 'pinned 해제 후 sort_order 오름차순');

    // 삭제
    const del = await noticeId.onRequestDelete(makeCtx({ path: '/api/admin/notices/' + id2, method: 'DELETE', env, headers: auth, params: { id: String(id2) } }));
    t.eq(del.status, 200, '공지 삭제 → 200');
    const del404 = await noticeId.onRequestDelete(makeCtx({ path: '/api/admin/notices/' + id2, method: 'DELETE', env, headers: auth, params: { id: String(id2) } }));
    t.eq(del404.status, 404, '이미 지운 공지 삭제 → 404');
    const delBadOrigin = await noticeId.onRequestDelete(makeCtx({ path: '/api/admin/notices/' + noticeId1, method: 'DELETE', env, headers: { Cookie: cookie, Origin: 'https://evil.example' }, params: { id: String(noticeId1) } }));
    t.eq(delBadOrigin.status, 403, '다른 출처에서 삭제 시도 → 403');

    // 마지막 공지까지 지워도 noticesReady 는 true 유지 (기본 공지로 되돌아가지 않음)
    await noticeId.onRequestDelete(makeCtx({ path: '/api/admin/notices/' + noticeId1, method: 'DELETE', env, headers: auth, params: { id: String(noticeId1) } }));
    const schEmpty = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env })));
    t.eq(schEmpty.noticesReady, true, '공지를 모두 지워도 noticesReady true 유지');
    t.eq(schEmpty.notices, [], '공지를 모두 지우면 notices 빈 배열');
  }

  /* ── 5. 날짜 일정 CRUD ── */
  t.section('보수·청소·휴관 일정 CRUD');
  {
    const auth = { Cookie: cookie };
    const list0 = await readJson(await eventsIndex.onRequestGet(makeCtx({ path: '/api/admin/events', env, headers: auth })));
    t.eq(list0.events, [], '처음 일정 0건');

    // 날짜 검증
    for (const badDate of ['2027-13-01', '2027-02-30', '20270105', 'abc']) {
      const r = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/' + badDate, method: 'PUT', body: { kind: 'cleaning', title: '청소' }, env, headers: auth, params: { date: badDate } }));
      t.eq(r.status, 400, '잘못된 날짜 ' + badDate + ' → 400');
    }
    // 내용 검증
    const badKind = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'party', title: 'x' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(badKind.status, 400, '잘못된 구분 → 400');
    const noTitle = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'cleaning', title: '  ' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(noTitle.status, 400, '제목 없음 → 400');
    const hoursNoTimes = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'hours', title: '단축' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(hoursNoTimes.status, 400, '시간변경인데 시간 없음 → 400');
    const hoursBad = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'hours', title: '단축', openTime: '25:00', closeTime: '18:00' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(hoursBad.status, 400, '잘못된 시간 형식 → 400');
    const hoursReverse = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'hours', title: '단축', openTime: '20:00', closeTime: '08:00' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(hoursReverse.status, 400, '닫는 시간이 여는 시간보다 빠름 → 400');

    // 청소일
    const c1 = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'PUT', body: { kind: 'cleaning', label: '청소', title: '샤워실 대청소', message: '오전 9시~12시 샤워실 사용 불가' }, env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(c1.status, 200, '청소일 저장 → 200');
    const cj = await readJson(c1);
    t.eq(cj.event.kind, 'cleaning', '청소일 kind');
    t.eq(cj.event.label, '청소', '청소일 label');
    t.eq(cj.event.openTime, null, '청소일은 시간 없음');

    // 보수일 (label 비우면 기본값)
    const c2 = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-12', method: 'PUT', body: { kind: 'maintenance', label: '', title: '스쿼시장 천장 보수' }, env, headers: auth, params: { date: '2027-01-12' } }));
    t.eq((await readJson(c2)).event.label, '보수', 'label 비우면 기본값 보수');

    // 임시휴관
    const c3 = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-20', method: 'PUT', body: { kind: 'closed', title: '시설 점검 임시휴관', message: '하루 쉽니다' }, env, headers: auth, params: { date: '2027-01-20' } }));
    t.eq((await readJson(c3)).event.label, '휴관', '임시휴관 기본 라벨');

    // 시간변경
    const c4 = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-22', method: 'PUT', body: { kind: 'hours', label: '단축', title: '설비 점검 단축 운영', openTime: '06:00', closeTime: '20:00' }, env, headers: auth, params: { date: '2027-01-22' } }));
    const cj4 = await readJson(c4);
    t.eq([cj4.event.kind, cj4.event.openTime, cj4.event.closeTime], ['hours', '06:00', '20:00'], '시간변경 저장');

    // 같은 날짜 다시 PUT → 덮어쓰기 (upsert)
    const upd = await eventDate.onRequestPut(makeCtx({ path: '/api/admin/events/2027-01-12', method: 'PUT', body: { kind: 'cleaning', label: '청소', title: '보수 → 청소로 변경' }, env, headers: auth, params: { date: '2027-01-12' } }));
    t.eq((await readJson(upd)).event.title, '보수 → 청소로 변경', '같은 날짜 upsert');
    const list1 = await readJson(await eventsIndex.onRequestGet(makeCtx({ path: '/api/admin/events', env, headers: auth })));
    t.eq(list1.events.length, 4, 'upsert 후에도 4건');
    t.eq(list1.events.map((e) => e.date), ['2027-01-05', '2027-01-12', '2027-01-20', '2027-01-22'], '날짜 오름차순 정렬');

    // 공개 API 에도 노출
    const sch = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env })));
    t.eq(sch.dayEvents.length, 4, 'schedule: dayEvents 4건');
    t.eq(sch.dayEvents.find((e) => e.date === '2027-01-20').kind, 'closed', 'schedule: 임시휴관 노출');

    // 삭제
    const del = await eventDate.onRequestDelete(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'DELETE', env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(del.status, 200, '일정 삭제 → 200');
    const del404 = await eventDate.onRequestDelete(makeCtx({ path: '/api/admin/events/2027-01-05', method: 'DELETE', env, headers: auth, params: { date: '2027-01-05' } }));
    t.eq(del404.status, 404, '없는 일정 삭제 → 404');
    const delBad = await eventDate.onRequestDelete(makeCtx({ path: '/api/admin/events/not-a-date', method: 'DELETE', env, headers: auth, params: { date: 'not-a-date' } }));
    t.eq(delBad.status, 400, '잘못된 날짜 삭제 → 400');
  }

  /* ── 6. 기본 공지 불러오기(seed) ── */
  t.section('기본 공지 불러오기 (seed)');
  {
    const auth = { Cookie: cookie };
    // 위에서 공지를 모두 지웠으므로 seed 가능
    const r = await seedMod.onRequestPost(makeCtx({ path: '/api/admin/seed', method: 'POST', env, headers: auth }));
    t.eq(r.status, 200, 'seed → 200');
    const j = await readJson(r);
    t.eq(j.imported, BASE_SCHEDULE.notices.length, '기본 공지 ' + BASE_SCHEDULE.notices.length + '건 불러옴');
    t.eq(j.notices.length, BASE_SCHEDULE.notices.length, 'seed 후 목록 개수');
    t.eq(j.notices[0].title, BASE_SCHEDULE.notices[0].title, '첫 공지 제목 유지');
    t.eq(j.notices[0].badge, BASE_SCHEDULE.notices[0].tag, 'tag → badge 변환');
    const again = await seedMod.onRequestPost(makeCtx({ path: '/api/admin/seed', method: 'POST', env, headers: auth }));
    t.eq(again.status, 409, '공지가 있으면 seed → 409');

    // ASSETS 가 없으면(=기본 파일 못 읽음) → 500
    const db2 = await newDb();
    const envNoAssets = { DB: db2, ADMIN_PIN: PIN, SESSION_SECRET: SECRET };
    const r2 = await seedMod.onRequestPost(makeCtx({ path: '/api/admin/seed', method: 'POST', env: envNoAssets, headers: auth }));
    t.eq(r2.status, 500, '기본 파일을 못 읽으면 seed → 500');
  }

  /* ── 7. D1 오류 시 폴백 ── */
  t.section('D1 표 미적용/오류 시 폴백');
  {
    const emptyDb = new D1Shim(':memory:'); // 마이그레이션 없음 → no such table
    const envBroken = makeEnv(emptyDb);
    const sch = await readJson(await scheduleMod.onRequestGet(makeCtx({ path: '/api/schedule', env: envBroken })));
    t.eq(sch.ok, true, '표가 없어도 schedule ok');
    t.eq(sch.dbError, true, 'schedule: dbError 표시');
    t.eq(sch.notices, [], 'schedule: notices 빈 배열 폴백');
    t.eq(sch.dayEvents, [], 'schedule: dayEvents 빈 배열 폴백');

    const me = await readJson(await meMod.onRequestGet(makeCtx({ path: '/api/admin/me', env: envBroken })));
    t.eq(me.dbReady, false, 'me: 표 없으면 dbReady false');
    t.eq(me.pinConfigured, true, 'me: pinConfigured 는 그대로');

    const { cookie: c } = await login(envBroken);
    const nl = await noticesIndex.onRequestGet(makeCtx({ path: '/api/admin/notices', env: envBroken, headers: { Cookie: c } }));
    t.eq(nl.status, 500, '표 없으면 관리 목록 500 + 안내');
    t.match((await readJson(nl)).message, /0001_init\.sql/, '마이그레이션 안내 문구');
  }

  /* ── 8. 실제 기본 파일과 정합성 ── */
  t.section('기본 데이터 정합성');
  {
    t.ok(Array.isArray(BASE_SCHEDULE.notices) && BASE_SCHEDULE.notices.length >= 4, 'schedule.json 기본 공지 4건 이상');
    t.match(MIGRATION_SQL, /CREATE TABLE IF NOT EXISTS notices/, 'migration: notices 표');
    t.match(MIGRATION_SQL, /CREATE TABLE IF NOT EXISTS day_events/, 'migration: day_events 표');
    t.match(MIGRATION_SQL, /CREATE TABLE IF NOT EXISTS settings/, 'migration: settings 표');
  }
}
