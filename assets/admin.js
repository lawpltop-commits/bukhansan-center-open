/* 북한산 아이파크 스포츠센터 「오늘 열까?」 관리자 페이지
 * 로그인(PIN) · 보수·청소·휴관 일정 · 공지사항 관리 (Cloudflare Pages Functions + D1) */
(function () {
  'use strict';

  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var KST_MS = 9 * 60 * 60 * 1000;

  var KIND_NAME = { maintenance: '보수', cleaning: '청소', closed: '임시휴관', hours: '시간변경', notice: '안내' };
  var KIND_LABEL = { maintenance: '보수', cleaning: '청소', closed: '휴관', hours: '단축', notice: '안내' };
  var KIND_CLASS = { maintenance: 'kind-maintenance', cleaning: 'kind-cleaning', closed: 'kind-closed', hours: 'kind-hours', notice: 'kind-notice' };
  var BADGE_CLASS = { '안내': 'kind-notice', '휴관': 'kind-closed', '보수': 'kind-maintenance', '청소': 'kind-cleaning', '예약': 'kind-reserve' };

  var state = {
    me: null,
    events: [],
    notices: [],
    noticesReady: false,
    eventKind: 'maintenance',
    noticeBadge: '안내',
    editingEventDate: null,
    editingNoticeId: null
  };

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function parseDate(s) { var p = String(s).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function toDateStr(d) { return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function kstToday() { return toDateStr(new Date(Date.now() + KST_MS)); }
  function dateLong(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return String(s);
    var d = parseDate(s);
    return s + ' (' + DOW[d.getUTCDay()] + ')';
  }

  /* ── API ── */
  function api(method, url, body) {
    var opts = { method: method, cache: 'no-store', credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) {
          var err = new Error((j && j.message) || ('요청을 처리하지 못했습니다. (HTTP ' + r.status + ')'));
          err.status = r.status;
          err.code = j && j.error;
          throw err;
        }
        return j || {};
      });
    }, function () {
      var ne = new Error('네트워크에 연결되지 않았습니다. 잠시 후 다시 시도해 주세요.');
      ne.status = 0;
      throw ne;
    });
  }

  /* ── 메시지 · 토스트 ── */
  var toastTimer = null;
  function toast(text, isError) {
    var el = $('toast');
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }
  function showMsg(id, text, isOk) {
    var el = $(id);
    el.textContent = text;
    el.classList.toggle('is-error', !isOk);
    el.classList.toggle('is-ok', !!isOk);
    el.hidden = false;
  }
  function hideMsg(id) { var el = $(id); el.hidden = true; el.textContent = ''; }

  /* ── 화면 전환 ── */
  function showLogin(message) {
    $('appView').hidden = true;
    $('logoutBtn').hidden = true;
    $('loginView').hidden = false;
    if (message) showMsg('loginMsg', message); else hideMsg('loginMsg');
    $('pinInput').focus();
  }

  function updateDbBanner() {
    var ok = !!(state.me && state.me.dbReady);
    var el = $('dbBanner');
    if (ok) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<b>Cloudflare D1 DB 연결이 필요합니다.</b><br>' +
      '지금은 입주민 화면에 <b>data/schedule.json</b> 기본 정보만 표시됩니다. README 의 「Cloudflare D1 연결 3단계」를 따라 ' +
      'D1 데이터베이스를 연결하고 <b>migrations/0001_init.sql</b> 을 실행한 뒤 다시 배포해 주세요.';
  }

  function enterApp() {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('logoutBtn').hidden = false;
    updateDbBanner();
    if (!$('evDate').value) $('evDate').value = kstToday();
    if (state.me && state.me.dbReady) loadAll();
  }

  function refreshMe() {
    return api('GET', '/api/admin/me').then(function (me) {
      state.me = me;
      return me;
    });
  }

  function loadAll() {
    return Promise.all([
      api('GET', '/api/admin/events'),
      api('GET', '/api/admin/notices')
    ]).then(function (res) {
      state.events = res[0].events || [];
      state.notices = res[1].notices || [];
      state.noticesReady = !!res[1].noticesReady;
      renderEvents();
      renderNotices();
    }).catch(function (err) {
      if (err.status === 401) { showLogin('다시 로그인해 주세요.'); return; }
      if (state.me) state.me.dbReady = false;
      updateDbBanner();
      toast(err.message || '데이터를 불러오지 못했습니다.', true);
    });
  }

  function loadEvents() {
    return api('GET', '/api/admin/events').then(function (res) {
      state.events = res.events || [];
      renderEvents();
    });
  }

  function loadNotices() {
    return api('GET', '/api/admin/notices').then(function (res) {
      state.notices = res.notices || [];
      state.noticesReady = !!res.noticesReady;
      renderNotices();
    });
  }

  function failHandler(msgId) {
    return function (err) {
      if (err.status === 401) { showLogin('다시 로그인해 주세요.'); return; }
      showMsg(msgId, err.message || '요청을 처리하지 못했습니다.');
    };
  }

  /* ══════════════ 탭 ══════════════ */
  function switchPanel(panel) {
    var tabs = document.querySelectorAll('.admin-tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-panel') === panel;
      tabs[i].classList.toggle('is-active', on);
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    $('panelEvents').hidden = (panel !== 'events');
    $('panelNotices').hidden = (panel !== 'notices');
  }

  /* ══════════════ 보수·청소·휴관 일정 ══════════════ */
  function findEvent(date) {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].date === date) return state.events[i];
    return null;
  }

  function setEventKind(kind, keepLabel) {
    var prevDefault = KIND_LABEL[state.eventKind];
    state.eventKind = kind;
    var chips = document.querySelectorAll('#evKindRow .chip');
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('is-active', chips[i].getAttribute('data-kind') === kind);
    }
    $('evTimeRow').hidden = (kind !== 'hours');
    $('evLabel').placeholder = KIND_LABEL[kind] || '안내';
    if (!keepLabel) {
      var cur = $('evLabel').value.trim();
      if (!cur || cur === prevDefault) $('evLabel').value = KIND_LABEL[kind] || '안내';
    }
  }

  function resetEventForm(keepDate) {
    state.editingEventDate = null;
    $('eventFormTitle').textContent = '일정 등록';
    $('evSaveBtn').textContent = '저장하기';
    $('evCancelBtn').hidden = true;
    if (!keepDate) $('evDate').value = kstToday();
    $('evTitle').value = '';
    $('evMessage').value = '';
    $('evLabel').value = '';
    $('evOpen').value = '';
    $('evClose').value = '';
    hideMsg('evMsg');
    state.eventKind = 'maintenance';
    setEventKind('maintenance');
  }

  function fillEventForm(ev) {
    state.editingEventDate = ev.date;
    $('evDate').value = ev.date;
    state.eventKind = ev.kind;
    setEventKind(ev.kind, true);
    $('evLabel').value = ev.label || KIND_LABEL[ev.kind] || '';
    $('evTitle').value = ev.title || '';
    $('evMessage').value = ev.message || '';
    $('evOpen').value = ev.openTime || '';
    $('evClose').value = ev.closeTime || '';
    $('eventFormTitle').textContent = '일정 수정 · ' + dateLong(ev.date);
    $('evSaveBtn').textContent = '수정 저장';
    $('evCancelBtn').hidden = false;
    hideMsg('evMsg');
  }

  function renderEvents() {
    var evs = state.events.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    $('evCount').textContent = String(evs.length);
    $('evEmpty').hidden = evs.length > 0;
    $('evList').innerHTML = evs.map(function (ev) {
      var label = ev.label || KIND_LABEL[ev.kind] || '안내';
      var times = '';
      if (ev.openTime && ev.closeTime) {
        times = '<p class="item-times">⏰ ' + esc(ev.openTime) + ' ~ ' + esc(ev.closeTime) +
          (ev.kind === 'hours' ? ' 로 운영시간 변경' : '') + '</p>';
      }
      return '<li class="item" data-date="' + esc(ev.date) + '">' +
        '<div class="item-top">' +
          '<span class="kind-badge ' + (KIND_CLASS[ev.kind] || 'kind-notice') + '">' + esc(KIND_NAME[ev.kind] || ev.kind) + '</span>' +
          '<span class="item-date">' + esc(dateLong(ev.date)) + '</span>' +
          '<span class="item-label">달력 표시: ' + esc(label) + '</span>' +
        '</div>' +
        '<p class="item-title">' + esc(ev.title) + '</p>' +
        (ev.message ? '<p class="item-msg">' + esc(ev.message) + '</p>' : '') +
        times +
        '<div class="item-actions">' +
          '<button type="button" class="mini-btn" data-act="edit">수정</button>' +
          '<button type="button" class="mini-btn is-danger" data-act="del">삭제</button>' +
        '</div>' +
      '</li>';
    }).join('');
  }

  /* 두 번 눌러 삭제 확인: 처음 누르면 '삭제 확인' 으로 바뀌고, 3초 안에 한 번 더 누르면 실행 */
  function armed(btn) {
    if (btn.getAttribute('data-armed') === '1') return true;
    btn.setAttribute('data-armed', '1');
    btn.classList.add('is-armed');
    btn.textContent = '삭제 확인';
    setTimeout(function () {
      if (!btn.isConnected) return;
      btn.removeAttribute('data-armed');
      btn.classList.remove('is-armed');
      btn.textContent = '삭제';
    }, 3000);
    return false;
  }

  /* ══════════════ 공지사항 ══════════════ */
  function findNotice(id) {
    for (var i = 0; i < state.notices.length; i++) if (state.notices[i].id === id) return state.notices[i];
    return null;
  }

  function setNoticeBadge(badge) {
    state.noticeBadge = badge;
    var chips = document.querySelectorAll('#ntBadgeRow .chip');
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('is-active', chips[i].getAttribute('data-badge') === badge);
    }
  }

  function resetNoticeForm() {
    state.editingNoticeId = null;
    $('noticeFormTitle').textContent = '공지 등록';
    $('ntSaveBtn').textContent = '공지 등록';
    $('ntCancelBtn').hidden = true;
    $('ntTitle').value = '';
    $('ntBody').value = '';
    $('ntPinned').checked = false;
    hideMsg('ntMsg');
    setNoticeBadge('안내');
  }

  function fillNoticeForm(n) {
    state.editingNoticeId = n.id;
    setNoticeBadge(n.badge || '안내');
    $('ntTitle').value = n.title || '';
    $('ntBody').value = n.body || '';
    $('ntPinned').checked = !!n.pinned;
    $('noticeFormTitle').textContent = '공지 수정 #' + n.id;
    $('ntSaveBtn').textContent = '수정 저장';
    $('ntCancelBtn').hidden = false;
    hideMsg('ntMsg');
  }

  function renderNotices() {
    $('ntCount').textContent = String(state.notices.length);
    $('ntEmpty').hidden = state.notices.length > 0;
    $('seedCard').hidden = !(state.notices.length === 0 && !state.noticesReady && state.me && state.me.dbReady);
    $('ntList').innerHTML = state.notices.map(function (n) {
      return '<li class="item" data-id="' + esc(n.id) + '">' +
        '<div class="item-top">' +
          '<span class="kind-badge ' + (BADGE_CLASS[n.badge] || 'kind-notice') + '">' + esc(n.badge || '안내') + '</span>' +
          (n.pinned ? '<span class="item-pin">📌 상단 고정</span>' : '') +
        '</div>' +
        '<p class="item-title">' + esc(n.title) + '</p>' +
        '<p class="item-msg">' + esc(n.body) + '</p>' +
        '<div class="item-actions">' +
          '<button type="button" class="mini-btn" data-act="edit">수정</button>' +
          '<button type="button" class="mini-btn is-danger" data-act="del">삭제</button>' +
        '</div>' +
      '</li>';
    }).join('');
  }

  /* ══════════════ 시작 ══════════════ */
  function init() {
    // 로그인
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      hideMsg('loginMsg');
      var pin = $('pinInput').value.trim();
      if (!pin) { showMsg('loginMsg', '관리자 비밀번호를 입력해 주세요.'); return; }
      $('loginBtn').disabled = true;
      api('POST', '/api/admin/login', { pin: pin }).then(function () {
        $('pinInput').value = '';
        return refreshMe();
      }).then(function () {
        if (state.me && state.me.authenticated) enterApp(); else { refreshMe().then(function () { showLogin(); }); }
      }).catch(function (err) {
        showMsg('loginMsg', err.message || '로그인에 실패했습니다.');
      }).then(function () { $('loginBtn').disabled = false; });
    });

    $('logoutBtn').addEventListener('click', function () {
      api('POST', '/api/admin/logout').then(function () {
        state.me = null;
        state.events = [];
        state.notices = [];
        state.noticesReady = false;
        $('evList').innerHTML = '';
        $('ntList').innerHTML = '';
        resetEventForm(false);
        resetNoticeForm();
        showLogin();
      }).catch(function (err) {
        toast(err.message || '로그아웃하지 못했습니다.', true);
      });
    });

    // 탭
    document.querySelectorAll('.admin-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { switchPanel(this.getAttribute('data-panel')); });
    });

    // 일정 — 구분 칩
    document.querySelectorAll('#evKindRow .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        setEventKind(this.getAttribute('data-kind'));
        hideMsg('evMsg');
      });
    });

    // 일정 — 날짜를 바꾸면 그 날짜에 등록된 일정을 불러와 수정 모드로 전환
    // (새로 입력 중이고 그 날짜에 일정이 없으면 지금 입력 중인 구분·제목을 그대로 둡니다)
    $('evDate').addEventListener('change', function () {
      if (!this.value) return;
      var ev = findEvent(this.value);
      if (ev) { fillEventForm(ev); return; }
      if (state.editingEventDate) resetEventForm(true);
    });

    $('evCancelBtn').addEventListener('click', function () { resetEventForm(true); });

    $('eventForm').addEventListener('submit', function (e) {
      e.preventDefault();
      hideMsg('evMsg');
      var date = $('evDate').value;
      if (!date) { showMsg('evMsg', '날짜를 선택해 주세요.'); return; }
      var kind = state.eventKind;
      var payload = {
        kind: kind,
        label: $('evLabel').value.trim(),
        title: $('evTitle').value.trim(),
        message: $('evMessage').value.trim()
      };
      if (kind === 'hours') {
        payload.openTime = $('evOpen').value;
        payload.closeTime = $('evClose').value;
        if (!payload.openTime || !payload.closeTime) {
          showMsg('evMsg', '여는 시간과 닫는 시간을 모두 입력해 주세요.');
          return;
        }
      }
      if (!payload.title) { showMsg('evMsg', '제목을 입력해 주세요.'); return; }

      var wasEdit = !!state.editingEventDate;
      $('evSaveBtn').disabled = true;
      api('PUT', '/api/admin/events/' + encodeURIComponent(date), payload).then(function () {
        return loadEvents();
      }).then(function () {
        toast(wasEdit ? '일정을 수정했습니다.' : '일정을 저장했습니다.');
        resetEventForm(true);
      }).catch(failHandler('evMsg')).then(function () { $('evSaveBtn').disabled = false; });
    });

    $('evList').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn) return;
      var li = btn.closest('.item');
      var date = li ? li.getAttribute('data-date') : '';
      var act = btn.getAttribute('data-act');
      if (act === 'edit') {
        var ev = findEvent(date);
        if (!ev) return;
        fillEventForm(ev);
        $('eventForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (act === 'del') {
        if (!armed(btn)) return;
        api('DELETE', '/api/admin/events/' + encodeURIComponent(date)).then(function () {
          toast('일정을 삭제했습니다.');
          if (state.editingEventDate === date) resetEventForm(true);
          return loadEvents();
        }).catch(function (err) {
          if (err.status === 401) { showLogin('다시 로그인해 주세요.'); return; }
          toast(err.message || '삭제하지 못했습니다.', true);
        });
      }
    });

    // 공지 — 배지 칩
    document.querySelectorAll('#ntBadgeRow .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        setNoticeBadge(this.getAttribute('data-badge'));
        hideMsg('ntMsg');
      });
    });

    $('ntCancelBtn').addEventListener('click', function () { resetNoticeForm(); });

    $('noticeForm').addEventListener('submit', function (e) {
      e.preventDefault();
      hideMsg('ntMsg');
      var title = $('ntTitle').value.trim();
      var body = $('ntBody').value.trim();
      if (!title) { showMsg('ntMsg', '공지 제목을 입력해 주세요.'); return; }
      if (!body) { showMsg('ntMsg', '공지 내용을 입력해 주세요.'); return; }
      var editing = state.editingNoticeId;
      var existing = editing ? findNotice(editing) : null;
      var payload = {
        badge: state.noticeBadge,
        title: title,
        body: body,
        pinned: $('ntPinned').checked,
        sortOrder: existing ? existing.sortOrder : 0
      };
      $('ntSaveBtn').disabled = true;
      var req = editing
        ? api('PUT', '/api/admin/notices/' + editing, payload)
        : api('POST', '/api/admin/notices', payload);
      req.then(function () {
        return loadNotices();
      }).then(function () {
        toast(editing ? '공지를 수정했습니다.' : '공지를 등록했습니다.');
        resetNoticeForm();
      }).catch(failHandler('ntMsg')).then(function () { $('ntSaveBtn').disabled = false; });
    });

    $('ntList').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn) return;
      var li = btn.closest('.item');
      var id = li ? Number(li.getAttribute('data-id')) : 0;
      var act = btn.getAttribute('data-act');
      if (act === 'edit') {
        var n = findNotice(id);
        if (!n) return;
        fillNoticeForm(n);
        $('noticeForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (act === 'del') {
        if (!armed(btn)) return;
        api('DELETE', '/api/admin/notices/' + id).then(function () {
          toast('공지를 삭제했습니다.');
          if (state.editingNoticeId === id) resetNoticeForm();
          return loadNotices();
        }).catch(function (err) {
          if (err.status === 401) { showLogin('다시 로그인해 주세요.'); return; }
          toast(err.message || '삭제하지 못했습니다.', true);
        });
      }
    });

    $('seedBtn').addEventListener('click', function () {
      $('seedBtn').disabled = true;
      api('POST', '/api/admin/seed', {}).then(function (res) {
        toast('기본 공지 ' + (res.imported || 0) + '건을 불러왔습니다.');
        return loadNotices();
      }).catch(function (err) {
        if (err.status === 401) { showLogin('다시 로그인해 주세요.'); return; }
        toast(err.message || '기본 공지를 불러오지 못했습니다.', true);
      }).then(function () { $('seedBtn').disabled = false; });
    });

    // 공지 데이터가 바뀌면 seedCard 표시도 갱신
    resetEventForm(false);
    resetNoticeForm();

    // 처음 진입: 설정 상태·로그인 상태 확인
    refreshMe().then(function (me) {
      if (!me.pinConfigured) {
        $('loginView').hidden = false;
        $('pinSetupNote').hidden = false;
        $('pinSetupNote').textContent = '아직 관리자 비밀번호(ADMIN_PIN)가 설정되지 않았습니다. ' +
          'Cloudflare Pages 프로젝트 → Settings → Variables and Secrets 에서 ADMIN_PIN 을 추가(Secret)한 뒤 다시 배포해 주세요.';
        $('pinInput').disabled = true;
        $('loginBtn').disabled = true;
        return;
      }
      if (me.authenticated) enterApp(); else showLogin();
    }).catch(function () {
      showLogin();
      showMsg('loginMsg', '관리자 기능을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
