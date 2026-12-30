#!/usr/bin/env python3
"""설정 전 상태 검수 (Playwright) — D1 미연결 · ADMIN_PIN 미설정.

서버 두 개를 먼저 띄워 둡니다:
    node tests/dev-server.mjs --port 8771 --no-db --db /workspace/tmp/center_open_nodb.sqlite
    node tests/dev-server.mjs --port 8772 --no-pin --db /workspace/tmp/center_open_nopin.sqlite
"""
import os
import sys

from playwright.sync_api import sync_playwright

BASE_NODB = os.environ.get("E2E_NODB", "http://127.0.0.1:8771")
BASE_NOPIN = os.environ.get("E2E_NOPIN", "http://127.0.0.1:8772")
PIN = "246810"
OUT = os.environ.get("SHOT_DIR", "/workspace/browser")

results = []
errors = []


def wire(page, base):
    def on_console(m):
        if m.type != "error":
            return
        loc = (m.location or {}).get("url", "")
        if loc and not loc.startswith(base):
            return
        if loc.endswith("/api/admin/login") and "401" in m.text:
            return
        errors.append(f"{loc} :: {m.text}")

    page.on("console", on_console)
    page.on("pageerror", lambda e: errors.append("PAGEERROR: " + str(e)))
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())


def check(cond, name, detail=""):
    results.append(bool(cond))
    print(("  PASS " if cond else "  FAIL ") + name + ((" " + str(detail)) if (detail and not cond) else ""))


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ── 1) D1 미연결 상태 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
        page = ctx.new_page()
        wire(page, BASE_NODB)

        page.goto(BASE_NODB + "/", wait_until="domcontentloaded")
        page.wait_for_selector("html[data-ready='1']", timeout=10000)
        page.wait_for_timeout(300)
        notices = page.locator("#noticeList .notice").count()
        check(notices == 4, "D1 없음: 입주민 화면 기본 공지 4건 표시", notices)
        check("05:30" in page.inner_text("#statusHours") or "OPEN" in page.inner_text("#statusBadge"), "D1 없음: 입주민 오늘 카드 정상", page.inner_text("#statusBadge"))
        api = page.evaluate("() => fetch('/api/schedule').then(r => r.json())")
        check(api.get("dbConfigured") is False and api.get("notices") == [], "D1 없음: /api/schedule dbConfigured false", api)

        page.goto(BASE_NODB + "/admin/", wait_until="domcontentloaded")
        page.wait_for_selector("#loginView:not([hidden])", timeout=10000)
        page.fill("#pinInput", PIN)
        page.click("#loginBtn")
        page.wait_for_selector("#appView:not([hidden])", timeout=10000)
        check(page.is_visible("#dbBanner"), "D1 없음: 관리자 상단 D1 안내 배너")
        check("D1 DB 연결이 필요합니다" in page.inner_text("#dbBanner"), "D1 없음: 배너 문구")
        page.screenshot(path=os.path.join(OUT, "center-open-admin-nodb-banner_390.png"))
        ctx.close()

        # ── 2) ADMIN_PIN 미설정 상태 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
        page = ctx.new_page()
        wire(page, BASE_NOPIN)
        page.goto(BASE_NOPIN + "/admin/", wait_until="domcontentloaded")
        page.wait_for_selector("#loginView:not([hidden])", timeout=10000)
        page.wait_for_selector("#pinSetupNote:not([hidden])", timeout=5000)
        check(page.is_disabled("#loginBtn"), "PIN 미설정: 로그인 버튼 비활성")
        check(page.is_disabled("#pinInput"), "PIN 미설정: 입력칸 비활성")
        check("ADMIN_PIN" in page.inner_text("#pinSetupNote"), "PIN 미설정: 안내 문구")
        page.screenshot(path=os.path.join(OUT, "center-open-admin-nopin_390.png"))

        # 입주민 화면은 여전히 정상
        page.goto(BASE_NOPIN + "/", wait_until="domcontentloaded")
        page.wait_for_selector("html[data-ready='1']", timeout=10000)
        check(page.locator("#noticeList .notice").count() == 4, "PIN 미설정: 입주민 화면 정상")
        ctx.close()
        browser.close()

    print("\nCONSOLE ERRORS:", errors)
    ok = all(results) and not errors
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
