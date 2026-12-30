#!/usr/bin/env node
/* 테스트 실행:  node tests/run.mjs
 *  - 외부 패키지 없이 Node 22+ 내장 node:sqlite 로 실제 SQLite 위에서 API 핸들러를 실행합니다.
 *  - 실서비스 검증은 아니며, 배포 전 회귀 확인용입니다.
 */
import { createRunner } from './harness.mjs';
import apiTest from './api.test.mjs';
import staticTest from './static.test.mjs';

const t = createRunner();
console.log('🏢 bukhansan-center-open test suite');
try {
  await apiTest(t);
  await staticTest(t);
} catch (e) {
  console.error('\nUNEXPECTED ERROR:', e && e.stack ? e.stack : e);
  process.exitCode = 1;
}
const ok = t.summary();
if (!ok || process.exitCode) process.exit(1);
