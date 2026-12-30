/* 아주 작은 테스트 러너 + 공용 도우미 (외부 의존성 없음) */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATION_SQL = fs.readFileSync(path.join(ROOT, 'migrations', '0001_init.sql'), 'utf8');
export const BASE_SCHEDULE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'schedule.json'), 'utf8'));

export function createRunner() {
  let passed = 0;
  let failed = 0;
  const failures = [];
  const runner = {
    section(name) { console.log('\n■ ' + name); },
    ok(cond, name, detail) {
      if (cond) { passed++; return true; }
      failed++;
      failures.push(name + (detail ? ' — ' + detail : ''));
      console.log('  ✗ ' + name + (detail ? ' — ' + detail : ''));
      return false;
    },
    eq(actual, expected, name) {
      const a = JSON.stringify(actual);
      const e = JSON.stringify(expected);
      return runner.ok(a === e, name, a === e ? '' : 'got ' + a + ', want ' + e);
    },
    match(str, re, name) {
      return runner.ok(re.test(String(str)), name, 'text: ' + String(str).slice(0, 120));
    },
    summary() {
      console.log('\n────────────────────────────────────────');
      console.log(passed + ' passed, ' + failed + ' failed');
      if (failures.length) {
        console.log('FAILURES:');
        failures.forEach((f) => console.log('  - ' + f));
      }
      return failed === 0;
    }
  };
  return runner;
}

export const BASE = 'https://center.example';

export function makeCtx({ path: p, method = 'GET', body, headers, env, origin, params }) {
  const h = new Headers(headers || {});
  let payload;
  if (body !== undefined) {
    if (!h.has('Content-Type')) h.set('Content-Type', 'application/json');
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  if (origin && !h.has('Origin')) h.set('Origin', origin);
  const request = new Request(BASE + p, { method, headers: h, body: payload });
  return { request, env, params: params || {}, data: {} };
}

export async function readJson(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { __raw: text }; }
}

/* data/schedule.json 을 돌려주는 Pages ASSETS 바인딩 흉내 */
export function makeAssets() {
  return {
    async fetch(req) {
      const url = new URL(typeof req === 'string' ? req : req.url);
      if (url.pathname === '/data/schedule.json') {
        return new Response(JSON.stringify(BASE_SCHEDULE), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }
  };
}
