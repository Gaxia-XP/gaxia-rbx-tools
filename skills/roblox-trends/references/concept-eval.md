# Capability: Concept Evaluator → Scorecard

Score a game idea against the hit-game rubric, stress-test it, and give an honest verdict.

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

## Output

Use `templates/scorecard.md`.
