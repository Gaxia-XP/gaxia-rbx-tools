# Capability: Concept Generator → Concept Briefs

Turn a trend/genre + constraints into concrete, small-studio-realistic game concepts.

> Parts adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md. Those parts are marked (MIT).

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

## Studio profile (MIT)

Every capability reads `roblox-studio-profile.md` in the root of the user's project when it exists. If it doesn't and the user has stated constraints, create it with the fields below; update it whenever a constraint changes (a new budget, a new teammate). If it's missing and one answer would change the recommendation, ask one question covering budget, team and tools.

```text
# Roblox Studio Profile
- Updated: YYYY-MM-DD
- Team: solo / N people, with roles
- Tools: gaxia-rbx-tools agents, Blender, kits and packages used (e.g. Gaxia packages)
- Monthly budget: amount, and what it may go to (assets, ads, creator seeding)
- Budget rule once Robux comes in: e.g. reinvest a share, step by step
- Owner: personal account or group; who can publish
- Audience and markets: age band, home country, languages
- Paid acquisition: none / small tests / active
- Strengths: e.g. scripting, building, procedural generation
- Weaknesses: e.g. modeling, animation, marketing
- Unfinished games: name and state
- Preferences: e.g. small scope, fast release, no ads yet
- Report language
```

## Widen, cut, then present (MIT)

The judge panel above picks among three concepts. These rules make the three worth picking from.

1. **Fresh context first.** Concepts need a trend scan from the last 30 days. Without one, run a Trend Scan or at least a short live check of Charts (Recipe 6) for the target genre.
2. **Each generator agent drafts at least 4 candidates privately** before returning its one, combining these axes:
   - **Mechanic**: an emerging or rising loop from the scan, or a proven Roblox loop.
   - **Theme**: readable at icon size, original characters, a seasonal or local twist that still works everywhere.
   - **Social hook**: the verb and payoff from `references/social-scouting.md`, and the moment players clip.
   - **Content lever**: how the 100th stage or item gets made cheaply (generated in Luau, data-driven configs, a kit), and how it's checked.
   - **Monetization hook**: a natural "want" moment (skip, revive, boost) and a reason for a pass.
3. **Cut before scoring.** Drop any candidate that fails a hard gate (`references/concept-eval.md` → Hard gates).
4. **Mix the panel.** The trend fast-follow angle must be a twist on a game rising right now. When the user wants a quick first release, swap one angle for a **smallest possible** concept: shippable in about a week, mostly to run the publish-and-measure loop once.
5. **Different, not three reskins.** The surviving briefs differ in mechanic or in risk.

Add these fields to each brief, after the template's fields:
- **Why now**: the evidence (a rising game, a Charts move, a report), with source and month.
- **Lifecycle stage** (`references/trend-scan.md`) and the estimated window.
- **Keep vs change**: what to keep from the proven reference game, and what to change.
- **Content lever**: how content is generated and checked.
- **Not in the MVP**: the systems left out on purpose.
- **Kill switch**: which metrics and thresholds (with sources) end the test, handed to `references/game-metrics.md` after launch.

Present a one-line-per-concept comparison table first (concept, the 8 scores, the verdict), then the briefs. End with which one to build first and why, and one question: evaluate it in depth, or write its build brief (`references/agent-briefs.md`).

## After

Offer to deep-evaluate the user's favorite (full Concept Evaluator pass with the adversarial skeptic).
