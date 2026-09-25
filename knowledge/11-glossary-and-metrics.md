# Glossary & Key Metrics

**Why this matters:** On Roblox, decisions are won or lost on a handful of numbers — the discovery algorithm reads per-user engagement signals, not raw player counts, so a tiny studio that knows exactly which metric is its bottleneck can fix the right thing instead of guessing. This module is the shared vocabulary for the rest of the knowledge base: every term and benchmark here is what you'll actually read in your Creator Dashboard, in RoMonitor/RoLearn, or in analyst reports. Treat the benchmark ranges as directional triage tools, and note clearly where a "rule" is official Roblox data versus community folklore.

## How the metrics connect

The discovery funnel is a chain, and each metric gates the next step:

**Impressions → qPTR (click + non-bounce) → Retention (D1/D7/D30) + Session length → Co-Play & Spend.**

Thumbnails/icons gate the first conversion; the core loop and onboarding gate everything after. The 2025 "Recommended For You" (RFY) algorithm ranks on **per-user averages over a 7-day window**, not totals — so a small, highly-engaged game is not structurally disadvantaged versus a giant one. Fix the earliest broken link first.

## Quick-reference metrics table

| Metric | What it means | Healthy / benchmark range | Where you see it |
|---|---|---|---|
| **CCU** (Concurrent Users) | Live players in your game right now | Vanity at small scale; ~1M is the "mainstream breakout" line. Records: Grow a Garden ~21–22M, Steal a Brainrot ~25.4M | RoMonitor, RTrack, RoLearn, Charts |
| **DAU / MAU** | Daily / Monthly active users | Platform: ~111–151M DAU (2025); **track week-over-week CCU growth rate, not absolute** | Creator Dashboard; trackers (platform-level) |
| **DAU/MAU stickiness** | DAU ÷ MAU; habit strength | Platform ~21%; higher = stickier | Analyst reports (Backlinko) |
| **D1 retention** | % of new players who return next day | Good ~20% · Great ~30% · Elite ~40%+ (genre-strong games) | Creator Dashboard → Retention |
| **D7 retention** | % returning on day 7 | Good ~8% · Great ~15% · Excellent ~20%+ | Creator Dashboard |
| **D30 retention** | % returning on day 30 | Good ~3% · Great ~7% · Excellent ~10%+ | Creator Dashboard |
| **Avg session length** | Minutes per session | 0–3 min = loop unproven; 7–9 min good; 9–15 excellent; **hits emerge at ~19+ min** | Creator Dashboard → Engagement |
| **qPTR** (Qualified Play-Through Rate) | Qualified plays ÷ impressions (non-bounce) | The impressions→plays gate; raise via thumbnails + first 60s. No official "good" number | Dashboard → Acquisition; Home Recs tab |
| **CTR** (icon/thumbnail click rate) | % of impressions that click | No official organic benchmark; paid-ad refs ~0.2–1.3% (directional only) | Dashboard; Thumbnail Personalization |
| **Playthrough rate** | Loosely, qualified plays per impression (≈ qPTR) | See qPTR | Dashboard |
| **ARPDAU** | Avg revenue per DAU (in Robux) | ~0.5 weak · ~2 solid · 8+ top-tier (community, directional) | Dashboard → Monetization; trackers |
| **ARPPU** | Avg revenue per *paying* user | Rises 4–6x in 19+ min-session games vs short-session | Dashboard → Monetization |
| **Payer conversion** | % of players who pay | Typically low single digits; ~1.4% sits ~70–85th percentile | Dashboard → Monetization |
| **K-factor** | Viral coefficient (invites→new players) | Borrowed startup term; **not an official Roblox metric** — closest proxy is Co-Play Days | Estimated only (folklore) |

## Discovery-algorithm signals (the six RFY signals)

Roblox names these but says **no single one dominates** — they act collectively to optimize long-term retention. All are per-user, 7-day:

- **Qualified Play-Through Rate (qPTR)** — impressions→intentional plays; an anti-clickbait gate (launched Jul 2024).
- **7-Day Playtime per User** — **capped at 60 min/day per user**, so marathon-grind games can't dominate.
- **7-Day Play Days per User** — how many distinct days a user returns (rewards return frequency).
- **7-Day Spend Days per User** — frequency of spending.
- **7-Day Robux Spent per User** — depth of spending.
- **7-Day Intentional Co-Play Days per User** — the newest, most-emphasized signal: joining via invite, a friend's session, or a private/reserved server (not random matchmaking).

> **Evolving — as of the Dec 2025 rollout** Roblox named these six per-user signals. In **April 2026** Roblox announced it is testing additional/reframed signals (around return *frequency* and engagement *depth* across multiple timespans, from first-minutes to monthly), so treat the exact set of six as a snapshot, not a permanent fact.

**Practical read (analyst consensus):** return rate beats session length. Target **~1.5+ sessions per user per day** and a completable **~10–15 min core loop** with an explicit re-entry hook. A 90-min single-session player can look algorithmically similar to a churned one.

## Glossary of dev & business terms

