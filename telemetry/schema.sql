-- Badge telemetry store (Cloudflare D1 / SQLite).
-- Two logically separate datasets:
--   beacons        : anonymous fleet health, keyed by a random anon id (never a MAC)
--   scores + regs  : opt-in prize/leaderboard, keyed by a short reg_code the attendee claims
-- Nothing here stores an IP, user agent, name, or network. Timestamps are server-side.

CREATE TABLE IF NOT EXISTS beacons (
  aid      TEXT    NOT NULL,          -- 32 hex, random per badge
  fw       TEXT,                      -- firmware version string
  hw       TEXT,                      -- hardware revision
  batt_mv  INTEGER,
  batt_pct INTEGER,
  up       INTEGER,                   -- uptime seconds since boot
  boot     INTEGER,                   -- lifetime boot counter
  heap     INTEGER,                   -- free heap bytes
  ts       INTEGER NOT NULL           -- server unix time
);
CREATE INDEX IF NOT EXISTS idx_beacons_aid_ts ON beacons(aid, ts);
CREATE INDEX IF NOT EXISTS idx_beacons_ts     ON beacons(ts);

CREATE TABLE IF NOT EXISTS scores (
  rc     TEXT    NOT NULL,            -- 6-char reg code
  ctf    INTEGER,
  rank   TEXT,
  peers  INTEGER,
  ts     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scores_rc ON scores(rc, ts);

CREATE TABLE IF NOT EXISTS registrations (
  rc      TEXT PRIMARY KEY,           -- claimed reg code
  handle  TEXT NOT NULL,              -- attendee pseudonym
  ts      INTEGER NOT NULL
);
