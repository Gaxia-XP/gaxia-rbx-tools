# Data Sources — where live Roblox signals come from

The capability logic never hard-codes a data source. Discovery uses the web; authoritative numbers now come from Roblox's own public API. Only this file, `roblox-api-recipes.md`, and the researcher agent change when we upgrade.

## ACTIVE — hybrid: web discovery + real-API verification

Trend Scan runs two layers:

### Layer 1 — Discovery (which games/genres are hot) — web research (estimates)
`roblox-trend-researcher` sub-agents use **WebSearch / WebFetch** to NAME candidates and read momentum, by angle:
- **Charts & momentum:** RoMonitor Stats, RTrack, Rolimons, in-platform Charts coverage — for *which* games are rising and rough WoW growth.
- **Off-platform culture:** TikTok / YouTube Shorts memes & sounds, movie/show calendars, Steam breakouts.
- **In-app search & news:** Roblox newsroom search-trend posts, gaming press, DevForum.
- **Genre saturation:** genre-trend trackers / ML tools, Charts read across a genre.

These are **estimates** — third-party CCU/visits diverge between trackers, visits ≠ unique players, spikes can be ad-/bot-driven. Cite source + date; label as estimates.

**Source tiers** (weight Layer-1 evidence accordingly): **(1) real-API** authoritative → **(2) established trackers** RoMonitor/RTrack/Rolimons, the only *history* source, estimates → **(3) SEO listicles/aggregators** (rowatcher, lootbar, studiokrew, ejaw, …) which recycle each other and print round numbers — fine for *naming* a candidate to verify, never the sole basis for a CCU or growth %. The researcher agent enforces this per number.

### Layer 2 — Verification (real numbers) — Roblox public API ✅
For every candidate game named in Layer 1, **verify with Roblox's own endpoints** (no auth needed; verified working 2026-06-06) — see `references/roblox-api-recipes.md`:
- place → universe → **real live CCU (`playing`), visits, genre, created date, creator** (batchable).
- Replaces tracker estimates with authoritative current numbers; lets you flag "young breakout" (recent `created` + high `playing`) directly.

**Always report which layer a number came from:** real-API (authoritative current snapshot) vs. web/tracker (estimate, but the only source for *growth/history*).

## Known limits
- The API gives a **current snapshot** — week-over-week **growth/history** still needs trackers or repeated snapshots over time. **Now partly built:** the snapshot tool in the project's `tools/roblox-snapshot/` (see Recipe 4 in `references/roblox-api-recipes.md`) (run `snapshot.py` daily) accumulates real history; once ≥2 snapshots are 5–9 days apart it yields **real Tier-1 WoW growth** for its watchlist games (see `references/roblox-api-recipes.md` Recipe 4). Prefer `visits`-growth (robust); CCU growth only when snapshots share a UTC hour. **Caveat:** history.csv only grows if `snapshot.py` is actually scheduled (see its README); if a game has <2 dated rows in the 5–9-day window, treat local growth as **not-yet-available** and fall back to a labeled tracker estimate.
- **Discovery search / live charts** via raw WebFetch need a `sessionId`/auth and don't work reliably — that's why Layer 1 stays web research. (A browser context via the Chrome MCP could pull live charts later if desired.)
- **Public-API rot:** the place→universe→games endpoints are undocumented/legacy. If they start returning 401/403/429, the Layer-2 "authoritative" numbers are no longer reliable — say so and fall back to clearly-labeled tracker estimates.

## Not the path for market data
- **`roblox` MCP** — configured but exposes no tools (a Studio-plugin MCP for *your own* open project, re-checked 2026-06-06). It analyzes a game you have open in Studio, **not** other studios' live games — so it is **not** used for competitor/market data.
- **Roblox Open Cloud API** (needs an API key) — authoritative analytics for **your own** published games (retention/qPTR), not competitors. Use it in a future "analyze my own game" capability, not Trend Scan.
