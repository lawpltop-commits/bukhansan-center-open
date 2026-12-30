/* 오프라인 기본 캐시 — data/schedule.json 은 network-first, 그 외 같은 출처 파일은 cache-first
 * /api/* 와 /admin(및 관리자 자산)은 캐시하지 않고 항상 네트워크에서 바로 받습니다. */
var CACHE = 'center-open-v6';
var SHELL = [
  './',
  './index.html',
  './assets/style.css?v=5',
  './assets/app.js?v=5',
  './data/schedule.json',
  './manifest.webmanifest',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isSchedule(url) {
  return url.pathname === '/data/schedule.json' || url.pathname.slice(-20) === '/data/schedule.json';
}

/* 관리자 페이지·API·관리자 자산은 서비스 워커가 가로채지 않습니다 (항상 network-only) */
function isBypass(url) {
  var p = url.pathname;
  if (p === '/api' || p.indexOf('/api/') === 0) return true;
  if (p === '/admin' || p.indexOf('/admin/') === 0) return true;
  if (p.indexOf('/assets/admin.') === 0) return true;
  return false;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Open-Meteo 등 외부 API는 네트워크 그대로
  if (isBypass(url)) return; // 관리자·API는 브라우저 기본(네트워크) 동작

  if (isSchedule(url)) {
    // network-first: 최신 schedule.json 을 먼저 받고, 실패하면 캐시 사용
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./data/schedule.json');
        });
      })
    );
    return;
  }

  // cache-first (앱 셸)
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
