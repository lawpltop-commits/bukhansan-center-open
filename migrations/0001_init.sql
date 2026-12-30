-- 북한산 아이파크 스포츠센터 「오늘 열까?」 관리자 페이지 — Cloudflare D1 스키마
-- Cloudflare 대시보드 → Storage & Databases → D1 SQL database → Console 에
-- 이 파일을 통째로 붙여넣고 Execute 하면 됩니다. (여러 번 실행해도 안전합니다.)

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  badge TEXT NOT NULL DEFAULT '안내',      -- 안내·휴관·보수·청소·예약
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,        -- 1이면 상단 고정
  sort_order INTEGER NOT NULL DEFAULT 0,    -- 작을수록 위
  created_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS day_events (
  date TEXT PRIMARY KEY,                    -- YYYY-MM-DD
  kind TEXT NOT NULL CHECK (kind IN ('closed','maintenance','cleaning','hours','notice')),
  label TEXT NOT NULL DEFAULT '',           -- 달력 칸 짧은 글자 (휴관·보수·청소·단축·안내)
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  open_time TEXT,                           -- HH:MM (운영시간 변경 시)
  close_time TEXT,                          -- HH:MM
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
