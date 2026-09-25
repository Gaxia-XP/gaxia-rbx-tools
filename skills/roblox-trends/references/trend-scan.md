# Capability: Trend Scan → Opportunity Report

Find rising Roblox trends **early** and turn them into ranked, actionable opportunities for a small studio.

## Procedure

1. **Scope (optional).** If the user named a genre, audience, or timeframe, note it. Otherwise scan broadly.
2. **Read the data-source rules:** `references/data-sources.md` (and tell the user which source you're using — web research in Phase 2).
3. **Spawn 4 `roblox-trend-researcher` sub-agents in parallel** (Agent tool, `subagent_type: roblox-mcp:roblox-trend-researcher`), one per angle:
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

## After the report

Offer the next step: "อยากให้ผมคิดคอนเซปต์เกมจากโอกาสไหนไหม?" → hand the chosen opportunity to the Concept Generator (`references/concept-gen.md`).
