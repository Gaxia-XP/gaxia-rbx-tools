# Capability: Concept Generator → Concept Briefs

Turn a trend/genre + constraints into concrete, small-studio-realistic game concepts.

## Inputs

- **Target:** a trend, genre, or opportunity (from a Trend Scan or the user).
- **Constraints (ask if missing, but assume sensible defaults):** budget, team size, time-to-ship, platform. Default assumption: solo/tiny team, low budget, mobile-first, ship in weeks from a kit.

## Procedure — judge-panel

1. **Ground:** read `PLUGIN_ROOT/knowledge/` modules `02` (trend framework), `06` (small-studio playbook), `09` (first minute), `05` (monetization), `12` (production/kits).
2. **Generate (N=3, parallel).** Spawn 3 `general-purpose` sub-agents, each producing ONE concept from a distinct angle:
   - **Trend fast-follow** — ride the named trend with one differentiator.
   - **Underserved niche** — an adjacent sub-niche the dominant incumbents don't serve.
   - **Social / co-play-first** — designed around the Intentional Co-Play Days signal + a shareable moment.
   Give each agent the target, constraints, the 5 KB modules to read, and the `concept-brief.md` template.
3. **Score each** with the Concept Evaluator scorecard (`references/concept-eval.md`) — run the 3 scorings in parallel.
4. **Synthesize** the strongest 1–3 into polished briefs, grafting the best ideas from runners-up. Note why the winner beat the others.

## Output

Use `templates/concept-brief.md` for each surviving concept. Every brief ends with a **starter scorecard** (the 8 dimensions) so the user sees its strengths/risks immediately.

## Rules

- Keep scope **honest** — if a concept can't ship from a kit in weeks by a tiny team, say so and cut it down.
- Differentiate on **one** clear axis; never propose a 1:1 clone (it gets throttled and carries IP risk — see `02` and `14`).
- Mobile-first, win the first 60 seconds (`09`).

## After

Offer to deep-evaluate the user's favorite (full Concept Evaluator pass with the adversarial skeptic).
