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
  t.match(indexHtml, /assets\/style\.css\?v=5/, 'index.html style.css?v=5');
  t.match(indexHtml, /assets\/app\.js\?v=5/, 'index.html app.js?v=5');
  t.match(swJs, /center-open-v6/, 'sw.js CACHE center-open-v6');
  t.match(swJs, /assets\/style\.css\?v=5/, 'sw.js SHELL style v5');
  t.match(swJs, /assets\/app\.js\?v=5/, 'sw.js SHELL app v5');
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

  t.section('입주민 화면 — 상단 스마트 홈 화면에 추가 버튼 · 기기별 안내 모달');
  t.match(indexHtml, /class="header-right"/, 'index: 헤더 우측 영역(header-right)');
  t.match(indexHtml, /<button[^>]*class="a2hs-btn"[^>]*id="a2hsBtn"[^>]*hidden[^>]*>[\s\S]{0,120}?홈 화면에 추가<\/button>/, 'index: 헤더 우측 pill 버튼 id="a2hsBtn" (처음엔 hidden)');
  t.match(indexHtml, /class="a2hs-modal" id="a2hsModal" hidden/, 'index: a2hsModal (처음엔 hidden)');
  t.match(indexHtml, /role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="a2hsTitle"/, 'index: a2hsModal dialog 속성');
  t.match(indexHtml, /id="a2hsX"[^>]*aria-label="닫기"/, 'index: 모달 닫기 X');
  t.match(indexHtml, /id="a2hsOk"[^>]*>닫기<\/button>/, 'index: 모달 닫기 버튼');
  t.match(indexHtml, /id="a2hsBack"/, 'index: 모달 바깥 배경(a2hsBack)');
  t.match(indexHtml, /id="a2hsSteps"/, 'index: 모달 단계 목록');
  t.ok(appJs.includes('display-mode: standalone') && appJs.includes('navigator.standalone === true') && /function a2hsIsStandalone/.test(appJs), 'app.js: standalone 판별 → 버튼 자동 숨김');
  t.ok(appJs.includes("addEventListener('beforeinstallprompt'") && appJs.includes('e.preventDefault()') && appJs.includes('deferredInstall = e'), 'app.js: beforeinstallprompt 캡처');
  t.ok(/function tryNativeInstallPrompt/.test(appJs) && appJs.includes('ev.prompt()') && appJs.includes('ev.userChoice'), 'app.js: deferredPrompt.prompt() 즉시 호출');
  t.ok(appJs.includes("addEventListener('appinstalled'") && appJs.includes('a2hsInstalled = true') && appJs.includes('btn.hidden = a2hsInstalled || a2hsIsStandalone()'), 'app.js: appinstalled → 버튼 숨김');
  t.ok(appJs.includes('KAKAOTALK') && appJs.includes('오른쪽 아래 점 3개(⋮) → 다른 브라우저로 열기'), 'app.js: 카톡·인앱 → 다른 브라우저로 열기');
  t.ok(/iPhone\|iPad\|iPod/.test(appJs) && appJs.includes('화면 아래 공유 버튼(□↑) 누르기') && appJs.includes('아래로 내려 [홈 화면에 추가] 누르기') && appJs.includes('오른쪽 위 [추가] 누르기'), 'app.js: 아이폰 사파리 3단계');
  t.ok(appJs.includes('SamsungBrowser') && appJs.includes('오른쪽 아래 줄 3개(≡) 누르기') && appJs.includes('현재 페이지 추가 → 홈 화면 누르기') && appJs.includes('추가 누르기'), 'app.js: 삼성 인터넷 안내');
  t.ok(appJs.includes('오른쪽 위 점 3개(⋮) 누르기') && appJs.includes('홈 화면에 추가 누르기') && appJs.includes('추가(또는 설치) 누르기'), 'app.js: 안드로이드 크롬 안내');
  t.ok(appJs.includes('컴퓨터 브라우저에서 추가하는 방법') && appJs.includes('주소창 오른쪽 설치 아이콘 누르기') && appJs.includes('홈 화면/앱에 추가'), 'app.js: 데스크탑 안내');
  t.ok(/function closeA2hsModal/.test(appJs) && appJs.includes("e.key === 'Escape'") && appJs.includes("back.addEventListener('click', closeA2hsModal)") && appJs.includes("ok.addEventListener('click', closeA2hsModal)") && appJs.includes("x.addEventListener('click', closeA2hsModal)"), 'app.js: 닫기 버튼 · 배경 클릭 · Escape');
  t.ok(/setupA2hs\(\);/.test(appJs), 'app.js: init 에서 setupA2hs 호출');
  const styleCss = read('assets/style.css');
  t.ok(/\.a2hs-btn \{[^}]*border-radius: 999px/.test(styleCss) && /\.a2hs-btn\[hidden\] \{ display: none; \}/.test(styleCss), 'style.css: a2hs pill · hidden 숨김');
  t.ok(/\.a2hs-modal\[hidden\] \{ display: none; \}/.test(styleCss) && /\.a2hs-steps li \{[\s\S]{0,400}?font-size: 1\.16rem/.test(styleCss), 'style.css: 큰 글씨 단계 스타일');
  t.ok(/\.a2hs-ok \{[\s\S]{0,200}?min-height: 56px/.test(styleCss) && /@keyframes a2hsUp/.test(styleCss), 'style.css: 큰 닫기 버튼 · 모달 애니메이션');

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