- **Core loop** — the 30-second-to-few-minute repeatable cycle (act → reward → upgrade → repeat). Reverse-engineer the loop of winners, not their art.
- **FTUE** (First-Time User Experience) — onboarding. Aim for action in ~10s, first reward in ~60s; most churn happens in the first 2 minutes.
- **Juice / game feel** — immediate sensory feedback (particles, screen shake, SFX, number pops). Cheap polish that makes a simple loop addictive.
- **LiveOps** — ongoing events, restocks, and updates. Roblox recommends small updates every **2–4 weeks**, major features every **2–3 months**.
- **Qualified play** — "intentional engagement, not accidental clicks or quick bounces." Exact time/engagement threshold is **not published**.
- **Up-and-Coming** — the Home sort that rewards growth velocity vs a game's *own* baseline; the genuine cold-start path for new games.
- **RFY** (Recommended For You) — the dominant Home surface; ~90% of traffic starts on Home.
- **DevEx** (Developer Exchange) — cashing Earned Robux to USD at **$0.0038/Robux** (since Sept 2025; was $0.0035), **30,000 Robux minimum** to cash out. As of June 8, 2026 a ~42% higher qualifying rate applies to spend from age-checked US 18+ players in eligible games, so $0.0038 is a floor.
- **Marketplace Fee** — Roblox keeps **30%**; you keep **70%** in Robux. Net of fee + DevEx, ~100 Robux of gross spend ≈ **$0.27** to the developer.
- **Creator Rewards** — replaced Engagement-Based Payouts (Jul 2025): **5 Robux** per Active Spender who plays 10+ min as one of their first 3 experiences that day, plus a **35% share** of a new/reactivated user's first $100 spent platform-wide.
- **Game Pass** — one-time permanent unlock. **Developer Product** — repeatable consumable (currency, boosts, pulls); ~95% of Robux spend comes from repeat spenders.
- **Studs style / brainrot** — 2025 trending visual aesthetic and meme-genre wave.
- **Active Spender** — spent ≥$9.99 on Roblox in the last 60 days.
- **Reactivated / lapsed user** — inactive 60+ consecutive days.
- **Soft shutdown** — updating via teleports rather than a full server shutdown, so CCU never reads as crashing to zero.

## Where benchmarks come from (and where to distrust them)

| Source type | Trust level | Example |
|---|---|---|
| Roblox official (DevForum, create docs) | High | Six RFY signals; 60-min/day cap; DevEx/fee rates; cadence guidance |
| Roblox session-length benchmark data | High (gated report) | "Hits emerge at ~19+ min"; D1 ~4% (0–3 min) to ~24% (25+ min) |
| Analyst/community "good/great/excellent" bars | Directional only | D1 20/30/40%; these describe *successful* games, not population medians (median D7 is ~1–3%) |
| Vendor case studies (seeding ROI, $3.20 CPA) | Treat as marketing | Not independently audited |
| "K-factor," fixed signal weights, "40–50% of visits from creators" | Folklore | Not published by Roblox |

## Actionable checklist

- [ ] Identify your single funnel bottleneck (impressions, qPTR, retention, or co-play) using the **Home Recommendations** analytics tab — fix that one first.
- [ ] Track **week-over-week CCU growth rate** and genre saturation, not absolute CCU, when picking what to build.
- [ ] Instrument **D1/D7/D30, avg session length, qPTR, and payer conversion** from launch; benchmark against your *genre's* percentiles, not the platform average.
- [ ] Watch **retention split by acquisition source** — strong *organic* D1/D7 is the real product-market-fit signal (the algorithm ignores ad/friend/search/social-acquired engagement in ranking).
- [ ] Aim for **~1.5+ sessions/user/day** and a **10–15 min** completable core loop with a visible re-entry hook.
- [ ] Build explicit **co-play** hooks (invites, friend-join, private servers) — it feeds a ranking signal *and* lifts retention 3–5x.
- [ ] Don't quote folklore as fact: flag any "weight," "K-factor," or seeding-ROI number as an estimate.

## Sources

- Roblox DevForum — Boost Your Discovery with the Improved Recommended For You Algorithm (six RFY signals): https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- Roblox DevForum — qPTR & Similar Experiences Benchmarks: https://devforum.roblox.com/t/analytics-recommendations-qualified-play-through-rate-and-similar-experiences-benchmarks/3075185
- Roblox DevForum — View retention by acquisition source: https://devforum.roblox.com/t/analytics-view-retention-by-acquisition-source-and-select-your-benchmark-set/4010157
- Roblox Creator Docs — Retention (D1/D7/D30 definitions): https://create.roblox.com/docs/production/analytics/retention
- The 2025 Roblox Benchmark Report (GameAnalytics): https://www.gameanalytics.com/reports/2025-roblox-report
- RoWatcher — What the Roblox Algorithm Actually Rewards in 2026 (Not CCU): https://rowatcher.com/news/what-the-roblox-algorithm-actually-rewards-in-2026-not-ccu
- BLOXG — Roblox Player Retention Strategies (good/great/excellent bars): https://bloxg.com/guides/roblox-player-retention
- Roblox Creator Rewards docs: https://create.roblox.com/docs/creator-rewards
- Roblox Marketplace Fees & Commissions: https://create.roblox.com/docs/marketplace/marketplace-fees-and-commissions
- Roblox Developer Exchange Help (DevEx rate): https://en.help.roblox.com/hc/en-us/articles/13061189551124-Developer-Exchange-Help-and-Information-Page
- Naavik — The State of UGC Games (2026): https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
