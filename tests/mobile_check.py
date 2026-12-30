#!/usr/bin/env python3
"""390px 모바일 검수: 가로 넘침 0 · 콘솔 에러 0 · 2027년 1·2월 공식 일정표 대조 · 스크린샷 저장."""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tests", "screenshots")
PORT = 8765

# 공식 2027년 1·2월 운영일정표(IMG_9518 / IMG_9519)를 그대로 옮긴 기대값
CLOSED_JAN = {"2027-01-01": "신정", "2027-01-10": "매월 2·4주", "2027-01-24": "매월 2·4주"}
CLOSED_FEB = {
    "2027-02-06": "설날", "2027-02-07": "설날", "2027-02-08": "설날",
    "2027-02-14": "매월 2·4주", "2027-02-28": "매월 2·4주",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = functools.partial(Handler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd


def month_expected(year, month, closed_map, holidays=None):
    import calendar, datetime
    holidays = holidays or {}
    n = calendar.monthrange(year, month)[1]
    out = {}
    for d in range(1, n + 1):
        ds = f"{year:04d}-{month:02d}-{d:02d}"
        wd = datetime.date(year, month, d).weekday()  # 0=Mon..6=Sun
        if ds in closed_map:
            out[ds] = ("closed", closed_map[ds])
        elif ds in holidays:
            out[ds] = ("open", holidays[ds])
        elif wd == 6:
            out[ds] = ("open", "10:00~18:00")
        elif wd == 5:
            out[ds] = ("open", "05:30~21:00")
        else:
            out[ds] = ("open", "05:30~23:00")
    return out


def main():
    httpd = serve()
    os.makedirs(OUT, exist_ok=True)
    errors = []
    failed = []
    ok_all = True
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  locale="ko-KR", timezone_id="Asia/Seoul")
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("PAGEERROR: " + str(e)))
        page.on("requestfailed", lambda r: failed.append(r.url + " :: " + str(r.failure)))

        page.goto(f"http://127.0.0.1:{PORT}/", wait_until="domcontentloaded")
        page.wait_for_selector("html[data-ready='1']", timeout=10000)
        # 날씨/미세먼지 실시간 조회 대기 (최대 12초)
        wx_ok = False
        try:
            page.wait_for_function(
                "() => !document.getElementById('weatherMain').textContent.includes('불러오는 중') && "
                "!document.getElementById('airMain').textContent.includes('불러오는 중')", timeout=12000)
            wx_ok = True
        except Exception:
            pass
        wx_text = page.evaluate("() => ({weather: document.getElementById('weatherMain').textContent, "
                                "wsub: document.getElementById('weatherSub').textContent, "
                                "wline: document.getElementById('weatherLine').textContent, "
                                "air: document.getElementById('airMain').textContent, "
                                "asub: document.getElementById('airSub').textContent, "
                                "aline: document.getElementById('airLine').textContent})")
        print("WEATHER:", json.dumps(wx_text, ensure_ascii=False))

        def overflow(tag):
            sw = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
            print(f"scrollWidth[{tag}] = {sw} (viewport 390)")
            return sw

        def tab_single_line():
            return page.evaluate("""() => {
                const ts = [...document.querySelectorAll('.tab')];
                const tops = ts.map(t => Math.round(t.getBoundingClientRect().top));
                const widths = ts.map(t => Math.round(t.getBoundingClientRect().width));
                const over = ts.filter(t => t.scrollWidth > t.clientWidth + 1).map(t => t.textContent);
                return {tops, widths, over};
            }""")

        print("TABS:", json.dumps(tab_single_line(), ensure_ascii=False))
        print("STATUS:", page.evaluate("() => [document.getElementById('statusBadge').textContent, document.getElementById('statusHeadline').textContent, document.getElementById('statusHours').textContent, document.getElementById('statusSub').textContent, document.getElementById('statusNext').textContent]"))
        sw = overflow("today"); ok_all &= sw <= 390
        page.screenshot(path=os.path.join(OUT, "01_today_390.png"))
        page.screenshot(path=os.path.join(OUT, "01_today_full_390.png"), full_page=True)

        # ── 운영달력: 2027년 1월 ──
        page.click("#tab-calendar")
        page.click("#calNext")
        page.wait_for_function("() => document.getElementById('calMonthLabel').textContent === '2027년 1월'")
        page.click(".cal-cell[data-date='2027-01-01']")
        page.wait_for_timeout(150)
        cal_texts = page.evaluate("""() => [...document.querySelectorAll('.cal-cell[data-date]')].map(c => [c.dataset.date, c.getAttribute('aria-label'), c.className])""")
        exp_jan = month_expected(2027, 1, CLOSED_JAN)
        mism = []
        for ds, label, cls in cal_texts:
            kind, val = exp_jan[ds]
            if kind == "closed":
                if "is-closed" not in cls or "휴관" not in label:
                    mism.append((ds, "expected closed", label, cls))
            else:
                if "is-closed" in cls or val not in label.replace(" ", ""):
                    mism.append((ds, "expected open " + val, label, cls))
        print("JAN2027 cells:", len(cal_texts), "mismatch:", mism)
        ok_all &= (len(cal_texts) == 31 and not mism)
        sw = overflow("calendar_jan"); ok_all &= sw <= 390
        page.screenshot(path=os.path.join(OUT, "02_calendar_2027-01_0101_390.png"))
        page.screenshot(path=os.path.join(OUT, "02_calendar_2027-01_0101_full_390.png"), full_page=True)

        # ── 2027년 2월 ──
        page.click("#calNext")
        page.wait_for_function("() => document.getElementById('calMonthLabel').textContent === '2027년 2월'")
        page.click(".cal-cell[data-date='2027-02-09']")
        page.wait_for_timeout(150)
        cal_feb = page.evaluate("""() => [...document.querySelectorAll('.cal-cell[data-date]')].map(c => [c.dataset.date, c.getAttribute('aria-label'), c.className])""")
        # 공식 표: 2/9(화) 대체공휴일(설날)은 휴관이 아니라 10:00~18:00 정상 영업
        exp_feb = month_expected(2027, 2, CLOSED_FEB, {"2027-02-09": "10:00~18:00"})
        mism_feb = []
        for ds, label, cls in cal_feb:
            kind, val = exp_feb[ds]
            if kind == "closed":
                if "is-closed" not in cls or "휴관" not in label:
                    mism_feb.append((ds, "expected closed", label))
            else:
                if "is-closed" in cls or val not in label.replace(" ", ""):
                    mism_feb.append((ds, "expected open " + val, label))
        print("FEB2027 cells:", len(cal_feb), "mismatch:", mism_feb)
        ok_all &= (len(cal_feb) == 28 and not mism_feb)
        print("FEB 2/9 detail:", page.evaluate("() => document.getElementById('calDetail').innerText.replace(/\\n/g,' | ')"))
        page.screenshot(path=os.path.join(OUT, "03_calendar_2027-02_0209_390.png"))
        page.screenshot(path=os.path.join(OUT, "03_calendar_2027-02_0209_full_390.png"), full_page=True)

        # ── 가격안내 ──
        page.click("#tab-price")
        page.wait_for_timeout(150)
        sw = overflow("price"); ok_all &= sw <= 390
        price_txt = page.inner_text("#priceContent")
        required = ["32,000", "29,000", "91,000", "82,000", "175,000", "157,000", "341,000", "312,000",
                    "35,000", "32,000", "100,000", "91,000", "195,000", "177,000", "381,000", "352,000",
                    "47,000", "44,000", "135,000", "122,000", "262,000", "237,000", "510,000", "462,000",
                    "50,000", "44,000", "141,000", "125,000", "273,000", "244,000", "530,000", "477,000",
                    "62,000", "55,000", "182,000", "162,000", "353,000", "314,000", "688,000", "613,000",
                    "65,000", "58,000", "185,000", "166,000", "360,000", "322,000", "701,000", "630,000",
                    "720,000", "644,000", "2,000", "3,000", "5,000", "10,000", "보증금 5,000원",
                    "200,000", "300,000", "8,000", "10,000", "카드만 가능", "1,800"]
        # "1,800" 없음 확인용이 아니라 오타 방지: 필수 문자열만 검사
        required = [r for r in required if r != "1,800"]
        missing = [r for r in required if r not in price_txt]
        print("PRICE missing strings:", missing)
        ok_all &= not missing
        page.screenshot(path=os.path.join(OUT, "04_price_full_390.png"), full_page=True)
        page.screenshot(path=os.path.join(OUT, "04_price_top_390.png"))

        # ── GX·안내 ──
        page.click("#tab-guide")
        page.wait_for_timeout(150)
        sw = overflow("guide"); ok_all &= sw <= 390
        gx_txt = page.inner_text("#guideContent")
        gx_req = ["토탈핏댄스", "파워댄스(1부)", "줌바(주3회)", "라인댄스", "다이어트 댄스", "요가(저녁)",
                  "파워댄스(주2회)", "줌바(주2회)", "오늘 진행", "60,000", "52,000", "45,000", "40,000",
                  "35,000", "32,000", "매월 26일", "매월 1일 개강", "10:05~10:55"]
        print("GX missing:", [r for r in gx_req if r not in gx_txt])
        ok_all &= not [r for r in gx_req if r not in gx_txt]
        page.screenshot(path=os.path.join(OUT, "05_gx_guide_full_390.png"), full_page=True)
        page.screenshot(path=os.path.join(OUT, "05_gx_guide_top_390.png"))

        # ── 큰글씨 모드 ──
        page.click("#tab-today")
        page.click("#bigToggle")
        page.wait_for_timeout(200)
        sw = overflow("today_big"); ok_all &= sw <= 390
        page.screenshot(path=os.path.join(OUT, "06_today_bigtext_390.png"))
        page.click("#bigToggle")

        # 탭 바 한 줄 확인
        tabs = tab_single_line()
        print("TABS(after):", json.dumps(tabs, ensure_ascii=False))
        single = len(set(tabs["tops"])) == 1 and not tabs["over"]
        ok_all &= single

        # SW/manifest 응답 확인
        for path in ["manifest.webmanifest", "sw.js", "data/schedule.json", "icons/icon-192.png"]:
            r = page.request.get(f"http://127.0.0.1:{PORT}/{path}")
            print("GET", path, r.status)
            ok_all &= r.status == 200

        browser.close()
    httpd.shutdown()
    print("CONSOLE ERRORS:", errors)
    print("FAILED REQUESTS:", failed)
    print("WEATHER_OK:", wx_ok)
    print("RESULT:", "PASS" if (ok_all and not errors) else "CHECK")
    return 0 if (ok_all and not errors) else 1


if __name__ == "__main__":
    sys.exit(main())
