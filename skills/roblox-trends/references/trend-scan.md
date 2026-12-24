# Capability: Trend Scan → Opportunity Report

Find rising Roblox trends **early** and turn them into ranked, actionable opportunities for a small studio.

> Parts adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md. Those parts are marked (MIT).

## Procedure

1. **Scope (optional).** If the user named a genre, audience, or timeframe, note it. Otherwise scan broadly.
2. **Read the data-source rules:** `references/data-sources.md` (and tell the user which source you're using — web research in Phase 2).
3. **Spawn 4 `roblox-trend-researcher` sub-agents in parallel** (Agent tool, `subagent_type: gaxia-rbx-tools:roblox-trend-researcher`), one per angle:
   - Charts & momentum
   - Off-platform culture
   - In-app search & news
   - Genre saturation
   Pass each its angle, any scope, and the absolute `PLUGIN_ROOT` path (the agent reads the knowledge base and the API recipes from there). (Send all 4 in one message so they run concurrently.)
4. **Synthesize + rank** using `PLUGIN_ROOT/knowledge/02-trend-analysis-framework.md`:
   - Apply the **Three-Tier Signal Stack** (leading external/search → momentum → validation).
   - Run each candidate through the **Fad-vs-Trend test** (curve shape, organic-retention plausibility, demand-vs-supply, shareability, lifespan).
   - Respect the **clone window** (act within ~days–2 weeks of a breakout, or pass) and survivorship bias.
   - **Weight by source tier** (real-API > established trackers > SEO listicles — see `references/roblox-api-recipes.md` and the researcher's "Source tiers"). A momentum/growth claim backed only by a Tier-3 listicle is **not** validation → treat as low-confidence. Don't accept a "decline" inferred from a live snapshot vs a tracker peak.
   - Cross-check current hits against `08-current-trends-and-case-studies.md`; use `11-glossary-and-metrics.md` for any metric.
5. **Rank** opportunities best-first by (momentum × openness × small-studio fit), and render the report.

## Output

Use `templates/opportunity-report.md`. Requirements:
- Every opportunity carries **source links + dates**. No fabricated numbers; label estimates.
- Each gets a clear **recommended action**: Fast-follow / Adjacent niche / Pass.
- End with **Caveats / folklore flags** (e.g. "search-front-runs is partly Roblox marketing; CCU figures are tracker estimates").
- Pass on every researcher's `TOOLS NOT READY` line (the source, the error, what stays unknown) and `TOOLKIT PROPOSAL` line that isn't "none" (orchestrator skill, "Tools: never skip one silently" and "Toolkit proposals").

## Scan discipline (MIT)

These rules wrap the procedure above.

1. **Anchor the date.** Write today's date at the top. The scan window is the last complete month plus the current month to date; anything older is background and carries its own date.
2. **Close the loop with the last scan.** Before writing, read the latest earlier report in the user's project (`reports/*-roblox-trend-scan.md`). Answer each item on its watchlist, then write a new watchlist. Save this one as `reports/YYYY-MM-DD-roblox-trend-scan.md`.
3. **Give every opportunity a lifecycle stage**, with its evidence:

   | Stage | What it looks like on Roblox | Small-studio action |
   |---|---|---|
   | Emerging | 1–2 games in Up-and-Coming or a `trending-in-{genre}` sort, few copies in search | Fast-follow |
   | Rising | Several games climbing, copies growing in search results, still room to differ | Fast-follow or Adjacent niche |
   | Peaking | In Top Trending, search full of near-identical games | Adjacent niche only, with a sharp twist |
   | Saturated | Top spots held by big groups, a flood of copies | Pass |

   This sits on top of the Fad-vs-Trend test and the clone window in `knowledge/02`, not instead of them.
4. **Name the games behind every genre claim.** "Genre X is growing" is often one hit. List the titles (with real-API numbers) or drop the claim.
5. **Pair size with money.** CCU and visits alone aren't success. Add a monetization signal for each candidate: its pass and product ladder (Recipe 8) or its `top-earning` rank, never a revenue figure.
6. **Read the complaints.** For each top candidate, check the vote ratio (Recipes 5–6) and skim recent player complaints (DevForum, YouTube comments, Reddit, the game's community). The most common complaint is the cheapest differentiator.
7. **The off-platform angle** runs `references/social-scouting.md` (verb extraction and the five gates) and returns its table.

Add these to the report, after the template's sections:
- **TL;DR** at the top: 5–7 bullets, each ending in what it means for this studio.
- At least one **avoid** call with its reason (the template's "Closed / avoid right now").
- **Calendar, next 90 days**: holidays, school breaks in the target markets, big movie or show releases, Roblox events, each with the opportunity it opens.
- **This week's actions**: 3–6 concrete steps.
- **Last watchlist → what happened**, and the **next watchlist**.

## After the report

Offer the next step: "อยากให้ผมคิดคอนเซปต์เกมจากโอกาสไหนไหม?" → hand the chosen opportunity to the Concept Generator (`references/concept-gen.md`).
