# roblox-snapshot — real week-over-week growth tracker

Roblox's public `games` API returns a **point-in-time snapshot**, so it can prove a game's *size* but not its *week-over-week growth*. This tool fixes that the only honest way: it takes **repeated snapshots over time** and computes real growth from your own history — no third-party estimate, no auth, no pip install.

## What it does

- Reads a **watchlist** of games (`watchlist.json`).
- Pulls each game's authoritative current stats from `games.roblox.com/v1/games` (live `playing` CCU, cumulative `visits`, favorites, created, genre).
- Appends a **timestamped row per game** to `history.csv`.
- When ≥2 snapshots exist **5–9 days apart**, prints **real week-over-week growth**.

## Requirements

Python 3 only (stdlib `urllib` — nothing to install). On Windows use the `py` launcher.

## Where it lives

The plugin ships the script here, but the plugin folder changes with every update, so don't run or schedule it from here. The `roblox-trends` skill copies `snapshot.py` into your project's `tools/roblox-snapshot/` the first time it needs growth history; `watchlist.json` and `history.csv` live next to that copy. To set it up yourself, copy `snapshot.py` there.

## Usage

```powershell
py snapshot.py snapshot     # fetch now → append to history.csv → print summary + any growth
py snapshot.py report       # read history.csv → print WoW growth (no fetch)
py snapshot.py report --days 7 --window 5 9
```

Options: `--watchlist PATH`, `--history PATH`, `--days N`, `--window LO HI`.

## Watchlist format (`watchlist.json`)

```json
{ "games": [
  { "name": "DOORS", "universeId": 2440500124 },
  { "name": "Some game by URL", "placeId": 12411473842 }
] }
```

Use `universeId` (no lookup) or `placeId` (auto-resolved). Find `placeId` in a game's URL: `roblox.com/games/<placeId>/Name`.

## Schedule it (this is the whole point)

Growth needs history, so run it **daily at a fixed time**. Windows Task Scheduler:

```powershell
schtasks /Create /TN "roblox-snapshot" /SC DAILY /ST 09:00 ^
  /TR "py \"C:\path\to\your\project\tools\roblox-snapshot\snapshot.py\" snapshot"
```

Run it at the **same time every day** so snapshots land at a consistent UTC hour (keeps the CCU comparison apples-to-apples). One caveat: Task Scheduler fires at *local* time, so across a daylight-saving change the UTC hour shifts by 1 — pairs spanning the change then read `hourD 1`. That's the tool correctly flagging the drift, not an error; for a perfectly stable hour, schedule in UTC (or just accept the twice-a-year blip). After ~a week you'll have real WoW numbers.

## Data discipline (mirrors the skill's hardening)

- **`visits` growth is the robust WoW signal** — visits are cumulative and time-of-day independent.
- **`playing` (live CCU) growth is time-of-day sensitive** — a game can read 180k at peak and 62k off-peak on the *same day*. The report shows the **hour-gap (`hourD`)** between the two snapshots it paired; only trust the CCU % when `hourD` is small. Same-time-daily scheduling keeps `hourD` at 0 — except across a DST change, where it reads 1 for ~2 weeks (the tool honestly flagging the local↔UTC drift; see "Schedule it").

## How the Trend Scan uses it

`history.csv` is a **real Tier-1 growth source**. When it exists, the `roblox-trends` skill's API recipes (Recipe 4) and the `roblox-trend-researcher` agent prefer it over tracker estimates for week-over-week growth on watchlist games. Discovery of *which* games to watch comes from the Trend Scan (web research plus Roblox's own Charts and search) — add new breakouts to the watchlist as the Trend Scan names them.

## Limits

- Only covers games in your watchlist (not discovery).
- `genre` from the API is a coarse, often-wrong legacy tag — classify by design.
- Undocumented public endpoints; if a call fails the row is skipped and noted. Re-run later.
