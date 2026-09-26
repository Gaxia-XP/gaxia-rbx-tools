# Roblox Public API Recipes — real, authoritative game data

Recipes 1–3 verified working via plain `WebFetch` (no auth, no cookies) on 2026-06-06. The discovery and monetization endpoints in Recipes 5–8 were verified with plain HTTP GETs (no cookies, no auth) on 2026-09-26. Use these to replace third-party CCU **estimates** with **real Roblox numbers** for any game you can name/link, and to read Roblox's own search and Charts directly.

All of these are **undocumented** endpoints. Roblox can change, rate-limit, or remove them without notice. The discovery ones (Recipes 5–6) are internal app APIs, so they're the most likely to change.

## What is REAL vs. what still needs a workaround

| Need | Source | Status |
|---|---|---|
| Live CCU (`playing`), visits, genre, created date, creator, favorites for ANY game | `games.roblox.com/v1/games` | ✅ **Works via WebFetch** |
| Convert a game URL / place → universe | `apis.roblox.com/universes/v1/places/{placeId}/universe` | ✅ **Works** |
| Up/down votes | `games.roblox.com/v1/games/votes` | ⚠️ Try; usually works |
| **Keyword search** — matching games with `universeId`, `rootPlaceId`, `name`, live `playerCount` | `apis.roblox.com/search-api/omni-search` | ✅ **Works** (2026-09-26). Needs a `sessionId` param (any value). Without it you get HTTP 200 with **zero results**. Recipe 5. |
| **Charts** — Top Trending, Up-and-Coming, Top Earning, `trending-in-{genre}`, … and the games in each | `apis.roblox.com/explore-api/v1/get-sorts` + `get-sort-content` | ✅ **Works** (2026-09-26). `sessionId` required (400 without). Pass `device=all&country=all`, or you get your IP's country. Recipe 6. |
| Search-suggestion order for a typed prefix | `apis.roblox.com/games-autocomplete/v1/get-suggestion/{prefix}` | ✅ **Works** (2026-09-26). Order only, no volumes. Recipe 7. |
| A game's **game passes + prices** | `apis.roblox.com/game-passes/v1/universes/{universeId}/game-passes` | ✅ **Works** (2026-09-26). `passView=Full` for prices. The legacy `games.roblox.com/v1/games/{id}/game-passes` returns **404**. Recipe 8. |
| A game's **developer products + prices** | `apis.roblox.com/developer-products/v2/universes/{universeId}/developerproducts` | ✅ **Works** (2026-09-26). `limit` required. Recipe 8. |
| Week-over-week **growth** | repeated snapshots over time | ⚠️ Not from one call, and not from Charts membership either. But the project's `tools/roblox-snapshot/` (run `snapshot.py` daily) accumulates real history → **real Tier-1 WoW growth for watchlist games** (Recipe 4). Otherwise a tracker estimate. |
| Another game's **revenue / sales** | — | ❌ No public source. Prices aren't sales, and `top-earning` is a rank, not Robux. Report `not found`. |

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

## Recipes 5–8 — discovery and monetization (verified 2026-09-26)

**Tier discipline for Recipes 5–8.** They're Tier-1 for what they return: a game's size (live `playerCount`), its membership and position in a Roblox sort, search-result order, suggestion order, and its pass/product prices, all at the moment of the call. They **don't** give week-over-week growth or revenue. Roblox doesn't publish the metric behind Up-and-Coming or Top Trending, so "listed #4 in Up-and-Coming (global, 2026-09-26)" is a fact while "+X% this week" can't be derived from it. For slope, use Recipe 4 or a labeled Tier-2 tracker. Cite the endpoint and the date for every number.

A `sessionId` is any string. A fresh random UUID per scan works, and the server doesn't check it.

All five endpoints also work through `WebFetch` (checked 2026-09-26). WebFetch hands the JSON to a small model, though, and that model miscounted a 68-item product list as 74. Ask it to quote exact field values, and don't trust counts it reports.

### Recipe 5 — keyword search (Roblox's own search results)

