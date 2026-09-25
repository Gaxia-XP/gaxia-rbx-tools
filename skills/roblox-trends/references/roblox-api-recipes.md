# Roblox Public API Recipes — real, authoritative game data

Verified working via plain `WebFetch` (no auth, no cookies) on 2026-06-06. Use these to replace third-party CCU **estimates** with **real Roblox numbers** for any game you can name/link.

## What is REAL vs. what still needs a workaround

| Need | Source | Status |
|---|---|---|
| Live CCU (`playing`), visits, genre, created date, creator, favorites for ANY game | `games.roblox.com/v1/games` | ✅ **Works via WebFetch** |
| Convert a game URL / place → universe | `apis.roblox.com/universes/v1/places/{placeId}/universe` | ✅ **Works** |
| Up/down votes | `games.roblox.com/v1/games/votes` | ⚠️ Try; usually works |
| **Discovery** — keyword search / live charts / "what's trending" list | search-api / charts / sorts | ❌ Need a `sessionId`/auth or a browser context — **not** reliable via WebFetch. Get candidate names from web research/trackers, then verify here. |
| Week-over-week **growth** | repeated snapshots over time | ⚠️ Not from one call. But the project's `tools/roblox-snapshot/` (run `snapshot.py` daily) accumulates real history → **real Tier-1 WoW growth for watchlist games** (Recipe 4). Otherwise a tracker estimate. |

## Recipe 1 — game URL → real stats

1. Get the **placeId** from the game's URL: `roblox.com/games/{placeId}/Name`.
2. **placeId → universeId:** `GET https://apis.roblox.com/universes/v1/places/{placeId}/universe` → `{"universeId": <id>}`
3. **universeId(s) → stats (batch, comma-separated):** `GET https://games.roblox.com/v1/games?universeIds={id1},{id2},{id3}`

Returns per game: `name`, **`playing`** (live CCU right now), `visits`, `genre`, `maxPlayers`, `created`, `updated`, `favoritedCount`, `creator{name,type,hasVerifiedBadge}`.

**Worked example (verified 2026-06-06):** `…/v1/games?universeIds=994732206` →
`Blox Fruits` · playing **286,459** · visits 61.9B · genre Adventure · created 2019-01-16 · creator "Gamer Robot Inc" (Group, verified).

## Recipe 2 — batch a candidate list

Once web research names N candidate games, collect their placeIds, convert each to a universeId, then fetch ALL stats in **one** call: `…/v1/games?universeIds=a,b,c,d`. Compare real `playing`/`visits`/`created` side by side instead of trusting tracker estimates.

## Recipe 3 — spot a "young breakout" authoritatively

For each candidate, the API's `created` + `playing` lets you flag the framework's early-target pattern directly: **recent `created` date (< ~90 days) + high `playing`** = a genuine new breakout, no estimate needed. (You still need history for the *slope*.)

## Recipe 4 — real week-over-week growth (the snapshot history)

A single call can't show growth. The plugin ships a stdlib tool at `PLUGIN_ROOT/tools/roblox-snapshot/snapshot.py`. Run it from the user's project: if `tools/roblox-snapshot/snapshot.py` doesn't exist there yet, copy it in (the plugin folder moves on every update, so never schedule the plugin copy) and create `watchlist.json` next to it (format in the tool's README). Run on a daily schedule, it appends timestamped `playing`/`visits` to `history.csv`. Once ≥2 snapshots are 5–9 days apart, `py snapshot.py report` prints **real WoW growth** for the watchlist.

- **Prefer `visits`-growth** — cumulative, time-of-day independent → the robust signal.
- Treat **`playing` (CCU) growth** as valid only when the two snapshots share a similar UTC hour (the report shows the hour-gap).
- **If the project's `tools/roblox-snapshot/history.csv` exists, read it for authoritative growth instead of a tracker estimate.** Add newly-named breakouts to `watchlist.json` so they start accruing history.

## Reading the result correctly (avoid silent errors)

These are not fabrication — they're how a *real* number gets used wrong:

- **Confirm you matched the RIGHT game.** Many experiences share a name. A `placeId` you did **not** read off a real `roblox.com/games/{placeId}/...` URL is a guess. After fetching, sanity-check the match against what you meant: does `creator{name}`, the `created` year, and the order-of-magnitude `visits` fit? If you can't confirm it's the intended game, report "could not confirm this is the intended game" — don't pass its stats off as the candidate's.
- **Don't trust the `genre` field.** It's a single coarse legacy tag and is frequently wrong (horror games come back tagged `"Comedy"` / `"Adventure"`). Classify by design/editorial, not by this field. (The endpoint may also surface richer subgenre fields; the coarse `genre` is unreliable either way.)
- **`playing` is live CCU at the instant of the call — not a peak, not an average.** Do **not** infer a trend by comparing it to a tracker's daily/all-time *peak* (e.g. "live 198K vs a 303K April peak ⇒ declining"); that compares different measures at different times of day. For direction, use **equal-length, non-overlapping** windows (this 7-day peak vs the prior 7-day peak) or your own repeated snapshots — NOT a 7-day vs a 30-day peak (the 7-day window is a subset of the 30-day one, so it can't show decline).

## Honest limits (state these in the report)

- `playing` is a **point-in-time snapshot**, not history → cannot prove week-over-week growth from one call.
- Discovery (which games to even look at) still depends on web research/trackers, which are **estimates**.
- These are undocumented/legacy public endpoints; Roblox can change or rate-limit them. If a call fails, fall back to web research and say so.
- For **your own** published games, the **Open Cloud API** (with an API key) gives authoritative analytics (retention/qPTR) the public endpoints don't.
