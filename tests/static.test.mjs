/* 정적 파일 · 설정 정합성 테스트 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, BASE_SCHEDULE } from './harness.mjs';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

export default async function staticTest(t) {
  const indexHtml = read('index.html');
  const appJs = read('assets/app.js');
  const swJs = read('sw.js');
  const adminHtml = read('admin/index.html');
  const adminJs = read('assets/admin.js');
  const adminCss = read('assets/admin.css');
  const headers = read('_headers');
  const readme = read('README.md');

  t.section('입주민 화면 · 캐시 버전');
  t.match(indexHtml, /assets\/style\.css\?v=4/, 'index.html style.css?v=4');
  t.match(indexHtml, /assets\/app\.js\?v=4/, 'index.html app.js?v=4');
  t.match(swJs, /center-open-v5/, 'sw.js CACHE center-open-v5');
  t.match(swJs, /assets\/style\.css\?v=4/, 'sw.js SHELL style v4');
  t.match(swJs, /assets\/app\.js\?v=4/, 'sw.js SHELL app v4');
  t.match(swJs, /\/api\//, 'sw.js /api/ 우회');
  t.match(swJs, /\/admin/, 'sw.js /admin 우회');
  t.match(swJs, /\/assets\/admin\./, 'sw.js admin 자산 우회');
  t.match(headers, /\/api\/\*\s*\n\s*Cache-Control: no-store/, '_headers: /api/* no-store');
  t.match(headers, /\/admin\*\s*\n\s*Cache-Control: no-cache/, '_headers: /admin/* no-cache');

  t.section('입주민 화면 — 관리자 데이터 병합');
  t.match(appJs, /\/api\/schedule/, 'app.js: /api/schedule 시도');
  t.match(appJs, /data\/schedule\.json/, 'app.js: data/schedule.json 기본 로드');
  t.match(appJs, /kind === 'closed'/, 'app.js: closed 이벤트 처리');
  t.match(appJs, /hoursChanged/, 'app.js: 운영시간 변경 처리');
  t.match(appJs, /noticesReady/, 'app.js: noticesReady 폴백');
  // "badge" 공지는 기존 tone/tag 형식으로 변환
  t.match(appJs, /toneFromBadge/, 'app.js: 배지 → 색 변환');

  t.section('관리자 화면');
  t.match(adminHtml, /Created by JOON/, 'admin: Created by JOON');
  t.match(adminHtml, /입주민 화면 보기/, 'admin: 입주민 화면 보기 링크');
  t.match(adminHtml, /id="logoutBtn"/, 'admin: 로그아웃 버튼');
  t.match(adminHtml, /id="loginForm"/, 'admin: 로그인 폼');
  t.match(adminHtml, /id="pinInput"[^>]*inputmode="numeric"/, 'admin: 숫자 PIN 입력칸');
  t.match(adminHtml, /type="password"[^>]*id="pinInput"|id="pinInput"[^>]*type="password"/, 'admin: 비밀번호 마스킹');
  t.match(adminHtml, /id="evDate"[^>]*type="date"|type="date"[^>]*id="evDate"/, 'admin: 날짜 선택');
  for (const kind of ['maintenance', 'cleaning', 'closed', 'hours', 'notice']) {
    t.ok(adminHtml.includes('data-kind="' + kind + '"'), 'admin: 일정 구분 칩 ' + kind);
  }
  for (const badge of ['안내', '휴관', '보수', '청소', '예약']) {
    t.ok(adminHtml.includes('data-badge="' + badge + '"'), 'admin: 공지 배지 칩 ' + badge);
  }
  t.match(adminHtml, /id="ntPinned"/, 'admin: 상단 고정 체크');
  t.match(adminHtml, /id="dbBanner"/, 'admin: D1 안내 배너');
  t.match(adminHtml, /id="seedCard"/, 'admin: 기본 공지 불러오기 카드');
  t.match(adminHtml, /admin\.css\?v=1/, 'admin: admin.css?v=1');
  t.match(adminHtml, /admin\.js\?v=1/, 'admin: admin.js?v=1');

  t.section('관리자 스크립트 — API 연동');
  for (const p of ['/api/admin/me', '/api/admin/login', '/api/admin/logout', '/api/admin/events', '/api/admin/notices', '/api/admin/seed']) {
    t.ok(adminJs.includes(p), 'admin.js: ' + p + ' 호출');
  }
  t.match(adminJs, /삭제 확인/, 'admin.js: 원탭 삭제 확인');
  t.match(adminJs, /D1 DB 연결이 필요합니다/, 'admin.js: D1 안내 배너 문구');
  t.match(adminJs, /ADMIN_PIN/, 'admin.js: ADMIN_PIN 안내 문구');
  t.match(adminCss, /--navy: #1E3A8A/, 'admin.css: 파란색 테마(--navy)');
  t.match(adminCss, /max-width: 720px/, 'admin.css: 데스크탑 폭 제한');

  t.section('데이터 · 문서');
  t.ok(BASE_SCHEDULE.center && BASE_SCHEDULE.center.title === '스포츠센터 오늘 열까?', 'schedule.json: title 유지');
  t.ok(BASE_SCHEDULE.gx.classes.some((c) => c.name === '토탈핏댄스'), 'schedule.json: 토탈핏댄스 유지');
  t.match(readme, /bukhansan-center-open\.pages\.dev\/admin/, 'README: /admin 주소 안내');
  t.match(readme, /ADMIN_PIN/, 'README: ADMIN_PIN 안내');
  t.match(readme, /0001_init\.sql/, 'README: 0001_init.sql 안내');
  t.ok(fs.existsSync(path.join(ROOT, 'migrations', '0001_init.sql')), 'migrations/0001_init.sql 존재');
  t.ok(fs.existsSync(path.join(ROOT, 'functions', 'api', 'schedule.js')), 'functions/api/schedule.js 존재');
  t.ok(fs.existsSync(path.join(ROOT, 'functions', 'api', 'admin', 'login.js')), 'functions/api/admin/login.js 존재');
  t.ok(fs.existsSync(path.join(ROOT, 'functions', 'api', 'admin', 'notices', '[id].js')), 'functions/api/admin/notices/[id].js 존재');
  t.ok(fs.existsSync(path.join(ROOT, 'functions', 'api', 'admin', 'events', '[date].js')), 'functions/api/admin/events/[date].js 존재');
}
