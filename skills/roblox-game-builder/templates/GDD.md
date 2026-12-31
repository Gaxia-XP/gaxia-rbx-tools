# GDD template — one consolidated document, 7 sections

Fill every section. This is ONE document (not a brief + a build schedule + a live-ops doc scattered apart). Ground each claim in `PLUGIN_ROOT/knowledge/` and cite modules `knowledge/NN-…`. **Label every number first-pass.**

---

# <Game Name> — Game Design Document
**<one-line genre/niche> · Mobile-first · <N> players · <Maturity label>**
Version 0.1 (design) · Date <YYYY-MM-DD> · For: a new/solo studio

> **One-liner:** "<the pitch in the player's voice, 1 sentence>"

## Design pillars (3–4)
The ONE differentiator axis stated first, with a durability note ("is this still a moat weeks after launch, or cloned in days?"). Then the co-play / shareability / ship-small-decide-on-data pillars.

## Positioning
Which incumbents you sit beside, and the single axis you differ on (never a 1:1 clone — throttling + IP risk, `knowledge/02`/`14`).

## 1. Core Systems & Mechanics
- **The core loop**, broken into timed beats (each instrumented as a funnel step); first reward inside ~60s (`knowledge/09`).
- **The central mechanic** that carries the design intent (and that the `CoreMechanic` sheet will tune). State its first-pass constants in a table marked "starting values to playtest."
- **First 60 seconds / FTUE** (mobile-first: joystick + thumb-zone buttons, 44pt+ targets, action ~10s, reward ~60s). Tested on a real low-end Android.
- **Fail/respawn** kept cheap and non-punishing (protect qPTR).
- **Systems and their library**: one line per system with the Gaxia package that does it (`gaxia-packages` skill, `playbooks/api/INDEX.md`), or "not in Gaxia" and which half would go into it. Mandatory: whoever builds from this document installs Gaxia Packages first.

## 2. Progression, Content & Meta  ← REQUIRED, first-class (do NOT scatter this elsewhere)
Return rate beats session length (`knowledge/04`). Specify: the earn→spend→return loop; unlock pacing (front-loaded, tapered) with a **progression ladder** that changes the loop past D7; daily login / streak; collection/rank long-tail. Every number a first-pass sample.

## 3. Economy & Monetization
Free core; sell cosmetics + convenience, never power. Faucets vs sinks paced so net flow stays inside the model's BALANCED band (within ~±10% of faucet, per `balancing.xlsx`) — write the prose to **match that verdict**, not a bare "net ≈ 0" the model contradicts (`knowledge/05`). One flagship offer (e.g. a 2× pass), an offer ladder, rewarded video as the non-payer lever, ethical guardrails (no gacha/P2W for minors, `knowledge/14`). **All prices/payouts/ARPDAU are directional first-pass estimates routed through `balancing.xlsx` — not stated as facts here.**

## 4. Live-Ops — first 90 days
On Roblox live-ops *is* marketing (`knowledge/04`/`knowledge/08`). A drop every 2–4 weeks; stockpile content + a community BEFORE the spike; a week-by-week calendar with a KPI checkpoint per week.

## 5. Production, Tech & Timeline
paper → grey-box → MVP (`knowledge/12`/`knowledge/06`). MVP scope + an explicit CUT LIST; round-based kit + Gaxia Packages (the framework of every game built with this plugin); server-authoritative for anything touching reward/safety; `StreamingEnabled`; soft-shutdown teleport updating; low-end-Android perf budget; milestone timeline with the **fun-gate as Week-1 gate**; team roles + rev-share.

## 6. Go-to-Market & User Acquisition
Discovery funnel (Impressions → qPTR → retention → co-play, `knowledge/01`); store-page spec (icon designed at 150px, 3–5 genuinely different thumbnails, title, description, tags); creator-seeding plan with trackable codes; the built-in shareable "money shot"; soft-launch → scale sequence. Mark vendor case-study numbers as illustrative/estimates.

## 7. Success Metrics & Kill Criteria  ← pre-committed, 3-tier
- North-star: **organic** D1/D7 vs the genre Similar-Experiences set (the only honest PMF signal).
- Gate to even see data: 10+ DAU AND 10+ play-hours for 7 consecutive days.
- **SCALE / REFINE / KILL** as three explicit numeric tiers (e.g. SCALE if organic D1 ≥ 30% & D7 ≥ 8%; REFINE if one fixable leak; KILL/PIVOT if organic D1 stays < ~25% after 2 cycles). Reconcile the threshold numbers so they don't contradict elsewhere. Translate thresholds to raw player counts. *Write this down before launch (`knowledge/10`).*

## Appendix
**Estimates ledger** — list every borrowed/case-study figure ONCE here with source + hedge (e.g. friend-retention ~3–5× = correlational, `knowledge/04`; "+X% qPTR from N thumbnails" = estimate; a hit's CCU = real-API/tracker, as-of date; CPA $ = vendor-reported). Reference this ledger elsewhere instead of re-hedging each figure inline every time it appears.
Balancing note (all numbers reconcile in `balancing.xlsx`); open questions / honest unknowns (tone unproven until the fun-gate; ARPDAU = analyst-band estimate; algorithm weights unpublished; genre heat time-sensitive — re-run a Trend Scan before committing).
