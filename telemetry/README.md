# RTV Badge Telemetry

A tiny, auditable Cloudflare Worker that collects **anonymous** fleet health from the
badges and powers an **opt-in** prize leaderboard. Open-sourced on purpose: this is a
Red Team Village crowd, so you should be able to read exactly what the badge sends and
what the server keeps.

## What the badge sends, and when

The badge only has Wi-Fi up during an OTA check (on boot and on a manual "Check for
updates"). Right then it POSTs two small JSON bodies:

- **Beacon** (`/v1/beacon`) — anonymous. `aid` is `SHA-256(chip MAC + salt)` truncated to 16 bytes — **not** the raw MAC, but
  stable per chip so unique-badge counts survive an NVS wipe. The firmware and salt are
  public, so a sniffed MAC can be recomputed into its `aid`: treat this as **pseudonymous,
  not anonymous**. Fields: firmware version, hardware rev, battery
  mV/%, uptime, lifetime boot count, free heap. This is on by default and can be turned
  off in the badge's Firmware menu (**Telemetry: ON/OFF**).
- **Score** (`/v1/score`) — keyed by a separate 6-char `reg_code`, also random per badge.
  Carries CTF count, rank, and peers-met. It only appears on the leaderboard once someone
  claims that code with a handle, so unclaimed badges stay invisible.

The server stores **no IP, no user agent, no name, no Wi-Fi/network info**. The anon
`aid` and the `reg_code` live in different tables and are never joined, so the fleet
health data stays non-identifying.

## Endpoints

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/v1/beacon` | `{aid,fw,hw,batt_mv,batt_pct,up,boot,heap}` | anonymous fleet health |
| POST | `/v1/score` | `{rc,ctf,rank,peers}` | leaderboard score (shown only if claimed) |
| POST | `/v1/register` | `{rc,handle}` | attendee claims a code with a pseudonym |
| GET | `/v1/stats` | — | JSON aggregates (CORS-enabled) for dashboards |
| GET | `/claim` | — | attendee registration page |
| GET | `/` | — | minimal fleet dashboard |

## Deploy

```bash
npm i -g wrangler
wrangler login
wrangler d1 create badge                 # paste the printed database_id into wrangler.toml
wrangler d1 execute badge --file=schema.sql --remote
wrangler deploy                          # prints https://badge-telemetry.<you>.workers.dev
```

Then point the firmware at it: set `TELEM_BASE` in `firmware/main/telemetry.c` to the
deployed URL and re-flash. Firmware download **counts** need no telemetry at all — read
them from the Releases API:

```bash
gh api repos/nopresearcher/badge-firmware/releases --jq \
  '.[].assets[] | select(.name|endswith(".bin")) | {name,download_count}'
```

## Privacy summary

Stable hashed-MAC id, SHA-256(MAC+salt), never the raw MAC · opt-out in one tap · no IP/UA/network stored ·
telemetry and prize datasets kept separate · HTTPS only · code is right here to audit.
