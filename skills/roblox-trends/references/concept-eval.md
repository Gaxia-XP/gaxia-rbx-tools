# Capability: Concept Evaluator → Scorecard

Score a game idea against the hit-game rubric, stress-test it, and give an honest verdict.

> Parts adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md. Those parts are marked (MIT).

## Procedure

1. **Ground:** read `PLUGIN_ROOT/knowledge/` modules `02` (trend), `03` (virality), `04` (retention), `10` (myths/pitfalls), plus `05` (monetization) and `14` (safety) for those dimensions. Use `11-glossary-and-metrics.md` for benchmarks.
2. **Score the 8 dimensions** (1–5 each) with a one-line rationale grounded in the KB.
3. **Adversarial skeptic:** spawn 1 `general-purpose` sub-agent prompted to find the *strongest* reasons this concept will fail (saturation, retention cliff, no differentiation, discovery, monetization, safety/IP, survivorship bias). Fold its best points into "Top 3 risks."
4. **Apply verdict logic** and render `templates/scorecard.md`.

## The rubric (8 dimensions; 3 are GATES)

| # | Dimension | Gate? | Asks | Modules |
|---|-----------|-------|------|---------|
| 1 | Trend timing | **GATE** | In the window? upstream signal strong? not saturated? | 02 |
| 2 | Retention potential | **GATE** | Clear core loop + re-entry hook + plausible organic D1/D7? | 04, 09 |
| 3 | Differentiation | **GATE** | One clear axis vs incumbents; not a 1:1 clone? | 02 |
| 4 | Discoverability | no | Icon/title/thumbnail hook + searchable genre? | 01, 07 |
| 5 | Virality / social | no | Co-play loop + 15-sec shareable moment? | 03, 04 |
| 6 | Scope fit (small studio) | no | Kit-buildable in weeks + mobile-first? | 06, 12 |
| 7 | Monetization fit | no | Ethical monetization + plausible ARPDAU? | 05 |
| 8 | Safety / compliance | no | Moderation-safe + correct maturity + IP-clean? | 14 |

## Verdict logic

- **Gates** = Trend timing, Retention potential, Differentiation. They can veto.
- All three gates **≥3** AND additive average (dims 4–8) **≥3.5** → **Go**.
- Gates ≥3 but additive weak → **Refine** (list the specific fixes).
- Any **one** gate **≤2** → **Refine** (the gate is the priority fix).
- **Two or more** gates **≤2** → **Pass** (don't build this version).

Always end with the **top 3 risks** and the **single cheapest next experiment** to de-risk it — never just a number.

## Evidence, hard gates and score anchors (MIT)

**Before scoring**
1. **Restate the idea as one core-loop sentence**: input → action → feedback → goal → fail. If you can't, the idea is unclear: ask one question and stop.
2. **Read the studio profile** (`references/concept-gen.md` → Studio profile) and the latest trend scan if it's under 30 days old; otherwise do a short live check of Charts for this loop.
3. **Find 3–5 live comparables** with the same loop (search, Recipe 5; Charts, Recipe 6). For each: name, creator, created date, live CCU and visits (Recipe 1), vote ratio, Charts membership, pass and product ladder (Recipe 8), and the top player complaints. Put them in a comparables table in the scorecard.

**Hard gates.** They override every score. A failed gate makes the verdict **Refine** when one named change fixes it (re-score the changed version), otherwise **Pass**:
- third-party IP (characters, brands, songs, creator likenesses);
- an MVP beyond the profile's budget or skills (custom rigs and animation for a team with no animator, dozens of hand-built maps for a solo dev);
- a build time longer than the trend's remaining window;
- a saturated loop with no twist a muted 15-second clip or the thumbnail can show.

**Score anchors** for the dimensions they cover. Between two anchors, take the lower one unless the evidence supports the higher. Every score cites a comparable, a Charts position or a source.

| Dimension | 1 | 3 | 5 |
|---|---|---|---|
| Trend timing | Saturated or fading | Peaking | Emerging or rising, with 3+ months of window |
| Differentiation | Big groups hold the top, many copies | Several competitors, clear complaints to fix | Few direct competitors, or a twist the leaders lack |
| Virality / social | A muted clip of play is dull or unclear | Readable but ordinary | A muted few seconds are satisfying, and play makes something to share |
| Scope fit | Many systems, custom rigs, every stage hand-built | A kit plus a few systems, a few weeks | One map, one mechanic, content generated, MVP in 2 weeks or less |
| Monetization fit | No natural moment to buy | One product moment and one pass reason | Several natural product moments plus a lasting pass reason, young-audience-safe |

**An existing or unfinished game** is judged as it is now. Add two notes to the scorecard: days to a shippable MVP, and the parts that would carry into a pivot (code, models, systems). Sunk cost is not a criterion; say so if the user seems attached.

**In chat, lead with the verdict** and its strongest reason in one sentence, then the scorecard. Put conditions in the cheapest-next-experiment and the kill switch, not in a hedged verdict.

## Output

Use `templates/scorecard.md`.
