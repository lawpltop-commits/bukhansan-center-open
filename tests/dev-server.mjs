#!/usr/bin/env node
/* 로컬 개발용 서버 (Cloudflare 없이) — 저장소 루트 정적 파일 + functions/api 핸들러를 그대로 실행합니다.
 *
 *   node tests/dev-server.mjs [--port 8766] [--db .dev-center-open.sqlite]
 *
 *   입주민 화면: http://localhost:8766/
 *   관리자 화면: http://localhost:8766/admin/   (기본 ADMIN_PIN=246810 — 로컬 전용)
 *
 * 운영 배포에는 쓰이지 않습니다. 로컬 확인·자동 테스트 전용.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { D1Shim } from './d1-shim.mjs';

import * as scheduleMod from '../functions/api/schedule.js';
import * as loginMod from '../functions/api/admin/login.js';
import * as logoutMod from '../functions/api/admin/logout.js';
import * as meMod from '../functions/api/admin/me.js';
import * as seedMod from '../functions/api/admin/seed.js';
import * as noticesIndex from '../functions/api/admin/notices/index.js';
import * as noticeId from '../functions/api/admin/notices/[id].js';
import * as eventsIndex from '../functions/api/admin/events/index.js';
import * as eventDate from '../functions/api/admin/events/[date].js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations', '0001_init.sql'), 'utf8');

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf('--' + name);
  return i > -1 && args[i + 1] ? args[i + 1] : fallback;
}
const PORT = Number(arg('port', process.env.PORT || 8766));
const DB_PATH = arg('db', process.env.CENTER_DB || ':memory:');
const ADMIN_PIN = process.env.ADMIN_PIN || '246810';
const SESSION_SECRET = process.env.SESSION_SECRET || 'local-dev-session-secret';
const NO_DB = args.includes('--no-db');   // D1 바인딩 없음 상태 재현 (입주민 화면 폴백 검수)
const NO_PIN = args.includes('--no-pin'); // ADMIN_PIN 미설정 상태 재현

const db = new D1Shim(DB_PATH);
await db.exec(MIGRATION);

/* Cloudflare Pages 의 env.ASSETS 흉내 — 루트의 정적 파일을 읽습니다 */
const ASSETS = {
  async fetch(req) {
    const url = new URL(typeof req === 'string' ? req : req.url);
    let p = url.pathname;
    try { p = decodeURIComponent(p); } catch (e) { /* ignore */ }
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT)) return new Response('forbidden', { status: 403 });
    try {
      const body = fs.readFileSync(file);
      return new Response(body, { status: 200 });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  }
};

const env = { ADMIN_PIN: NO_PIN ? '' : ADMIN_PIN, SESSION_SECRET, ASSETS };
if (!NO_DB) env.DB = db;

const STATIC_ROUTES = {
  '/api/schedule': { GET: scheduleMod.onRequestGet },
  '/api/admin/login': { POST: loginMod.onRequestPost },
  '/api/admin/logout': { POST: logoutMod.onRequestPost },
  '/api/admin/me': { GET: meMod.onRequestGet },
  '/api/admin/seed': { POST: seedMod.onRequestPost },
  '/api/admin/notices': { GET: noticesIndex.onRequestGet, POST: noticesIndex.onRequestPost },
  '/api/admin/events': { GET: eventsIndex.onRequestGet }
};
const DYNAMIC_ROUTES = [
  { re: /^\/api\/admin\/notices\/([^/]+)$/, methods: { PUT: noticeId.onRequestPut, DELETE: noticeId.onRequestDelete }, param: 'id' },
  { re: /^\/api\/admin\/events\/([^/]+)$/, methods: { PUT: eventDate.onRequestPut, DELETE: eventDate.onRequestDelete }, param: 'date' }
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8'
};

/* 정적 서버로 노출하지 않을 경로 (Cloudflare Pages 의 functions/ 처럼) */
function isHiddenFromStatic(p) {
  return p === '/functions' || p.indexOf('/functions/') === 0 || p.indexOf('/.') === 0 || p.indexOf('/tests/') === 0;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function matchRoute(pathname) {
  if (STATIC_ROUTES[pathname]) return { methods: STATIC_ROUTES[pathname], params: {} };
  for (const r of DYNAMIC_ROUTES) {
    const m = pathname.match(r.re);
    if (m) {
      const params = {};
      params[r.param] = decodeURIComponent(m[1]);
      return { methods: r.methods, params };
    }
  }
  return null;
}

async function handleApi(req, res, url) {
  const route = matchRoute(url.pathname);
  if (!route) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'NOT_FOUND', message: '없는 API 주소입니다.' }));
    return;
  }
  const handler = route.methods[req.method];
  if (!handler) {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', 'Allow': Object.keys(route.methods).join(', ') });
    res.end(JSON.stringify({ ok: false, error: 'METHOD_NOT_ALLOWED', message: '허용되지 않은 메서드입니다.' }));
    return;
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v == null) continue;
    headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
  }
  const origin = 'http://' + (req.headers.host || ('localhost:' + PORT));
  const init = { method: req.method, headers: headers };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const buf = await readBody(req);
    if (buf.length) init.body = buf;
  }
  const request = new Request(origin + url.pathname + url.search, init);
  const response = await handler({ request: request, env: env, params: route.params, data: {} });
  const outHeaders = {};
  for (const [k, v] of response.headers) {
    if (k.toLowerCase() === 'set-cookie') continue;
    outHeaders[k] = v;
  }
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  if (cookies.length) outHeaders['Set-Cookie'] = cookies;
  res.writeHead(response.status, outHeaders);
  res.end(Buffer.from(await response.arrayBuffer()));
}

function serveStatic(req, res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch (e) { p = url.pathname; }
  if (p === '/admin') {
    res.writeHead(302, { Location: '/admin/' });
    res.end();
    return;
  }
  if (p === '/') p = '/index.html';
  if (isHiddenFromStatic(p)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }
  let file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('403'); return; }
  let stat = null;
  try { stat = fs.statSync(file); } catch (e) { stat = null; }
  if (stat && stat.isDirectory()) {
    file = path.join(file, 'index.html');
    try { stat = fs.statSync(file); } catch (e) { stat = null; }
  }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost:' + PORT); } catch (e) { res.writeHead(400); res.end('400'); return; }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => {
      console.error('[dev-server api error]', e && e.stack ? e.stack : e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'DEV_SERVER_ERROR', message: 'dev server error: ' + (e && e.message) }));
    });
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log('center-open dev server: http://localhost:' + PORT + '  (admin: /admin/, pin: ' + ADMIN_PIN + ', db: ' + DB_PATH + ')');
});
