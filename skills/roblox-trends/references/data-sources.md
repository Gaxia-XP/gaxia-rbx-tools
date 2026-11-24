# Data Sources — where live Roblox signals come from

The capability logic never hard-codes a data source. Discovery uses the web plus Roblox's own search and Charts endpoints; authoritative numbers come from Roblox's own public API. Only this file, `roblox-api-recipes.md`, and the researcher agent change when we upgrade.

> Parts adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md. Those parts are marked (MIT).

## ACTIVE — hybrid: web discovery + real-API verification

Trend Scan runs two layers:

### Layer 1 — Discovery (which games/genres are hot) — Roblox Charts/search (real-API) + web research (estimates)
`roblox-trend-researcher` sub-agents use **WebSearch / WebFetch** to NAME candidates and read momentum, by angle:
- **Roblox's own Charts & search (Tier 1, verified 2026-09-26):** the explore-api sorts (Top Trending, Up-and-Coming, `trending-in-{genre}`, …), omni-search, and autocomplete. See Recipes 5–7 in `references/roblox-api-recipes.md`. They name candidates with real ids and give real sort membership and order at the moment of the call. They don't give growth.
- **Charts & momentum:** RoMonitor Stats, RTrack, Rolimons — for rough WoW growth and history (Charts membership itself now comes from the API above).
- **Off-platform culture:** TikTok / YouTube Shorts memes & sounds, movie/show calendars, Steam breakouts.
- **In-app search & news:** Roblox newsroom search-trend posts, gaming press, DevForum.
- **Genre saturation:** genre-trend trackers / ML tools, Charts read across a genre.

The web and tracker sources are **estimates** — third-party CCU/visits diverge between trackers, visits ≠ unique players, spikes can be ad-/bot-driven. Cite source + date; label as estimates.

**Source tiers** (weight Layer-1 evidence accordingly): **(1) real-API** authoritative for what it returns (sizes, sort membership, prices) → **(2) established trackers** RoMonitor/RTrack/Rolimons, the only *history* source, estimates → **(3) SEO listicles/aggregators** (rowatcher, lootbar, studiokrew, ejaw, …) which recycle each other and print round numbers — fine for *naming* a candidate to verify, never the sole basis for a CCU or growth %. The researcher agent enforces this per number.

### Layer 2 — Verification (real numbers) — Roblox public API ✅
For every candidate game named in Layer 1, **verify with Roblox's own endpoints** (no auth needed; verified working 2026-06-06) — see `references/roblox-api-recipes.md`:
- place → universe → **real live CCU (`playing`), visits, genre, created date, creator** (batchable).
- Replaces tracker estimates with authoritative current numbers; lets you flag "young breakout" (recent `created` + high `playing`) directly.
- A game's **game passes and developer products with prices** (Recipe 8, verified 2026-09-26) — its offer ladder, not its revenue.

**Always report which layer a number came from:** real-API (authoritative current snapshot) vs. web/tracker (estimate, but the only source for *growth/history*).

## Known limits
- The API gives a **current snapshot** — week-over-week **growth/history** still needs trackers or repeated snapshots over time. **Now partly built:** the snapshot tool in the project's `tools/roblox-snapshot/` (see Recipe 4 in `references/roblox-api-recipes.md`) (run `snapshot.py` daily) accumulates real history; once ≥2 snapshots are 5–9 days apart it yields **real Tier-1 WoW growth** for its watchlist games (see `references/roblox-api-recipes.md` Recipe 4). Prefer `visits`-growth (robust); CCU growth only when snapshots share a UTC hour. **Caveat:** history.csv only grows if `snapshot.py` is actually scheduled (see its README); if a game has <2 dated rows in the 5–9-day window, treat local growth as **not-yet-available** and fall back to a labeled tracker estimate.
- **Discovery search and Charts now answer plain GETs** with no cookies or auth (verified 2026-09-26, Recipes 5–7). They need a `sessionId` query param (any string), and the Charts calls default to your IP's country and `device=computer`, so pass `device=all&country=all`. They show membership and order at one moment, not week-over-week growth. Roblox doesn't publish the metric behind Up-and-Coming, so never turn membership into a growth %.
- **No revenue data for other games.** Recipe 8 gives list prices only, and `top-earning` is a rank. Another game's revenue or sales stays `not found`.
- **Public-API rot:** all of these endpoints are undocumented. The place→universe→games ones are legacy, and the search/Charts ones are internal app APIs that are even more likely to change. If a call starts returning 400/401/403/404/429, a changed shape, or an unexpectedly empty list, those numbers are no longer reliable. Say so and fall back to web research and clearly labeled tracker estimates. (omni-search returns 200 with an empty list when `sessionId` is missing.)

## Source hygiene and off-platform sources (MIT)

**Hygiene, for every number**
- Prefer data from the last 90 days. Label anything older with its date.
- Record the period the data **covers**, not only when it was published.
- Open the original before citing a figure seen in an aggregator or a search snippet. Snippets are leads, not evidence.
- When sources disagree, report the range and name both sources.
- Tracker numbers are model-based estimates: treat small differences between games or days as noise.
- Content farms that cite no data source are not evidence (Tier 3 above).

**Off-platform and social sources** (used by `references/social-scouting.md`)

| Source | Good for |
|---|---|
| TikTok Creative Center | Trending hashtags, sounds and creators by country, first-party |
| Weekly trend roundups (agency blogs, trend trackers) | Named formats and sounds with start dates |
| Know Your Meme | A meme's origin, timeline and who owns it |
| YouTube Shorts and Google Trends | Cross-platform confirmation; search interest over time |
| Reddit, DevForum, YouTube comments, a game's own community | Player complaints, which point at gaps |

**Terms and policy** (used by `references/zero-budget-launch.md`): Roblox's Creator Hub and official announcements for DevEx, Premium Payouts, Ads Manager, maturity labels and group payouts. They change: check them each run and cite the month.

## Not the path for market data
- **`roblox` MCP** — configured but exposes no tools (a Studio-plugin MCP for *your own* open project, re-checked 2026-06-06). It analyzes a game you have open in Studio, **not** other studios' live games — so it is **not** used for competitor/market data.
- **Roblox Open Cloud API** (needs an API key) — authoritative analytics for **your own** published games (retention/qPTR), not competitors. Use it in a future "analyze my own game" capability, not Trend Scan.
