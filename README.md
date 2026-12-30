# 🏢 스포츠센터 오늘 열까? (북한산 아이파크)

북한산 아이파크 입주민을 위한 가벼운 정적 웹앱입니다.
오늘 영업/휴관 여부와 운영시간, 날씨·미세먼지, 운영달력, 가격안내, GX 시간표를 한 화면에서 보여 줍니다.

- **라이브 주소**: `https://bukhansan-center-open.pages.dev` (Cloudflare Pages 연결 후)
- **저장소**: `lawpltop-commits/bukhansan-center-open` (비공개)
- **기술**: HTML/CSS/JS + `data/schedule.json` 1개 (백엔드·DB 없음)
- **날씨/미세먼지**: Open-Meteo 무료 공개 API (API 키 불필요, 브라우저에서 실시간 조회)
  - 도봉구 창동 좌표 `37.653, 127.047`

## 화면 (탭 4개)

| 탭 | 내용 |
|---|---|
| `오늘` | 초대형 영업/휴관 상태 카드 · 운영시간 · 마감까지 남은 시간 · 입장 마감(종료 30분 전) · 날씨/미세먼지 2칸 카드 · 공지사항 · 하단 버튼(스크린골프 예약 / 데스크 02-999-0055 / 운영달력 보기) |
| `운영달력` | 월 이동(‹ 이전달 · 다음달 ›) · 날짜별 영업/휴관 표시 · 날짜 클릭 상세 카드 · 이달 주요 일정 요약 |
| `가격안내` | 기본 프로그램별 월 이용금액(일반/학생) · 개인 사물함 · 레슨 상세(골프·탁구) · 스크린골프 18홀 · 일일입장 · 결제/학생 안내 |
| `GX·안내` | 특별프로그램(GX) 시간표·금액표(오늘 요일 수업 `오늘 진행` 배지) · 등록/유의사항 · 핵심 이용 수칙 |

헤더의 **`큰글씨`** 버튼으로 어르신용 큰 글씨 모드를 켜고 끌 수 있습니다(설정은 기기에 저장).

## 데이터 출처 (2026-12-30 확인)

- **운영시간** — 센터 공식 안내문 「스포츠센터 프로그램 및 회비안내」
  - 월~금 `05:30 ~ 23:00` / 토 `05:30 ~ 21:00` / 일·공휴일 `10:00 ~ 18:00`
  - 입장 마감은 운영 종료 **30분 전**
- **정기휴관** — 같은 안내문
  - 신정(1/1) · 삼일절(3/1) · 근로자의 날(5/1) · 광복절(8/15) · 개천절(10/3)
  - 설날·추석 연휴 각 3일
  - **매월 2·4주 일요일** (달력에서 자동 계산)
- **2027년 1월·2월 운영일정표** — 센터 공식 월별 일정표 이미지와 100% 대조
  - 2027년 1월: `1/1(금)` 신정, `1/10(일)` 2주 일요일, `1/24(일)` 4주 일요일 휴관
  - 2027년 2월: `2/6(토)·2/7(일)·2/8(월)` 설 연휴, `2/14(일)` 2주 일요일, `2/28(일)` 4주 일요일 휴관
  - **`2/9(화)` 대체공휴일(설날)은 휴관이 아니라 `10:00~18:00` 정상 영업** → 그래서 이 앱은 대체공휴일을 모두 일/공휴일 시간(`10:00~18:00`)으로 계산합니다.
- **가격·GX** — 「스포츠센터 프로그램 및 회비안내」 안내문의 금액표 그대로
  - `파워댄스(2부)` 는 사용자 요청(2026-12-30)으로 **`토탈핏댄스`** 로 표기 (시간·요일·금액 동일)

## 데이터 수정 방법 (한 줄 수정)

모든 운영 정보는 **`data/schedule.json`** 하나에 들어 있습니다. 파일만 고쳐 커밋·푸시하면 바로 반영됩니다.

| 바꾸고 싶은 것 | `data/schedule.json` 위치 |
|---|---|
| 휴관일 추가 (예: 임시휴관) | `closed.dates` 에 `"2027-03-02": "임시휴관"` 한 줄 추가 |
| 매년 반복 휴관일 | `closed.fixedMonthDay` (예: `"01-01": "신정"`) |
| 2·4주 일요일 규칙 변경 | `closed.sundaysOfMonth` (기본 `[2, 4]`) |
| 공휴일 이름·운영시간 | `holidays` 에 `"2027-05-05": "어린이날"` — 공휴일은 `hours.holiday` 시간으로 운영 |
| 요일별 운영시간 | `hours.weekday` / `hours.sat` / `hours.sun` / `hours.holiday` |
| 공지사항 | `notices` 배열에 `{ "tag", "tone", "title", "body" }` 추가 (`tone`: `red`·`green`·`blue`·`amber`) |
| 단축·특이일(노란 표시) | `specialDates` 에 `{ "date", "label", "title", "message" }` 추가 |
| 가격표·GX 시간표 | `fees` / `gx` / `rules` |

> 주의: 2027년 2월 이후의 설·추석 연휴 날짜(`closed.dates`)는 2027·2028 월력 기준으로 넣어 두었습니다.
> 센터가 새 월별 일정표를 내면 `closed.dates`·`holidays` 를 확인해 주세요. 2028년 설·추석은 잠정 날짜입니다.

### 공지 예시

```json
{
  "tag": "휴관",
  "tone": "red",
  "title": "3월 2일(화) 임시휴관",
  "body": "시설 점검으로 하루 쉽니다. 3월 3일(수) 정상 오픈 · 05:30 ~ 23:00"
}
```

## 로컬 미리보기

```bash
cd repos/bukhansan-center-open
python3 -m http.server 8765
# 브라우저에서 http://localhost:8765
```

## 배포 (GitHub + Cloudflare Pages)

1. GitHub에서 비공개 저장소 `bukhansan-center-open` 생성 (README 없이) →
   ```bash
   cd repos/bukhansan-center-open && git push -u origin main
   ```
2. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** →
   저장소 `bukhansan-center-open` 선택.
   - Project name: `bukhansan-center-open`
   - Production branch: `main`
   - Framework preset: `None` · Build command: **비워 둠** · Build output directory: **`.`** (루트에 `index.html` 이 있음)
3. **Save and Deploy** → `https://bukhansan-center-open.pages.dev`

- `_headers` 로 `data/schedule.json`·`sw.js` 는 `no-cache` 로 설정됩니다.
- PWA: `manifest.webmanifest` + `sw.js` — 앱 셸은 오프라인 캐시, `data/schedule.json` 은 network-first(최신 우선, 실패 시 캐시).
  `assets/` 파일을 바꿀 때는 `sw.js` 의 `CACHE` 버전(`center-open-v1` → `v2`)을 올려 주세요.

## 파일 구조

```
index.html               화면 뼈대 (탭 4개)
assets/style.css         파란색 테마 스타일 (딥블루 #1E3A8A / 로열블루 #1D4ED8 / 쿨화이트 #F8FAFC)
assets/app.js            날짜 판정·달력·가격표·GX·날씨(Open-Meteo) 로직
data/schedule.json       운영시간·휴관일·공지·가격·GX 데이터 (여기만 고치면 됨)
manifest.webmanifest     PWA 설정
sw.js                    서비스 워커 (오프라인 캐시)
icons/                   파비콘·홈화면 아이콘
_headers                 Cloudflare Pages 캐시 헤더
tests/mobile_check.py    390px 모바일 검수 스크립트 (Playwright)
```
