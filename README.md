# badge-firmware (public)

Public release channel for the RTV badge OTA updater. The badge reads the **latest release**
of this repo, so updates are published by creating a new Release here and attaching the assets.

## Release assets (attach all to each GitHub Release, tag = version, e.g. v0.2.1)
- `badge-os-<version>.bin` — signed application image
- `manifest.json` — `{ "version", "url", "sha256", "notes" }`; the badge checks this first
- `schedule-rtv.json` — RTV schedule (compact) from Sessionize
- `schedule-all.json` — full-con schedule (compact) from HackerTracker/DEF CON

The badge fetches:
- `releases/latest/download/manifest.json`  (and the .bin it names)
- `releases/latest/download/schedule-rtv.json`
- `releases/latest/download/schedule-all.json`

## How a release is produced (from the private rtv-badge repo)
1. `firmware/release.sh` builds the signed image + manifest.json into `firmware/release/`.
2. `firmware/tools/build_schedules.py` builds the two schedule feeds.
3. Create a GitHub Release on this repo and upload the four files as assets.

Images are **signed**; only firmware signed with the project's private key will install, so hosting
the binary publicly is safe. Never commit the signing key.

## Source
Built from the private `rtv-badge` repo (hardware + firmware). This repo holds only release artifacts.

## Telemetry

The badge's anonymous telemetry + opt-in prize backend lives in its own repo:
**[badge-telemetry](https://github.com/nopresearcher/badge-telemetry)** (Cloudflare Worker + D1).
