/* 북한산 아이파크 스포츠센터 「스포츠센터 오늘 열까?」 — 정적 웹앱 (data/schedule.json 기반) */
(function () {
  'use strict';

  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var KST_MS = 9 * 60 * 60 * 1000;
  var EVENT_DEFAULT_LABEL = { maintenance: '보수', cleaning: '청소', hours: '단축', notice: '안내' };
  var state = {
    data: null,
    today: null,
    tab: 'today',
    calY: 0,
    calM: 0, // 1~12
    selected: null,
    big: false,
    dayEvents: {}
  };

  /* 홈 화면에 추가(스마트 설치 버튼) 상태 */
  var deferredInstall = null;   // beforeinstallprompt 이벤트 (안드로이드 크롬 등)
  var a2hsInstalled = false;    // appinstalled 수신 여부

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstall = e;
  });

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function parseDate(s) { var p = String(s).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function toDateStr(d) { return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function addDays(s, n) { var d = parseDate(s); d.setUTCDate(d.getUTCDate() + n); return toDateStr(d); }
  function dowOf(s) { return parseDate(s).getUTCDay(); }
  function kstNow() { return new Date(Date.now() + KST_MS); }
  function kstToday() { return toDateStr(kstNow()); }
  function kstMinutes() { var d = kstNow(); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function hmToMin(hm) { var p = String(hm).split(':').map(Number); return p[0] * 60 + p[1]; }
  function fmtMin(m) { return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60); }
  function money(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function won(n) { return money(n) + '원'; }
  function dateLong(s) { var d = parseDate(s); return d.getUTCFullYear() + '년 ' + (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 (' + DOW[d.getUTCDay()] + ')'; }
  function dateShort(s) { var d = parseDate(s); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일(' + DOW[d.getUTCDay()] + ')'; }
  function dateDot(s) { var d = parseDate(s); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + DOW[d.getUTCDay()] + ')'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escBr(s) { return esc(s).replace(/\n/g, '<br>'); }
  function safeGet(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function safeSet(key, v) { try { window.localStorage.setItem(key, v); } catch (e) { /* ignore */ } }

  /* ══════════════ 날짜 판정 (schedule.json 규칙 + 관리자 날짜 일정) ══════════════ */
  function eventOf(ds) {
    return (state.dayEvents && state.dayEvents[ds]) || null;
  }

  function closedInfo(ds) {
    var c = state.data.closed || {};
    var ev = eventOf(ds);
    if (ev && ev.kind === 'closed') return { closed: true, reason: ev.title || '임시휴관', kind: 'event', ord: 0, event: ev };
    if (c.dates && c.dates[ds]) return { closed: true, reason: c.dates[ds], kind: 'date', ord: 0 };
    var md = ds.slice(5);
    if (c.fixedMonthDay && c.fixedMonthDay[md]) return { closed: true, reason: c.fixedMonthDay[md], kind: 'fixed', ord: 0 };
    if (dowOf(ds) === 0) {
      var ord = Math.floor((Number(ds.slice(8, 10)) - 1) / 7) + 1;
      var ords = c.sundaysOfMonth || [2, 4];
      if (ords.indexOf(ord) !== -1) return { closed: true, reason: (c.sundaysLabel || '매월 2·4주 일요일'), kind: 'sun', ord: ord };
    }
    return null;
  }

  function specialOf(ds) {
    var list = state.data.specialDates || [];
    for (var i = 0; i < list.length; i++) if (list[i].date === ds) return list[i];
    return null;
  }

  function dayInfo(ds) {
    var H = state.data.hours;
    var holName = (state.data.holidays || {})[ds] || '';
    var ev = eventOf(ds);
    var sp = specialOf(ds);
    var eventSpecial = null;
    if (ev && ev.kind !== 'closed') {
      eventSpecial = {
        date: ds,
        label: ev.label || EVENT_DEFAULT_LABEL[ev.kind] || '안내',
        title: ev.title || '',
        message: ev.message || '',
        event: ev
      };
    }
    var special = eventSpecial || sp;
    var ci = closedInfo(ds);
    var dow = dowOf(ds);
    if (ci) {
      return {
        date: ds, closed: true, reason: ci.reason, kind: ci.kind, ord: ci.ord, holidayName: holName,
        special: (ci.kind === 'event' ? null : special), event: ev || null, hours: null, type: 'closed', hoursChanged: false
      };
    }
    var baseHours, type;
    if (holName) { baseHours = H.holiday; type = 'holiday'; }
    else if (dow === 0) { baseHours = H.sun; type = 'sun'; }
    else if (dow === 6) { baseHours = H.sat; type = 'sat'; }
    else { baseHours = H.weekday; type = 'weekday'; }
    var hours = baseHours;
    var hoursChanged = false;
    if (ev && (ev.openTime || ev.closeTime)) {
      hours = { label: '변경', short: '변경', open: ev.openTime || baseHours.open, close: ev.closeTime || baseHours.close };
      hoursChanged = true;
    }
    return {
      date: ds, closed: false, reason: '', holidayName: holName, special: special, event: ev || null,
      hours: hours, type: type, hoursChanged: hoursChanged
    };
  }

  function nextOpenDay(fromDs) {
    var d = fromDs, i = 0;
    do { d = addDays(d, 1); i++; } while (closedInfo(d) && i < 90);
    return d;
  }

  /* ══════════════ 오늘 화면 ══════════════ */
  function renderToday() {
    var ds = state.today;
    var info = dayInfo(ds);
    var card = $('statusCard');
    var badge = $('statusBadge');
    var headline = $('statusHeadline');
    var hoursEl = $('statusHours');
    var subEl = $('statusSub');
    var nextEl = $('statusNext');
    var nowMin = kstMinutes();

    $('todayDateLabel').textContent = dateLong(ds);
    card.classList.remove('is-closed', 'is-pre', 'is-after');

    var extra = '';
    if (info.holidayName && !info.closed) extra = '오늘은 ' + info.holidayName + ' · 일/공휴일 시간(10:00~18:00)으로 운영해요.';
    if (info.holidayName && info.closed && info.kind !== 'fixed') extra = '오늘은 ' + info.holidayName + '입니다.';
    if (info.special) extra = (extra ? extra + ' ' : '') + info.special.title + (info.special.message ? ' — ' + info.special.message : '');
    if (info.closed && info.event && info.event.kind === 'closed' && info.event.message) extra = info.event.message;

    if (info.closed) {
      card.classList.add('is-closed');
      badge.textContent = 'CLOSED · 휴관';
      headline.textContent = '오늘은 휴관이에요';
      hoursEl.textContent = info.reason;
      var nd = nextOpenDay(ds);
      var nh = dayInfo(nd).hours;
      subEl.textContent = '다음 운영일 ' + dateShort(nd) + ' · ' + nh.open + ' ~ ' + nh.close;
      nextEl.textContent = extra;
      return;
    }

    var h = info.hours;
    var openMin = hmToMin(h.open);
    var closeMin = hmToMin(h.close);
    var entryMin = closeMin - 30;
    hoursEl.textContent = h.open + ' ~ ' + h.close;

    if (nowMin < openMin) {
      card.classList.add('is-pre');
      badge.textContent = 'OPEN · 오픈 전';
      headline.textContent = '오늘 ' + h.open + '에 문을 열어요';
      var leftOpen = openMin - nowMin;
      subEl.textContent = '오픈까지 ' + Math.floor(leftOpen / 60) + '시간 ' + (leftOpen % 60) + '분 남음 · 입장 마감 ' + fmtMin(entryMin);
      nextEl.textContent = extra;
    } else if (nowMin < closeMin) {
      badge.textContent = 'OPEN · 영업중';
      headline.textContent = '오늘 정상 오픈해요!';
      var left = closeMin - nowMin;
      var leftTxt = left >= 60 ? Math.floor(left / 60) + '시간 ' + (left % 60) + '분' : left + '분';
      subEl.textContent = '마감까지 ' + leftTxt + ' 남음 · 입장 마감 ' + fmtMin(entryMin) + (nowMin >= entryMin ? ' (입장 마감 시간이 지났어요)' : '');
      nextEl.textContent = extra;
    } else {
      card.classList.add('is-after');
      badge.textContent = 'CLOSED · 영업 종료';
      headline.textContent = '오늘 영업이 끝났어요';
      var n2 = nextOpenDay(ds);
      var h2 = dayInfo(n2).hours;
      subEl.textContent = '다음 운영일 ' + dateShort(n2) + ' · ' + h2.open + ' ~ ' + h2.close;
      nextEl.textContent = extra;
    }
  }

  function renderNotices() {
    var list = $('noticeList');
    var notices = state.data.notices || [];
    if (!notices.length) {
      list.innerHTML = '<li class="notice"><div class="notice-body"><p class="notice-text">현재 공지사항이 없습니다.</p></div></li>';
    } else {
      list.innerHTML = notices.map(function (n) {
        return '<li class="notice">' +
          '<span class="notice-tag tag-' + esc(n.tone || 'blue') + '">' + esc(n.tag || '안내') + '</span>' +
          '<div class="notice-body"><p class="notice-title">' + escBr(n.title) + '</p>' +
          '<p class="notice-text">' + escBr(n.body) + '</p></div></li>';
      }).join('');
    }
    $('entryNote').textContent = state.data.entryNote || '';
  }

  /* ── 날씨 · 미세먼지 (Open-Meteo, API 키 불필요) ── */
  var WMO = {
    0: ['맑음', '☀️'], 1: ['대체로 맑음', '🌤️'], 2: ['구름조금', '⛅'], 3: ['흐림', '☁️'],
    45: ['안개', '🌫️'], 48: ['안개', '🌫️'],
    51: ['이슬비', '🌦️'], 53: ['이슬비', '🌦️'], 55: ['이슬비', '🌦️'], 56: ['어는 비', '🌧️'], 57: ['어는 비', '🌧️'],
    61: ['비', '🌧️'], 63: ['비', '🌧️'], 65: ['비', '🌧️'], 66: ['진눈깨비', '🌨️'], 67: ['진눈깨비', '🌨️'],
    71: ['눈', '❄️'], 73: ['눈', '❄️'], 75: ['눈', '❄️'], 77: ['눈', '❄️'],
    80: ['소나기', '🌦️'], 81: ['소나기', '🌦️'], 82: ['소나기', '🌦️'],
    85: ['소낙눈', '🌨️'], 86: ['소낙눈', '🌨️'], 95: ['뇌우', '⛈️'], 96: ['뇌우', '⛈️'], 99: ['뇌우', '⛈️']
  };

  function pm10Grade(v) {
    if (v == null || isNaN(v)) return null;
    if (v <= 30) return { label: '좋음', cls: 'grade-good' };
    if (v <= 80) return { label: '보통', cls: 'grade-mid' };
    if (v <= 150) return { label: '나쁨', cls: 'grade-bad' };
    return { label: '매우나쁨', cls: 'grade-worst' };
  }
  function pm25Grade(v) {
    if (v == null || isNaN(v)) return null;
    if (v <= 15) return { label: '좋음', cls: 'grade-good' };
    if (v <= 35) return { label: '보통', cls: 'grade-mid' };
    if (v <= 75) return { label: '나쁨', cls: 'grade-bad' };
    return { label: '매우나쁨', cls: 'grade-worst' };
  }

  function fetchJson(url, ms) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 8000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (timer) clearTimeout(timer); return j; }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  function weatherErr(cardId, mainId, subId) {
    $(cardId).classList.add('is-error');
    $(mainId).textContent = '조회 실패';
    $(subId).textContent = '재시도';
  }

  function loadWeather() {
    var w = state.data.weather || { lat: 37.653, lon: 127.047, place: '도봉구 창동' };
    var wCard = $('weatherCard'), aCard = $('airCard');
    wCard.classList.remove('is-error'); aCard.classList.remove('is-error');
    $('weatherMain').textContent = '날씨 …';
    $('weatherMain').className = 'wx-chip-txt';
    $('weatherSub').textContent = '';
    $('airMain').textContent = '공기질 …';
    $('airMain').className = 'wx-chip-txt';
    $('airSub').textContent = '';

    var fUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + w.lat + '&longitude=' + w.lon +
      '&current=temperature_2m,apparent_temperature,weather_code' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Asia%2FSeoul&forecast_days=1';
    var aUrl = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + w.lat + '&longitude=' + w.lon +
      '&current=pm10,pm2_5,european_aqi&timezone=Asia%2FSeoul';

    fetchJson(fUrl, 8000).then(function (j) {
      var cur = j.current || {};
      var daily = j.daily || {};
      var code = cur.weather_code;
      var wm = WMO[code] || ['날씨', '🌡️'];
      var t = Math.round(Number(cur.temperature_2m));
      var tTxt = (isNaN(t) ? '-' : (t > 0 ? '+' + t : '' + t)) + '°';
      $('weatherMain').textContent = wm[1] + ' ' + tTxt;
      var prob = daily.precipitation_probability_max && daily.precipitation_probability_max[0];
      prob = (prob == null || isNaN(prob)) ? 0 : Math.round(prob);
      var tmax = daily.temperature_2m_max && daily.temperature_2m_max[0];
      var tmin = daily.temperature_2m_min && daily.temperature_2m_min[0];
      $('weatherSub').textContent = (prob >= 50 ? '☔' + prob + '% ' : '') + Math.round(tmin) + '°/' + Math.round(tmax) + '°';
    }).catch(function () {
      weatherErr('weatherCard', 'weatherMain', 'weatherSub');
    });

    fetchJson(aUrl, 8000).then(function (j) {
      var cur = j.current || {};
      var pm10 = cur.pm10, pm25 = cur.pm2_5;
      var g10 = pm10Grade(pm10), g25 = pm25Grade(pm25);
      var order = { '좋음': 1, '보통': 2, '나쁨': 3, '매우나쁨': 4 };
      var worst = g10 && g25 ? (order[g10.label] >= order[g25.label] ? g10 : g25) : (g10 || g25);
      var main = $('airMain');
      if (!worst) {
        weatherErr('airCard', 'airMain', 'airSub');
        return;
      }
      main.textContent = '공기 ' + worst.label;
      main.className = 'wx-chip-txt ' + worst.cls;
      $('airSub').textContent = '미세' + Math.round(pm10) + '·초' + Math.round(pm25);
    }).catch(function () {
      weatherErr('airCard', 'airMain', 'airSub');
    });
  }

  /* ══════════════ 운영달력 ══════════════ */
  function monthLabel(y, m) { return y + '년 ' + m + '월'; }

  function setMonth(y, m) {
    if (m < 1) { y--; m = 12; }
    if (m > 12) { y++; m = 1; }
    state.calY = y; state.calM = m;
    var inMonth = state.selected && state.selected.slice(0, 7) === y + '-' + pad2(m);
    if (!inMonth) state.selected = (state.today.slice(0, 7) === y + '-' + pad2(m)) ? state.today : null;
    renderCalendar();
  }

  function renderCalendar() {
    var y = state.calY, m = state.calM;
    $('calMonthLabel').textContent = monthLabel(y, m);
    var first = y + '-' + pad2(m) + '-01';
    var startDow = dowOf(first);
    var daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var html = '';
    var i, d, ds, info;
    for (i = 0; i < startDow; i++) html += '<div class="cal-cell is-empty" aria-hidden="true"></div>';
    for (d = 1; d <= daysInMonth; d++) {
      ds = y + '-' + pad2(m) + '-' + pad2(d);
      info = dayInfo(ds);
      var dow = dowOf(ds);
      var cls = ['cal-cell'];
      if (dow === 0) cls.push('is-sun');
      if (dow === 6) cls.push('is-sat');
      if (info.closed) cls.push('is-closed');
      else cls.push('is-open');
      if (info.special) cls.push('is-special');
      if (ds === state.today) cls.push('is-today');
      if (ds === state.selected) cls.push('is-selected');
      var mark;
      if (info.closed) {
        mark = '<span class="d-mark">휴관</span>';
      } else if (info.special) {
        mark = '<span class="d-mark">' + esc(info.special.label) + '</span><span class="d-time">' + esc(info.hours.open) + '<br>~' + esc(info.hours.close) + '</span>';
      } else {
        mark = '<span class="d-time">' + esc(info.hours.open) + '<br>~' + esc(info.hours.close) + '</span>';
      }
      var aria = dateShort(ds) + ' ' + (info.closed ? '휴관 ' + info.reason : '영업 ' + info.hours.open + '~' + info.hours.close) + (info.special ? ' · ' + info.special.title : '');
      html += '<button type="button" class="' + cls.join(' ') + '" data-date="' + ds + '" role="gridcell" aria-label="' + esc(aria) + '"' + (ds === state.selected ? ' aria-selected="true"' : '') + '>' +
        '<span class="d-num">' + d + '</span>' + mark + '</button>';
    }
    var total = startDow + daysInMonth;
    var tail = (7 - (total % 7)) % 7;
    for (i = 0; i < tail; i++) html += '<div class="cal-cell is-empty" aria-hidden="true"></div>';
    var grid = $('calGrid');
    grid.innerHTML = html;
    var cells = grid.querySelectorAll('.cal-cell[data-date]');
    for (i = 0; i < cells.length; i++) {
      cells[i].addEventListener('click', function () {
        state.selected = this.getAttribute('data-date');
        renderCalendar();
      });
    }
    renderCalDetail();
    renderCalSummary();
  }

  function renderCalDetail() {
    var box = $('calDetail');
    var ds = state.selected;
    if (!ds) {
      box.className = 'cal-detail';
      box.innerHTML = '<p class="cd-date">날짜를 눌러 보세요</p><p class="cd-msg">달력에서 날짜를 누르면 그날의 영업·휴관과 운영시간이 여기에 표시됩니다.</p>';
      return;
    }
    var info = dayInfo(ds);
    box.className = 'cal-detail' + (info.closed ? ' is-closed' : '');
    var badge, badgeCls, hoursTxt, msg;
    if (info.closed) {
      badge = '휴관'; badgeCls = 'closed';
      hoursTxt = '휴관일';
      if (info.kind === 'event') {
        msg = info.reason + (info.event && info.event.message ? ' — ' + info.event.message : '');
      } else {
        msg = info.reason + (info.kind === 'sun' ? ' 정기휴관입니다.' : ' 휴관입니다.');
      }
    } else if (info.type === 'holiday') {
      badge = '공휴일 운영'; badgeCls = 'holiday';
      hoursTxt = info.hours.open + ' ~ ' + info.hours.close;
      msg = info.holidayName + ' · 일/공휴일 시간(10:00~18:00)으로 운영합니다.';
    } else if (info.type === 'sun') {
      badge = '정상 영업'; badgeCls = '';
      hoursTxt = info.hours.open + ' ~ ' + info.hours.close;
      msg = '일요일 운영시간(10:00~18:00)으로 운영합니다.';
    } else if (info.type === 'sat') {
      badge = '정상 영업'; badgeCls = '';
      hoursTxt = info.hours.open + ' ~ ' + info.hours.close;
      msg = '토요일 운영시간(05:30~21:00)으로 운영합니다.';
    } else {
      badge = '정상 영업'; badgeCls = '';
      hoursTxt = info.hours.open + ' ~ ' + info.hours.close;
      msg = '평일 운영시간(05:30~23:00)으로 운영합니다.';
    }
    if (!info.closed && info.hoursChanged) {
      msg = '이 날은 운영시간이 변경되었습니다 (' + info.hours.open + ' ~ ' + info.hours.close + ').';
    }
    var sub = '';
    if (!info.closed) {
      var h = info.hours;
      sub = '입장 마감 ' + fmtMin(hmToMin(h.close) - 30) + ' (운영 종료 30분 전)';
      if (ds === state.today) sub = '오늘 · ' + sub;
    } else {
      var nd = nextOpenDay(ds);
      var nh = dayInfo(nd).hours;
      sub = '다음 운영일: ' + dateShort(nd) + ' ' + nh.open + ' ~ ' + nh.close;
    }
    var spHtml = info.special
      ? '<p class="cd-msg">📌 ' + escBr(info.special.title) + (info.special.message ? ' — ' + escBr(info.special.message) : '') + '</p>'
      : '';
    box.innerHTML =
      '<p class="cd-date">' + dateLong(ds) + '</p>' +
      '<span class="cd-badge ' + badgeCls + '">' + badge + '</span>' +
      '<p class="cd-hours">' + esc(hoursTxt) + '</p>' +
      '<p class="cd-msg">' + escBr(msg) + '</p>' +
      spHtml +
      '<p class="cd-sub">' + esc(sub) + '</p>';
  }

  function renderCalSummary() {
    var y = state.calY, m = state.calM;
    var first = y + '-' + pad2(m) + '-01';
    var daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var closedItems = [], specialItems = [];
    for (var d = 1; d <= daysInMonth; d++) {
      var ds = y + '-' + pad2(m) + '-' + pad2(d);
      var info = dayInfo(ds);
      if (info.closed) {
        closedItems.push('<li class="s-closed"><span class="s-date">' + dateDot(ds) + '</span><span class="s-reason">' + esc(info.reason) + '</span></li>');
      }
      if (info.special) {
        specialItems.push('<li class="s-special"><span class="s-date">' + dateDot(ds) + '</span><span>' + esc(info.special.title) + '</span></li>');
      }
    }
    var H = state.data.hours;
    var html = '';
    html += '<div class="sum-card"><h3>휴관일</h3>' +
      (closedItems.length ? '<ul class="sum-list">' + closedItems.join('') + '</ul>' : '<p class="sum-empty">이달에는 휴관일이 없습니다.</p>') + '</div>';
    if (specialItems.length) {
      html += '<div class="sum-card"><h3>특이일</h3><ul class="sum-list">' + specialItems.join('') + '</ul></div>';
    }
    html += '<div class="sum-card"><h3>요일별 기본 운영시간</h3><ul class="sum-hours">' +
      '<li><span class="h-label">' + esc(H.weekday.label) + '</span><span class="h-time">' + H.weekday.open + ' ~ ' + H.weekday.close + '</span></li>' +
      '<li><span class="h-label">' + esc(H.sat.label) + '</span><span class="h-time">' + H.sat.open + ' ~ ' + H.sat.close + '</span></li>' +
      '<li><span class="h-label">' + esc(H.sun.label) + '</span><span class="h-time">' + H.sun.open + ' ~ ' + H.sun.close + '</span></li>' +
      '</ul><p class="info-lead" style="margin:8px 0 0">정기휴관: ' + esc((state.data.closed.sundaysLabel || '')) + ' · 신정(1/1) · 삼일절(3/1) · 근로자의 날(5/1) · 광복절(8/15) · 개천절(10/3) · 설날·추석 연휴(각 3일)' +
      '<br>※ ' + esc(state.data.entryNote || '') + '</p></div>';
    $('calSummary').innerHTML = html;
  }

  /* ══════════════ 가격안내 ══════════════ */
  function renderPrice() {
    var f = state.data.fees || {};
    var html = '';
    // 1) 기본 프로그램별 월 이용금액
    var rows = '';
    var progs = f.programs || [];
    for (var i = 0; i < progs.length; i++) {
      var p = progs[i];
      var rl = p.rows.length;
      for (var r = 0; r < rl; r++) {
        var row = p.rows[r];
        rows += '<tr' + (r === rl - 1 ? ' class="group-end"' : '') + '>';
        if (r === 0) rows += '<td rowspan="' + rl + '">' + esc(p.name).replace('·', '·<br>') + '</td>';
        rows += '<td>' + esc(row.period) + '</td><td>' + money(row.general) + '</td><td class="student">' + money(row.student) + '</td></tr>';
      }
    }
    html += '<div class="info-card"><h2>' + esc(f.title || '기본 프로그램별 월 이용금액') + '</h2>' +
      '<p class="info-lead">금액 단위: 원 · 일반 / 학생(만 18세 이하)</p>' +
      '<table class="fee-table"><colgroup><col style="width:25%"><col style="width:24%"><col style="width:25.5%"><col style="width:25.5%"></colgroup>' +
      '<thead><tr><th>종목</th><th>기간</th><th>일반</th><th class="student">학생</th></tr></thead><tbody>' + rows + '</tbody></table></div>';

    // 2) 부대시설 (개인 사물함)
    var lk = f.locker;
    if (lk) {
      var lrows = (lk.rows || []).map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td class="price">' + won(r.price) + '</td></tr>';
      }).join('');
      html += '<div class="info-card"><h2>' + esc(lk.title) + '</h2>' +
        '<table class="mini-table"><colgroup><col style="width:58%"><col style="width:42%"></colgroup>' +
        '<thead><tr><th>구분</th><th>이용금액</th></tr></thead><tbody>' + lrows +
        '<tr class="tbl-note-row"><td colspan="2">보증금 ' + money(lk.deposit) + '원 (별도) · 회원기간 종료·휴회 시 락카 유지 여부를 데스크에 꼭 알려 주세요.</td></tr>' +
        '</tbody></table></div>';
    }

    // 3) 레슨 상세 내역 (골프 · 탁구)
    var ls = f.lessons;
    if (ls) {
      var g = ls.golf;
      var lrows2 = '';
      for (var a = 0; a < g.rows.length; a++) {
        var gr = g.rows[a];
        lrows2 += '<tr><td>' + esc(gr.name) + '</td><td class="center">' + esc(gr.count) + '</td><td class="price">' + won(gr.price) + '</td>' +
          (a === 0 ? '<td class="center" rowspan="' + g.rows.length + '">' + esc(g.time) + '</td>' : '') + '</tr>';
      }
      html += '<div class="info-card"><h2>' + esc(ls.title) + '</h2>' +
        '<h3>골프</h3>' +
        '<table class="mini-table"><colgroup><col style="width:34%"><col style="width:18%"><col style="width:24%"><col style="width:24%"></colgroup>' +
        '<thead><tr><th>종목</th><th class="center">구분</th><th>금액</th><th class="center">시간</th></tr></thead><tbody>' + lrows2 + '</tbody></table>';
      var tt = ls.tableTennis;
      if (tt) {
        html += '<h3>탁구</h3>' +
          '<table class="mini-table"><colgroup><col style="width:34%"><col style="width:18%"><col style="width:24%"><col style="width:24%"></colgroup>' +
          '<thead><tr><th>종목</th><th class="center">구분</th><th>금액</th><th class="center">시간</th></tr></thead><tbody>' +
          '<tr><td>' + esc(tt.name) + '</td><td class="center">' + esc(tt.rows[0].count) + '</td><td class="price">' + won(tt.rows[0].price) + '</td><td class="center">' + esc(tt.time) + '</td></tr>' +
          '</tbody></table>';
      }
      html += '</div>';
    }

    // 4) 스크린골프
    if (ls && ls.screenGolf) {
      var sg = ls.screenGolf;
      var srows = sg.rows.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td class="center">' + esc(r.count) + '</td><td class="price">' + won(r.price) + '</td></tr>';
      }).join('');
      html += '<div class="info-card"><h2>스크린골프</h2>' +
        '<p class="info-lead">' + esc(sg.badge || '') + '</p>' +
        '<table class="mini-table"><colgroup><col style="width:52%"><col style="width:20%"><col style="width:28%"></colgroup>' +
        '<thead><tr><th>시간대</th><th class="center">구분</th><th>금액</th></tr></thead><tbody>' + srows +
        (sg.note ? '<tr class="tbl-note-row"><td colspan="3">※ ' + esc(sg.note) + '</td></tr>' : '') +
        '</tbody></table>' +
        '<p style="margin:12px 0 0"><a class="btn btn-primary" style="width:100%" href="' + esc(state.data.center.golfBookingUrl) + '" target="_blank" rel="noopener">스크린골프 예약하러 가기</a></p></div>';
    }

    // 5) 일일입장
    var daily = f.daily;
    if (daily) {
      html += '<div class="info-card"><h2>' + esc(daily.title) + '</h2><div class="daily-grid">' +
        daily.rows.map(function (r) {
          return '<div class="daily-item"><span class="d-name">' + esc(r.name) + '</span><span class="d-price">' + won(r.price) + '</span></div>';
        }).join('') + '</div></div>';
    }

    // 6) 결제 · 학생 안내
    if (f.paymentNotes && f.paymentNotes.length) {
      html += '<div class="info-card"><h2>결제 · 학생 안내</h2><ul class="price-note-list">' +
        f.paymentNotes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    }

    $('priceContent').innerHTML = html;
  }

  /* ══════════════ GX·안내 ══════════════ */
  function isGxDay(ds) {
    var info = dayInfo(ds);
    if (info.closed) return false;
    if (info.type === 'holiday') return false;
    var dow = dowOf(ds);
    return dow >= 1 && dow <= 5;
  }

  function renderGuide() {
    var gx = state.data.gx || {};
    var todayInfo = dayInfo(state.today);
    var todayDow = dowOf(state.today);
    var gxToday = isGxDay(state.today);

    var todayCount = 0;
    if (gxToday) {
      (gx.classes || []).forEach(function (c) { if (c.days.indexOf(todayDow) !== -1) todayCount++; });
    }
    var html = '';

    html += '<div class="info-card"><h2>' + esc(gx.title || '특별프로그램(GX)') + '</h2>';
    if (!gxToday) {
      var why = todayInfo.closed ? '오늘은 휴관일' : (todayInfo.type === 'holiday' ? '오늘은 공휴일' : '주말');
      html += '<div class="gx-closed-note">' + why + '이라 오늘은 GX 수업이 없어요. (토·일·공휴일·대체휴일 휴강)</div>';
    }
    html += '<div class="gx-banner"><span>' + esc(gx.registerNote || '등록은 매월 26일부터 · 매월 1일 개강') + '</span>' +
      (gxToday ? '<span class="gb-sub">오늘(' + DOW[todayDow] + ') 진행 ' + todayCount + '개 수업</span>' : '') + '</div>';

    html += '<div class="gx-list">';
    (gx.classes || []).forEach(function (c) {
      var isToday = gxToday && c.days.indexOf(todayDow) !== -1;
      var price = c.samePrice || c.general === c.student
        ? '일반·학생 동일<br><b>' + won(c.general) + '</b>'
        : '일반 <b>' + won(c.general) + '</b><br>학생 <b>' + won(c.student) + '</b>';
      html += '<div class="gx-item' + (isToday ? ' is-today' : '') + '">' +
        '<div class="gx-main"><div class="gx-name">' + esc(c.name) + (isToday ? ' <span class="gx-today-badge">오늘 진행</span>' : '') + '</div>' +
        '<div class="gx-meta">' + esc(c.time) + ' · ' + esc(c.daysLabel) + '</div></div>' +
        '<div class="gx-price">' + price + '</div></div>';
    });
    html += '</div>';

    if (gx.notes && gx.notes.length) {
      html += '<h3>유의사항</h3><ul class="gx-note-list">' +
        gx.notes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    }
    html += '</div>';

    var rules = state.data.rules;
    if (rules) {
      html += '<div class="info-card"><h2>' + esc(rules.title || '핵심 이용 수칙') + '</h2><ul class="rule-list">' +
        (rules.items || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    }

    html += '<div class="info-card"><h2>문의</h2><p class="info-lead" style="margin:0 0 10px">' +
      esc(state.data.center.name) + ' 데스크</p>' +
      '<a class="btn btn-amber" style="width:100%" href="' + esc(state.data.center.phoneHref) + '">데스크 ' + esc(state.data.center.phone) + '</a></div>';

    $('guideContent').innerHTML = html;
  }

  /* ══════════════ 탭 · 큰글씨 ══════════════ */
  function switchTab(tab) {
    state.tab = tab;
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === tab;
      tabs[i].classList.toggle('is-active', on);
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    ['today', 'calendar', 'price', 'guide'].forEach(function (t) {
      var v = $('view-' + t);
      if (v) v.hidden = (t !== tab);
    });
    $('actionBar').hidden = (tab !== 'today');
    window.scrollTo(0, 0);
  }

  function applyBig(on) {
    state.big = !!on;
    document.documentElement.classList.toggle('big', state.big);
    var btn = $('bigToggle');
    btn.setAttribute('aria-pressed', state.big ? 'true' : 'false');
    btn.textContent = state.big ? '큰글씨 ON' : '큰글씨';
    safeSet('centerOpenBig', state.big ? '1' : '0');
  }

  /* ══════════════ 관리자 데이터(공지·날짜 일정) 병합 ══════════════ */
  function toneFromBadge(b) {
    return { '휴관': 'red', '보수': 'amber', '청소': 'amber', '예약': 'green' }[b] || 'blue';
  }

  function mergeExtras(data, extras) {
    state.dayEvents = {};
    if (!extras || extras.ok === false) return;
    if (extras.noticesReady && Array.isArray(extras.notices)) {
      data.notices = extras.notices.map(function (n) {
        return { tag: n.badge || '안내', tone: toneFromBadge(n.badge), title: n.title, body: n.body, pinned: !!n.pinned };
      });
    }
    var list = Array.isArray(extras.dayEvents) ? extras.dayEvents : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].date) state.dayEvents[list[i].date] = list[i];
    }
  }

  /* ══════════════ 홈 화면에 추가 (스마트 설치 버튼 · 기기별 큰 글씨 안내 모달) ══════════════ */
  function a2hsIsStandalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    } catch (e) { return false; }
  }

  /* 기기·브라우저 판별 → 큰 글씨 단계 안내 */
  function a2hsGuide() {
    var ua = navigator.userAgent || '';
    var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var iosSteps = [
      '화면 아래 공유 버튼(□↑) 누르기',
      '아래로 내려 [홈 화면에 추가] 누르기',
      '오른쪽 위 [추가] 누르기'
    ];
    // 카카오톡 등 인앱 브라우저 — 먼저 다른 브라우저로 열어야 함
    if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|Twitter/i.test(ua)) {
      return {
        sub: '카카오톡·앱 안에서 열었을 때',
        steps: [
          '오른쪽 아래 점 3개(⋮) → 다른 브라우저로 열기',
          isIOS ? '화면 아래 공유 버튼(□↑) 누르기' : '오른쪽 위 점 3개(⋮) 누르기',
          isIOS ? '아래로 내려 [홈 화면에 추가] → 오른쪽 위 [추가] 누르기' : '[홈 화면에 추가] → [추가] 누르기'
        ],
        note: '카카오톡 같은 앱 안에서는 바로 추가할 수 없어요. 다른 브라우저로 연 뒤에 해 주세요.'
      };
    }
    if (/SamsungBrowser/i.test(ua)) {
      return {
        sub: '삼성 인터넷에서 추가하는 방법',
        steps: [
          '오른쪽 아래 줄 3개(≡) 누르기',
          '현재 페이지 추가 → 홈 화면 누르기',
          '추가 누르기'
        ],
        note: ''
      };
    }
    if (isIOS) {
      return { sub: '아이폰 사파리에서 추가하는 방법', steps: iosSteps, note: '한 번 추가하면 홈 화면 아이콘으로 앱처럼 열려요.' };
    }
    if (/Android/i.test(ua)) {
      return {
        sub: '안드로이드 크롬에서 추가하는 방법',
        steps: [
          '오른쪽 위 점 3개(⋮) 누르기',
          '홈 화면에 추가 누르기',
          '추가(또는 설치) 누르기'
        ],
        note: ''
      };
    }
    return {
      sub: '컴퓨터 브라우저에서 추가하는 방법',
      steps: [
        '주소창 오른쪽 설치 아이콘 누르기',
        '또는 브라우저 메뉴 → 홈 화면/앱에 추가 누르기'
      ],
      note: '휴대폰에서는 화면 아래 공유 버튼이나 브라우저 메뉴로 추가할 수 있어요.'
    };
  }

  function closeA2hsModal() {
    var modal = $('a2hsModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    modal.classList.remove('is-open');
    document.documentElement.classList.remove('a2hs-lock');
    var btn = $('a2hsBtn');
    if (btn && !btn.hidden) { try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function openA2hsModal() {
    var modal = $('a2hsModal');
    if (!modal) return;
    var g = a2hsGuide();
    $('a2hsSub').textContent = g.sub;
    var steps = $('a2hsSteps');
    steps.innerHTML = '';
    for (var i = 0; i < g.steps.length; i++) {
      var li = document.createElement('li');
      li.textContent = g.steps[i];
      steps.appendChild(li);
    }
    var note = $('a2hsNote');
    note.textContent = g.note || '';
    note.hidden = !g.note;
    modal.hidden = false;
    modal.classList.add('is-open');
    document.documentElement.classList.add('a2hs-lock');
    var ok = $('a2hsOk');
    if (ok) { try { ok.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  /* beforeinstallprompt 가 있으면(안드로이드 크롬 등) 브라우저 공식 설치 팝업을 바로 띄웁니다 */
  function tryNativeInstallPrompt() {
    if (!deferredInstall) return Promise.resolve(false);
    var ev = deferredInstall;
    deferredInstall = null;
    return Promise.resolve()
      .then(function () { return ev.prompt(); })
      .then(function () { return ev.userChoice; })
      .then(function () { return true; }, function () { return true; });
  }

  function setupA2hs() {
    var btn = $('a2hsBtn');
    var modal = $('a2hsModal');
    if (!btn || !modal) return;
    var sync = function () { btn.hidden = a2hsInstalled || a2hsIsStandalone(); };
    sync();
    window.addEventListener('appinstalled', function () {
      a2hsInstalled = true;
      deferredInstall = null;
      closeA2hsModal();
      sync();
    });
    if (window.matchMedia) {
      try {
        var mq = window.matchMedia('(display-mode: standalone)');
        if (mq && mq.addEventListener) mq.addEventListener('change', sync);
      } catch (e) { /* ignore */ }
    }
    btn.addEventListener('click', function () {
      tryNativeInstallPrompt().then(function (handled) {
        if (!handled) openA2hsModal();
      });
    });
    var back = $('a2hsBack');
    if (back) back.addEventListener('click', closeA2hsModal);
    var x = $('a2hsX');
    if (x) x.addEventListener('click', closeA2hsModal);
    var ok = $('a2hsOk');
    if (ok) ok.addEventListener('click', closeA2hsModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeA2hsModal(); });
  }

  /* ══════════════ 시작 ══════════════ */
  function init(data, extras) {
    state.data = data;
    mergeExtras(data, extras);
    state.today = kstToday();
    state.calY = Number(state.today.slice(0, 4));
    state.calM = Number(state.today.slice(5, 7));
    state.selected = state.today;

    var c = data.center || {};
    $('brandTop').textContent = c.topLabel || '북한산 아이파크';
    $('credit').textContent = c.credit || 'Created by JOON';
    $('siteTitle').textContent = c.title || '스포츠센터 오늘 열까?';
    $('golfLink').href = c.golfBookingUrl || 'https://bukhansan-golf-booking.pages.dev';
    $('golfLink').textContent = c.golfBookingLabel || '스크린골프 예약하러 가기';
    $('deskLink').href = c.phoneHref || 'tel:029990055';
    $('deskLink').textContent = '데스크 ' + (c.phone || '02-999-0055');

    renderToday();
    renderNotices();
    renderCalendar();
    renderPrice();
    renderGuide();
    loadWeather();

    window.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.tab') : null;
      if (t) switchTab(t.getAttribute('data-tab'));
    });
    $('goCalendar').addEventListener('click', function () {
      state.calY = Number(state.today.slice(0, 4));
      state.calM = Number(state.today.slice(5, 7));
      state.selected = state.today;
      renderCalendar();
      switchTab('calendar');
    });
    $('calPrev').addEventListener('click', function () { setMonth(state.calY, state.calM - 1); });
    $('calNext').addEventListener('click', function () { setMonth(state.calY, state.calM + 1); });
    $('calTodayBtn').addEventListener('click', function () {
      state.calY = Number(state.today.slice(0, 4));
      state.calM = Number(state.today.slice(5, 7));
      state.selected = state.today;
      renderCalendar();
    });
    $('bigToggle').addEventListener('click', function () { applyBig(!state.big); });
    $('weatherCard').addEventListener('click', loadWeather);
    $('airCard').addEventListener('click', loadWeather);

    applyBig(safeGet('centerOpenBig') === '1');
    setupA2hs();   // 홈 화면에 추가 버튼 (standalone 이면 숨김)

    // 오늘 화면은 시간이 흐르면 마감 안내가 바뀌므로 1분마다 갱신
    setInterval(function () {
      var t = kstToday();
      if (t !== state.today) { state.today = t; renderToday(); renderCalendar(); renderGuide(); }
      else if (state.tab === 'today') renderToday();
    }, 60000);

    document.documentElement.setAttribute('data-ready', '1');
  }

  // 기본 데이터(data/schedule.json)와 관리자 데이터(/api/schedule)를 함께 불러옵니다.
  // /api/schedule 이 404·오류·미연결이어도 기본 데이터만으로 화면이 그대로 동작합니다.
  var basePromise = fetch('data/schedule.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  var apiPromise = fetchJson('/api/schedule', 4000).catch(function () { return null; });

  Promise.all([basePromise, apiPromise])
    .then(function (res) { init(res[0], res[1]); })
    .catch(function () {
      $('statusBadge').textContent = '불러오기 실패';
      $('statusHeadline').textContent = '운영 정보를 불러오지 못했어요';
      $('statusHours').textContent = '잠시 후 다시 열어 주세요';
      $('statusSub').textContent = '인터넷 연결을 확인해 주세요';
      $('statusCard').classList.add('is-closed');
    });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline 캐시 없이도 동작 */ });
    });
  }
})();
