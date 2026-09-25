# Roblox trends knowledge base

The knowledge the `roblox-trends` and `roblox-game-builder` skills reason over: the distilled "how Roblox actually works" for a small/new studio that wants to **analyze Roblox trends and design hit games**.

- **Audience framing:** a tiny/solo/new studio just starting out, low budget, mobile-first.
- **Language:** English (primary).
- **Built:** 2026-06-06, from 6 source videos + deep multi-source web research (28-agent research workflow), then QA-audited and corrected.

---

## How this was built

1. **Studied 6 seed videos** on Roblox trends & hit-game design.
2. **Deep topical research** across 9 domains (discovery algorithm, virality, retention, monetization, trend-spotting, small-studio strategy, first impressions, game design, current 2025–2026 hits).
3. **Synthesized** into 15 cross-referenced knowledge modules in this folder.
4. **QA pass** — an adversarial myth/fact-checker + a completeness critic. Findings and the corrections applied are in `audit-report.md`.

---

## Folder layout

```
knowledge/
├── README.md                  ← you are here
├── 01-roblox-platform-and-discovery.md
├── 02-trend-analysis-framework.md
├── 03-virality-and-blow-up-mechanics.md
├── 04-retention-and-liveops.md
├── 05-monetization-and-economy.md
├── 06-small-studio-playbook.md
├── 07-first-impressions-and-marketing.md
├── 08-current-trends-and-case-studies.md   ← TIME-SENSITIVE, refresh often
├── 09-game-design-and-first-minute.md
├── 10-myths-and-pitfalls.md
├── 11-glossary-and-metrics.md
├── 12-production-and-tooling.md
├── 13-ugc-items-and-limiteds.md
├── 14-safety-moderation-compliance.md
├── 15-analytics-dashboard-guide.md
└── audit-report.md            ← QA findings, corrections applied, open questions
```

---

## The 15 knowledge modules

| # | Module | What it answers |
|---|--------|-----------------|
| 01 | Platform & Discovery | How Roblox surfaces games; the discovery funnel; what the algorithm rewards |
| 02 | **Trend Analysis Framework** | The core asset: a repeatable playbook to spot winning trends *early* |
| 03 | Virality & Blow-Up Mechanics | Why games explode; in-platform + external virality; creator seeding |
| 04 | Retention & LiveOps | The #1 algorithmic lever; D1/D7/D30 targets; events, updates, FOMO |
| 05 | Monetization & Economy | Passes, dev products, Premium Payouts, DevEx, economy design, benchmarks |
| 06 | **Small / Solo Studio Playbook** | End-to-end operating plan: niche, scope, MVP, soft-launch, kill/pivot |
| 07 | First Impressions & Marketing | Icon, thumbnail, title, A/B testing, CTR, creator outreach |
| 08 | Current Trends & Case Studies | What's hot now (2025–2026) + detailed hit case studies *(refresh me)* |
| 09 | Game Design & The First Minute | First 60 seconds, onboarding, mobile-first feel, accessibility |
| 10 | Myths & Pitfalls | Folklore vs. evidence; the mistakes that sink small studios |
| 11 | Glossary & Metrics | Definitions + benchmark ranges for every key metric |
| 12 | Production & Tooling | Studio, genre kits, the prototype→MVP pipeline, performance, soft-shutdown, AI tools |
| 13 | UGC Items & Limiteds | The avatar-marketplace as a trend-sensing radar + light revenue lever |
| 14 | Safety, Moderation & Compliance | Content maturity, moderation, IP, child-safety & FTC/regulatory landscape |
| 15 | Analytics Dashboard Guide | How to actually read the Creator Dashboard and instrument your funnel |

**Start here:** `02-trend-analysis-framework.md` and `06-small-studio-playbook.md` are the spine. `11-glossary-and-metrics.md` is the single source of truth for numbers.

---

## How to use it

- **As an AI agent's context:** the planned `AI-Analyzes-Roblox-Trends` skill loads relevant modules to ground its trend analysis and game-concept recommendations in real platform mechanics rather than generic advice.
- **As a human reference:** read 02 + 06 first, then dip into specific modules as questions arise.

## Important caveats (read before trusting any number)

- **Roblox does not publish exact algorithm weights.** Specific "signal weights" circulating online are folklore. Modules flag inferred vs. official facts.
- **Third-party metrics (CCU, visits) are estimates** and vary by tracker; treat exact figures as directional.
- **Module 08 and parts of 05/12/13/14 are time-sensitive.** The platform changes fast (e.g., the RFY signal set is being reframed in 2026; DevEx tiering lands June 8, 2026). Re-verify before betting real money/time. See `audit-report.md` open questions.
- This is research/strategy material, **not legal advice** (see module 14).

---

## Roadmap

- [x] **Phase 1 — Knowledge base** (this folder)
- [x] **Phase 2 — The `/roblox-trends` agent/skill** that consumes this knowledge (4 capabilities + sub-agent)
- [~] **Phase 3 — Live data (hybrid, partially active):** Trend Scan now verifies every named game with **real Roblox public-API stats** (live CCU/visits/genre/created — no auth). Discovery of *which* games are hot still uses web research; week-over-week **growth** still needs history (a future scheduled-snapshot routine). The `roblox` MCP / Open Cloud are for *your own* game, not competitor data.
