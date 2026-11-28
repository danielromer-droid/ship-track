# AGENTS.md — Ship Track

Instructions for any AI coding agent (Claude, Antigravity, Codex, Copilot…) working in this repo.

## What this project is
A live ship tracker with the same look and controls as TrainLive (`train-trace` repo), installable on iPhone, Android and Windows: every ship sending AIS worldwide, type filters, ship card with destination and ETA, tracks, Follow mode, search, satellite view, weather and rain radar.

## Setup
- **One Cloudflare Worker** `ship-track`: `src/worker.js` (`/api/stream` live AIS WebSocket, `/api/health`, `/api/search`, `/api/where`) plus the static page in `public/`. Config: `wrangler.toml` (`keep_vars = true`).
- Map: MapLibre with OpenFreeMap tiles. Data files: `public/data/ports.json`, `public/data/sea.json`, rebuilt with `tools/make_sea_data.py`.
- Live data: aisstream.io (free). The key is a secret: `AISSTREAM_API_KEY` (never in the repo).
- `.github/workflows/`: deploy.yml (optional deploy), smoke.yml, ais-probe.yml, web-probe.yml, ferries.yml.

## Project rules
- Keep the look and controls consistent with TrainLive (`train-trace`).
- Stay on free plans (aisstream.io, Cloudflare Workers).

## Rules for all of Daniel's projects (the same in every repo)
- **Free only.** Use free plans and free services. Ask the owner before adding anything paid.
- **No secrets in the repo.** API keys, passwords and tokens go in Cloudflare or GitHub secrets.
- **Keep the owner's private email address out** of the code and the website.
- **Don't break links.** Keep existing URLs, page titles and sitemaps working (Google ranking).
- **`main` is live.** In most repos a push to `main` publishes the site or builds a new app release. Only push work that builds and has been checked.
- **Explain changes simply.** Give a short, plain-language summary of what changed and how to check it.
- **Keep this file current** when the setup changes. Claude reads it through `CLAUDE.md`. Antigravity, Codex and Copilot read `AGENTS.md` directly.