`GET https://apis.roblox.com/search-api/omni-search?searchQuery={url-encoded query}&sessionId={uuid}&pageType=all`

- **`sessionId` is required.** Leave it out and you still get HTTP 200, but `searchResults` is empty, which looks like "no game matches." `pageType` and `pageToken` are optional.
- Returns `searchResults[]` groups (`contentGroupType: "Game"`). Each group's `contents[]` has `universeId`, `rootPlaceId`, `name`, `playerCount` (live CCU), `totalUpVotes`, `totalDownVotes`, `creatorName`, `creatorId`, `isSponsored`, and `canonicalUrlPath`. There are 40 games per page. For the next page, pass `nextPageToken` back as `pageToken=`.
- **Worked example (2026-09-26):** `searchQuery=build the pyramid` → first result **Build the Pyramid!** · universeId `10765012427` · rootPlaceId `123720558354386` · playerCount 18,868 · creator Janitors Studios.
- This gives you real ids for a name, so Recipe 1 no longer needs a guessed placeId. Still check that `creatorName` is the studio you meant.
- `playerCount` came within about 1% of Recipe 1's `playing` in the 2026-09-26 checks. Report Recipe 1's `playing` when you cite a CCU.
- Skip entries with `isSponsored: true`, since those are paid placements (none showed up on 2026-09-26). Result order is Roblox's relevance ranking for that query and may vary by region. It isn't a popularity chart.

### Recipe 6 — Charts (Roblox's sorts)

1. **List the sorts:** `GET https://apis.roblox.com/explore-api/v1/get-sorts?sessionId={uuid}&device=all&country=all`
   The first page holds only about 5 sorts. Pass `nextSortsPageToken` back as `sortsPageToken=` until it comes back empty (5 pages and 28 sorts on 2026-09-26). Each sort carries its games inline (up to about 100).
   Sort ids seen on 2026-09-26: `top-trending`, `up-and-coming`, `top-playing-now`, `fun-with-friends`, `top-revisited`, `top-earning`, `top-paid-access`, `top-rated`, `most-popular`, `trending-music-experiences`, `learning-and-explore`, `more-when-you-subscribe`, and `trending-in-{genre}` for `rpg`, `sports-and-racing`, `shooter`, `action`, `adventure`, `entertainment`, `obby-and-platformer`, `party-and-casual`, `puzzle`, `roleplay-and-avatar-sim`, `shopping`, `simulation`, `strategy`, `survival`. `filters_v5` and `music-top-100` aren't game lists. Ids can change, so list them instead of hard-coding them.
2. **One sort:** `GET https://apis.roblox.com/explore-api/v1/get-sort-content?sortId={id}&sessionId={uuid}&device=all&country=all`
   `sortId` and `sessionId` are both required (HTTP 400 names the missing field). Long sorts page: pass `nextPageToken` back as `pageToken=`.

- Returns `games[]` in chart order, each with `universeId`, `rootPlaceId`, `name`, `playerCount`, `totalUpVotes`, `totalDownVotes`, `isSponsored`, and `genreL1`.
- **Always pass `device=all&country=all`, then check `appliedFilters` in the response.** Without them, both calls defaulted to `device=computer` and the caller's IP country (`country=th` from a Thai connection). On 2026-09-26 only 15 of the 38 global Up-and-Coming games were in the Thai default list.
- `genreL1` is Roblox's current genre taxonomy (the names match the `trending-in-*` sorts). It's more useful than Recipe 1's legacy `genre`, but it's still a label the creator picked.
- What it proves: "X is #N in Up-and-Coming / Trending in Survival on <date> (global, all devices)." What it doesn't prove: growth (see the tier note above) or earnings. `top-earning` gives a rank without any Robux figure.

### Recipe 7 — search-suggestion order

`GET https://apis.roblox.com/games-autocomplete/v1/get-suggestion/{prefix}`

