#!/usr/bin/env python3
"""관리자 페이지 E2E 검수 (Playwright).

먼저 로컬 개발 서버를 띄워 둡니다:
    node tests/dev-server.mjs --port 8766 --db /workspace/tmp/center_open_e2e.sqlite
그 다음:
    python3 tests/e2e_admin.py
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "http://127.0.0.1:8766")
PIN = os.environ.get("E2E_PIN", "246810")
OUT = os.environ.get("SHOT_DIR", "/workspace/browser")

errors = []
failed_external = []


def wire(page):
    def on_console(m):
        if m.type != "error":
            return
        loc = (m.location or {}).get("url", "")
        if loc and not loc.startswith(BASE):
            return  # Open-Meteo 등 외부 API 실패는 이 검수 범위 밖
        if loc.endswith("/api/admin/login") and "401" in m.text:
            return  # 틀린 PIN 시도 테스트에서 의도적으로 나오는 401
        errors.append(f"{loc} :: {m.text}")

    page.on("console", on_console)
    page.on("pageerror", lambda e: errors.append("PAGEERROR: " + str(e)))

    def on_failed(r):
        if not r.url.startswith(BASE):
            failed_external.append(r.url)
    page.on("requestfailed", on_failed)
    # 외부 요청(날씨 등)은 차단해 네트워크와 무관하게 검수
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(BASE) else route.abort())


def overflow(page):
    return page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")


def check(cond, name, detail=""):
    if cond:
        print("  PASS", name)
        return True
    print("  FAIL", name, detail)
    return False


def admin_flow_desktop(p, results):
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    wire(page)

    page.goto(BASE + "/admin/", wait_until="domcontentloaded")
    page.wait_for_selector("#loginView:not([hidden])", timeout=10000)
    results.append(check(page.inner_text("h1").strip() == "관리자 페이지", "admin: 헤더 제목"))
    results.append(check("Created by JOON" in page.inner_text(".admin-header"), "admin: Created by JOON"))
    results.append(check(page.is_visible("a.head-link[href='/']"), "admin: 입주민 화면 보기 링크"))
    results.append(check(page.get_attribute("#pinInput", "type") == "password", "admin: PIN 마스킹"))
    results.append(check(page.get_attribute("#pinInput", "inputmode") == "numeric", "admin: 숫자 키패드"))
    results.append(check(overflow(page) <= 1280, "admin(1280) 로그인 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-login_1280.png"))

    # 틀린 PIN
    page.fill("#pinInput", "111111")
    page.click("#loginBtn")
    page.wait_for_selector("#loginMsg:not([hidden])", timeout=5000)
    results.append(check("맞지 않습니다" in page.inner_text("#loginMsg"), "admin: 틀린 PIN 오류 안내"))

    # 맞는 PIN
    page.fill("#pinInput", PIN)
    page.click("#loginBtn")
    page.wait_for_selector("#appView:not([hidden])", timeout=10000)
    results.append(check(page.is_visible("#logoutBtn"), "admin: 로그인 후 로그아웃 버튼 노출"))
    results.append(check(not page.is_visible("#dbBanner"), "admin: D1 연결 시 경고 배너 없음"))

    # ── 일정: 보수 2027-01-05 ──
    page.fill("#evDate", "2027-01-05")
    page.dispatch_event("#evDate", "change")
    results.append(check(page.inner_text("#evLabel").strip() == "보수" or page.input_value("#evLabel") == "보수", "admin: 보수 기본 라벨 자동 채움"))
    page.fill("#evTitle", "스쿼시장 천장 보수")
    page.fill("#evMessage", "영선 작업 · 시설은 정상 운영")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 1", timeout=8000)

    # ── 청소 2027-01-12 ──
    page.click("#evKindRow .chip[data-kind='cleaning']")
    page.fill("#evDate", "2027-01-12")
    page.dispatch_event("#evDate", "change")
    page.click("#evKindRow .chip[data-kind='cleaning']")
    results.append(check(page.input_value("#evLabel") == "청소", "admin: 청소 선택 시 라벨 '청소'"))
    page.fill("#evTitle", "샤워실 대청소")
    page.fill("#evMessage", "오전 9시~12시 샤워실 사용 불가")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 2", timeout=8000)

    # ── 임시휴관 2027-01-20 ──
    page.click("#evKindRow .chip[data-kind='closed']")
    page.fill("#evDate", "2027-01-20")
    page.dispatch_event("#evDate", "change")
    page.click("#evKindRow .chip[data-kind='closed']")
    results.append(check(page.input_value("#evLabel") == "휴관", "admin: 임시휴관 선택 시 라벨 '휴관'"))
    page.fill("#evTitle", "시설 점검 임시휴관")
    page.fill("#evMessage", "배관 점검으로 하루 쉽니다")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 3", timeout=8000)

    # ── 시간변경 2027-01-22 ──
    page.click("#evKindRow .chip[data-kind='hours']")
    page.fill("#evDate", "2027-01-22")
    page.dispatch_event("#evDate", "change")
    page.click("#evKindRow .chip[data-kind='hours']")
    results.append(check(page.is_visible("#evTimeRow"), "admin: 시간변경 선택 시 시간 입력칸 노출"))
    page.fill("#evTitle", "설비 점검 단축 운영")
    page.fill("#evOpen", "06:00")
    page.fill("#evClose", "20:00")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 4", timeout=8000)

    # ── 오늘(2026-12-30) 안내 일정 → 오늘 카드 확인용 ──
    page.click("#evKindRow .chip[data-kind='notice']")
    page.fill("#evDate", "2026-12-30")
    page.dispatch_event("#evDate", "change")
    page.fill("#evLabel", "안내")
    page.fill("#evTitle", "연말 운영 안내")
    page.fill("#evMessage", "오늘은 22시에 마감합니다")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 5", timeout=8000)

    # ── 삭제해 볼 임시 일정 2027-01-07 → 두 번 눌러 삭제 ──
    page.click("#evKindRow .chip[data-kind='notice']")
    page.fill("#evDate", "2027-01-07")
    page.dispatch_event("#evDate", "change")
    page.fill("#evLabel", "안내")
    page.fill("#evTitle", "지울 일정")
    page.click("#evSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 6", timeout=8000)
    del_btn = page.locator("#evList .item[data-date='2027-01-07'] button[data-act='del']")
    del_btn.click()
    results.append(check(del_btn.inner_text().strip() == "삭제 확인", "admin: 삭제 첫 클릭 → '삭제 확인'"))
    del_btn.click()
    page.wait_for_function("() => !document.querySelector(\"#evList .item[data-date='2027-01-07']\")", timeout=8000)
    results.append(check(page.locator("#evList .item").count() == 5, "admin: 두 번째 클릭으로 삭제 완료"))

    # ── 수정: 2027-01-12 제목 바꾸기 ──
    page.locator("#evList .item[data-date='2027-01-12'] button[data-act='edit']").click()
    results.append(check(page.inner_text("#evSaveBtn").strip() == "수정 저장", "admin: 수정 모드 버튼 텍스트"))
    page.fill("#evTitle", "샤워실 대청소 (오전)")
    page.click("#evSaveBtn")
    page.wait_for_function("() => (document.querySelector(\"#evList .item[data-date='2027-01-12'] .item-title\") || {}).textContent === '샤워실 대청소 (오전)'", timeout=8000)
    results.append(check(True, "admin: 일정 수정 반영"))

    results.append(check(overflow(page) <= 1280, "admin(1280) 일정 탭 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-events_1280.png"), full_page=True)

    # ── 공지 탭 ──
    page.click("#tabNotices")
    page.wait_for_selector("#panelNotices:not([hidden])")
    results.append(check(page.is_visible("#seedCard"), "admin: 공지 없을 때 기본 공지 불러오기 카드 노출"))
    page.click("#seedBtn")
    page.wait_for_function("() => document.querySelectorAll('#ntList .item').length === 4", timeout=8000)
    results.append(check(not page.is_visible("#seedCard"), "admin: seed 후 카드 숨김"))

    # 공지 추가 (휴관 · 상단 고정)
    page.click("#ntBadgeRow .chip[data-badge='휴관']")
    page.fill("#ntTitle", "1월 20일(수) 임시휴관")
    page.fill("#ntBody", "배관 점검으로 하루 쉽니다. 1월 21일(목) 정상 오픈")
    page.check("#ntPinned")
    page.click("#ntSaveBtn")
    page.wait_for_function("() => document.querySelectorAll('#ntList .item').length === 5", timeout=8000)
    first_title = page.inner_text("#ntList .item:first-child .item-title").strip()
    results.append(check(first_title == "1월 20일(수) 임시휴관", "admin: 고정 공지가 맨 위에"))
    results.append(check("상단 고정" in page.inner_text("#ntList .item:first-child"), "admin: 상단 고정 표시"))

    # 공지 수정
    page.locator("#ntList .item:first-child button[data-act='edit']").click()
    results.append(check(page.inner_text("#ntSaveBtn").strip() == "수정 저장", "admin: 공지 수정 모드"))
    page.fill("#ntTitle", "1월 20일(수) 임시휴관 안내")
    page.click("#ntSaveBtn")
    page.wait_for_function("() => (document.querySelector('#ntList .item:first-child .item-title') || {}).textContent === '1월 20일(수) 임시휴관 안내'", timeout=8000)
    results.append(check(True, "admin: 공지 수정 반영"))

    # 공지 삭제 (기본 공지 중 하나 — 마지막 항목)
    last_before = page.locator("#ntList .item").count()
    del_n = page.locator("#ntList .item:last-child button[data-act='del']")
    del_n.click()
    del_n.click()
    page.wait_for_function("() => document.querySelectorAll('#ntList .item').length === %d" % (last_before - 1), timeout=8000)
    results.append(check(True, "admin: 공지 삭제 완료"))

    results.append(check(overflow(page) <= 1280, "admin(1280) 공지 탭 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-notices_1280.png"), full_page=True)

    # 로그아웃 → 다시 로그인 → 데이터 유지 확인
    page.click("#logoutBtn")
    page.wait_for_selector("#loginView:not([hidden])", timeout=8000)
    results.append(check(True, "admin: 로그아웃 → 로그인 화면"))
    page.fill("#pinInput", PIN)
    page.click("#loginBtn")
    page.wait_for_selector("#appView:not([hidden])", timeout=10000)
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length === 5", timeout=8000)
    results.append(check(True, "admin: 재로그인 후 일정 유지"))

    # 로그인 상태에서 /admin/ 새로고침 시 바로 관리 화면
    page.reload(wait_until="domcontentloaded")
    page.wait_for_selector("#appView:not([hidden])", timeout=10000)
    results.append(check(True, "admin: 새로고침 후 로그인 유지(쿠키)"))

    ctx.close()
    browser.close()
    return results


def mobile_admin_flow(p, results):
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    wire(page)

    page.goto(BASE + "/admin/", wait_until="domcontentloaded")
    page.wait_for_selector("#loginView:not([hidden])", timeout=10000)
    results.append(check(overflow(page) <= 390, "admin(390) 로그인 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-login_390.png"))

    page.fill("#pinInput", PIN)
    page.click("#loginBtn")
    page.wait_for_selector("#appView:not([hidden])", timeout=10000)
    page.wait_for_function("() => document.querySelectorAll('#evList .item').length >= 5", timeout=8000)
    results.append(check(overflow(page) <= 390, "admin(390) 일정 탭 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-events_390.png"), full_page=True)

    page.click("#tabNotices")
    page.wait_for_selector("#panelNotices:not([hidden])")
    page.wait_for_function("() => document.querySelectorAll('#ntList .item').length >= 4", timeout=8000)
    results.append(check(overflow(page) <= 390, "admin(390) 공지 탭 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-admin-notices_390.png"), full_page=True)

    ctx.close()
    browser.close()
    return results


def resident_flow_mobile(p, results):
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    wire(page)

    page.goto(BASE + "/", wait_until="domcontentloaded")
    page.wait_for_selector("html[data-ready='1']", timeout=10000)
    page.wait_for_timeout(300)

    badge = page.inner_text("#statusBadge")
    hours = page.inner_text("#statusHours")
    nxt = page.inner_text("#statusNext")
    results.append(check("OPEN" in badge and hours.replace(" ", "") == "05:30~23:00", "입주민: 오늘(2026-12-30) 정상 영업 표시", badge + " / " + hours))
    results.append(check("연말 운영 안내" in nxt and "22시에 마감" in nxt, "입주민: 오늘 일정(안내)이 상태 카드에 반영", nxt))
    results.append(check(overflow(page) <= 390, "입주민(390) 오늘 탭 가로넘침 없음"))

    notices = page.evaluate("() => [...document.querySelectorAll('#noticeList .notice')].map(n => ({tag: (n.querySelector('.notice-tag')||{}).textContent, title: (n.querySelector('.notice-title')||{}).textContent, cls: (n.querySelector('.notice-tag')||{}).className}))")
    results.append(check(len(notices) == 4, "입주민: 공지 4건 표시", str(len(notices))))
    results.append(check(notices and notices[0]["title"] == "1월 20일(수) 임시휴관 안내", "입주민: 고정 공지가 맨 위", json.dumps(notices[:1], ensure_ascii=False)))
    results.append(check(notices and notices[0]["tag"] == "휴관" and "tag-red" in notices[0]["cls"], "입주민: 휴관 배지 빨간색"))
    results.append(check(not any(n["title"] == "2027년 1월 1일부터 입주민 전용 운영" for n in notices), "입주민: 삭제한 기본 공지 사라짐"))
    page.screenshot(path=os.path.join(OUT, "center-open-resident-today_390.png"), full_page=True)

    # 운영달력 2027년 1월
    page.click("#tab-calendar")
    page.click("#calNext")
    page.wait_for_function("() => document.getElementById('calMonthLabel').textContent === '2027년 1월'", timeout=5000)
    results.append(check(overflow(page) <= 390, "입주민(390) 달력 탭 가로넘침 없음"))

    def cell(ds):
        return page.evaluate("""(ds) => {
            const c = document.querySelector(".cal-cell[data-date='" + ds + "']");
            return c ? { cls: c.className, text: c.innerText.replace(/\\n/g, ' '), aria: c.getAttribute('aria-label') } : null;
        }""", ds)

    c = cell("2027-01-05")
    results.append(check("is-special" in c["cls"] and "보수" in c["text"], "달력: 1/5 보수 표시", json.dumps(c, ensure_ascii=False)))
    page.click(".cal-cell[data-date='2027-01-05']")
    page.wait_for_timeout(150)
    d = page.inner_text("#calDetail")
    results.append(check("스쿼시장 천장 보수" in d and "영선 작업" in d, "달력: 1/5 보수 상세 표시", d.replace("\n", " | ")))

    c = cell("2027-01-12")
    results.append(check("is-special" in c["cls"] and "청소" in c["text"], "달력: 1/12 청소 표시", json.dumps(c, ensure_ascii=False)))
    page.click(".cal-cell[data-date='2027-01-12']")
    page.wait_for_timeout(150)
    d = page.inner_text("#calDetail")
    results.append(check("샤워실 대청소 (오전)" in d, "달력: 1/12 수정된 제목 반영", d.replace("\n", " | ")))

    c = cell("2027-01-20")
    results.append(check("is-closed" in c["cls"] and "휴관" in c["text"], "달력: 1/20 임시휴관 주황골드 휴관", json.dumps(c, ensure_ascii=False)))
    page.click(".cal-cell[data-date='2027-01-20']")
    page.wait_for_timeout(150)
    d = page.inner_text("#calDetail")
    results.append(check("시설 점검 임시휴관" in d and "배관 점검" in d and "휴관" in d, "달력: 1/20 휴관 상세", d.replace("\n", " | ")))
    page.screenshot(path=os.path.join(OUT, "center-open-resident-calendar-2027-01_390.png"), full_page=True)

    c = cell("2027-01-22")
    results.append(check("is-special" in c["cls"] and "단축" in c["text"] and "06:00" in c["text"] and "20:00" in c["text"], "달력: 1/22 변경 시간(06:00~20:00) 표시", json.dumps(c, ensure_ascii=False)))
    page.click(".cal-cell[data-date='2027-01-22']")
    page.wait_for_timeout(150)
    d = page.inner_text("#calDetail")
    results.append(check("06:00 ~ 20:00" in d and "운영시간이 변경" in d, "달력: 1/22 시간변경 상세", d.replace("\n", " | ")))

    # 기존 정기휴관 그대로 유지
    for ds in ["2027-01-01", "2027-01-10", "2027-01-24"]:
        c = cell(ds)
        results.append(check("is-closed" in c["cls"] and "휴관" in c["text"], "달력: 기존 휴관 유지 " + ds, json.dumps(c, ensure_ascii=False)))
    # 삭제한 1/7 일정 없음
    c = cell("2027-01-07")
    results.append(check("is-special" not in c["cls"], "달력: 삭제한 1/7 일정 없음", json.dumps(c, ensure_ascii=False)))

    # 가격·GX 탭 깨짐 없음
    page.click("#tab-price"); page.wait_for_timeout(100)
    results.append(check(overflow(page) <= 390, "입주민(390) 가격안내 가로넘침 없음"))
    page.click("#tab-guide"); page.wait_for_timeout(100)
    results.append(check(overflow(page) <= 390, "입주민(390) GX·안내 가로넘침 없음"))
    results.append(check("토탈핏댄스" in page.inner_text("#guideContent"), "입주민: 토탈핏댄스 유지"))

    ctx.close()
    browser.close()
    return results


def resident_desktop_flow(p, results):
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    wire(page)
    page.goto(BASE + "/", wait_until="domcontentloaded")
    page.wait_for_selector("html[data-ready='1']", timeout=10000)
    page.wait_for_timeout(300)
    results.append(check("연말 운영 안내" in page.inner_text("#statusNext"), "입주민(1280): 오늘 일정 반영"))
    results.append(check(overflow(page) <= 1280, "입주민(1280) 가로넘침 없음"))
    page.screenshot(path=os.path.join(OUT, "center-open-resident-today_1280.png"), full_page=True)
    ctx.close()
    browser.close()
    return results


def main():
    os.makedirs(OUT, exist_ok=True)
    results = []
    with sync_playwright() as p:
        admin_flow_desktop(p, results)
        mobile_admin_flow(p, results)
        resident_flow_mobile(p, results)
        resident_desktop_flow(p, results)

    print("\nCONSOLE ERRORS:", errors)
    ok = all(results) and not errors
    print("TOTAL:", sum(1 for r in results if r), "PASS /", sum(1 for r in results if not r), "FAIL")
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