- No `sessionId` needed. URL-encode spaces as `%20`. An empty prefix returns 404.
- Returns up to 10 `entries[].searchQuery` in Roblox's suggestion order. For every entry checked on 2026-09-26, `score` was 0, `universeId` was 0, and `trendingSearchStartDateTime` was null. **You get order only, with no search volumes.** Never turn it into a search-volume figure.
- Example (2026-09-26): `build the` → build the backrooms, build the pyramid, build the house, build the boat, …
- **May be localized.** Prefix `a` from a Thai IP mixed in Spanish queries, and an `Accept-Language` header didn't change that. Read it as "what Roblox suggests to this region," not as global demand.

### Recipe 8 — a game's passes and developer products (prices)

**Game passes:** `GET https://apis.roblox.com/game-passes/v1/universes/{universeId}/game-passes?passView=Full&pageSize=100`

- `passView=Full` adds `price` (Robux), `creator`, and `priceDiscountDetails`. Without it there's no price field. `pageSize` can be at most 101 (HTTP 400 above that). For the next page, pass `nextPageToken` back as `pageToken=`.
- Other fields: `name`, `isForSale`, `created`, `updated`.
- The legacy `games.roblox.com/v1/games/{universeId}/game-passes` returns **404** as of 2026-09-26.

**Developer products:** `GET https://apis.roblox.com/developer-products/v2/universes/{universeId}/developerproducts?limit=100`

- `limit` is required (without it: HTTP 400, "limit must be greater than 0"). For the next page, pass `nextPageCursor` back as **`cursor=`**. A `pageToken=` param is ignored and returns page 1 again.
- Fields are PascalCase: `Name`, `PriceInRobux`, `IsForSale`, `Created`, `Updated`, `ProductType`.

**Worked example (2026-09-26, Build the Pyramid!, universeId `10765012427`):** 9 passes priced 29–1,499 R$ ("Unlock 2x Gym" 29 … "Unlock ADMIN Gym" 1,499) and 68 developer products priced 3–1,999 R$.

What it proves: the price ladder and offer mix (Tier 1). What it doesn't: sales or revenue. Neither endpoint returns sales counts, so never multiply prices by CCU or visits to "estimate revenue."

## Reading the result correctly (avoid silent errors)

These are not fabrication — they're how a *real* number gets used wrong:

- **Confirm you matched the RIGHT game.** Many experiences share a name. A `placeId` you did **not** read off a real `roblox.com/games/{placeId}/...` URL is a guess. After fetching, sanity-check the match against what you meant: does `creator{name}`, the `created` year, and the order-of-magnitude `visits` fit? If you can't confirm it's the intended game, report "could not confirm this is the intended game" — don't pass its stats off as the candidate's.
- **Don't trust the `genre` field.** It's a single coarse legacy tag and is frequently wrong (horror games come back tagged `"Comedy"` / `"Adventure"`). Classify by design/editorial, not by this field. (The endpoint may also surface richer subgenre fields; the coarse `genre` is unreliable either way.)
- **`playing` is live CCU at the instant of the call — not a peak, not an average.** Do **not** infer a trend by comparing it to a tracker's daily/all-time *peak* (e.g. "live 198K vs a 303K April peak ⇒ declining"); that compares different measures at different times of day. For direction, use **equal-length, non-overlapping** windows (this 7-day peak vs the prior 7-day peak) or your own repeated snapshots — NOT a 7-day vs a 30-day peak (the 7-day window is a subset of the 30-day one, so it can't show decline).

## Honest limits (state these in the report)

- `playing` is a **point-in-time snapshot**, not history → cannot prove week-over-week growth from one call.
- Roblox's search and Charts (Recipes 5–7) now name candidates directly, but they show a ranking at one moment, not its slope. Off-platform culture and history still come from web research and trackers, which are **estimates**.
- No endpoint gives another game's revenue or sales. Prices (Recipe 8) aren't sales, and `top-earning` is a rank.
- These are undocumented/legacy public endpoints; Roblox can change or rate-limit them. If a call fails (4xx, a changed shape, or an unexpectedly empty list), fall back to web research and say so. An empty omni-search result usually means the `sessionId` param went missing, not that no game matches.
- For **your own** published games, the **Open Cloud API** (with an API key) gives authoritative analytics (retention/qPTR) the public endpoints don't.
