# Reading Your Creator Dashboard — An Operational Guide

**Why this matters:** The Creator Dashboard (create.roblox.com) is the only place you see the real numbers the discovery algorithm reads — and most of the other modules in this knowledge base tell you to "watch the Home Recommendations tab" or "split retention by acquisition source" without ever explaining how. This module is the walkthrough: which tab answers which question, how fast each signal updates, how to instrument your own funnel, and a weekly routine that ties the dashboard back to the levers that actually move discovery (qPTR, organic D1/D7, session length).

## The analytics-unlock gate: what you can and can't see before it

Analytics are **gated**. Your experience must hit **10+ DAU AND 10+ play-hours, each for 7 consecutive days**, before the full analytics suite unlocks. Until then you are nearly flying blind.

- **Before the gate:** you can still see basic visit counts, your impression/play numbers in a limited form, like/dislike ratio, and Game Pass/Developer Product sales. You do **not** get the retention curves, session-length distributions, acquisition-source splits, or benchmark sets.
- **Practical consequence:** for a brand-new game, the first job is simply to *reach the gate* — get ~10 real concurrent-ish players returning across a week. A handful of friends and one small ad burst can clear it. Until you do, judge the game by watching real players (see "the 60-second method" below), not by numbers you don't have.
- The threshold for what counts as a "qualified play" feeding qPTR is **not published** — treat qPTR as directional, not a precise count.

## The tabs: which one answers which question

Think of the dashboard as one tab per funnel stage. Read them in funnel order — a number downstream is meaningless if an upstream stage is broken.

| Tab | What it answers | What to do with it |
|---|---|---|
| **Engagement** | Are players staying? DAU, sessions/user, average **session length**, playtime distribution | If avg session sits at 0–3 min, the loop is unproven — fix the loop before anything else. Push toward the 7–9 min "good" band and beyond. |
| **Acquisition / Home Recommendations** | *Where* is traffic coming from, and which funnel stage is the bottleneck? Impressions → qPTR → plays, split by surface (RFY, Search, Up-and-Coming, ads) | Find the single weakest link. Low impressions = a reach problem; high impressions but low qPTR = a thumbnail/first-60s problem; good qPTR but low retention = a loop problem. Fix that one. |
| **Retention** | Do players come back? D1/D7/D30 curves, **split by acquisition source**, with a "similar experiences" benchmark-set selector | Read your **organic** D1/D7 against your genre's benchmark set — this is your true PMF signal (see below). |
| **Monetization** | Are players paying, and how much? ARPDAU, ARPPU, payer conversion, top-selling passes/products | Low conversion with healthy retention = a pricing/offer problem, not a traffic problem. Feed this into the Price Optimization experiment (below). |
| **Economy** | Is your in-game currency balanced? Source/sink events — where Robux and soft currency enter and leave | Watch for runaway inflation (sources >> sinks make currency worthless) or starvation (sinks >> sources frustrates players). |
| **Performance** | Is the game technically killing retention on low-end devices? Crash rate, FPS, server memory/CPU, errors | ~80% of players are on mobile, often low-end Android. A crash/FPS spike after an update is a silent D1 killer — check this every release. |

### Why the acquisition-source retention split is the real PMF signal

This is the single most important thing the dashboard tells you. RFY discovery **deliberately discounts engagement from ad-, friend-, search-, and social-acquired users** — only *organic* recommended plays count toward ranking. So:

- A game with great-looking *blended* D1 propped up by one viral TikTok or an ad burst can be a **mirage** — those cohorts don't earn you algorithmic distribution.
- **Organic Home-Recommendations D1/D7 is the true product-market-fit signal.** If organic retention is strong, the algorithm has a reason to feed you more impressions. If only your paid/social cohorts retain, you have a fad, not a fit — kill or pivot.
- Always read retention against the **"similar experiences" benchmark set**, not the platform median. The benchmark model needs ~50 similar experiences with large playtime overlap; if it can't find them it falls back to genre-level benchmarks. Comparing an obby to a simulator's numbers is misleading.

## Signal refresh timing: don't overreact to noise

The dashboard mixes fast and slow signals. Knowing which is which stops you from chasing noise.

- **Faster signals (~24–48h):** DAU, session counts, impressions, sales, crash spikes. Useful for catching a broken update *today*.
- **Slower windows (~7-day rolling):** the RFY ranking signals are computed over a **7-day window**, and retention curves (especially D7/D30) need time to mature by definition. qPTR and benchmark comparisons also need several days to stabilize.
- **Rule of thumb:** after you ship a change, allow **~1–2 weeks** for the algorithm to register it and for clean numbers to form. Judging a thumbnail or loop tweak after one day is reading noise. (Exact refresh cadences are approximate and Roblox-side; treat these as guidance, not guarantees.)

## Instrumenting your own FTUE Player Funnel

The built-in tabs tell you *that* players leave; a custom funnel tells you *where*. Log a step event at each onboarding beat:

```
spawn → first move → first reward → tutorial complete
```

- **The rule: fix the biggest drop-off first.** If 40% vanish between "spawn" and "first move," no amount of new endgame content matters — they never reach it. Work the largest leak, re-measure, repeat.
- Pair each step with the Engagement tab's **first-session retention** view (minutes-after-join survival) as your D1 early-warning system.

### Quantitative funnel + the qualitative 60-second method

Numbers tell you *where* the drop is, not *why*. Pair the funnel with the cheapest research method there is: **record and watch a brand-new player's first 60 seconds.**

- The canonical case is **Mythical Mining**, stuck at **~23% D1** and losing ~30% of players in the first minute. The funnel said "first-minute drop"; *watching* a tester diagnosed the actual cause — **UI clutter and tiny tap targets** (one tester needed ~10 seconds just to find a clickable element). The fix was removing clutter and enlarging targets, **not adding content**. A funnel chart alone would never have told you that.
- Do this every major update: hand the build to someone who has never seen it, record their screen, and watch silently. The biggest wins are almost always things you stopped seeing.

## Native A/B experiments: read them honestly

Roblox ships built-in experiment tools, but they don't all behave like clean A/B tests.

- **Price Optimization** suggests prices that maximize revenue for passes/products. Reported **median +4% earnings lift** — a real, low-effort gain. Use it, then sanity-check against what comparable genre games charge.
- **Thumbnail Personalization** is a **multi-armed bandit, not a clean per-variant A/B test.** It starts impressions split evenly, then every hour routes more impressions to the higher-qPTR thumbnails for the cohorts that respond to them. The catch: **you cannot read clean per-variant stats** — it optimizes for you but won't hand you a tidy "variant B beat variant A by X%" table. Run 2–5 genuinely different active thumbnails and trust the routing; don't expect a controlled-experiment readout.
- **Icons** still have no native A/B test — test them sequentially (change one variable, hold 3–7 days, compare visit/impression ratio) using the dashboard's impression numbers.

## The weekly review routine (in order)

Read the dashboard from the **top of the funnel down**, because fixing a downstream metric is wasted if an upstream one is the real bottleneck:

1. **Performance** — any crash/FPS regression since the last update? (A broken release poisons every other number — check this first.)
2. **Acquisition / Home Recommendations** — impressions trend, then **qPTR**. Is the bottleneck reach, the click (thumbnail/first-60s), or downstream?
3. **Engagement** — DAU and **session length**. Is the loop holding players past the 7–9 min "good" band?
4. **Retention** — **organic** D1/D7 vs your genre benchmark set. This is the PMF read.
5. **Monetization & Economy** — conversion, ARPPU, and currency source/sink balance.
6. **Your FTUE funnel** — where is the biggest drop-off this week, and did last week's fix move it?

> **A correlation warning to keep in mind:** the "hits emerge at ~19+ min session length" pattern is **correlational** — good loops *happen* to produce long sessions, but you cannot force the metric up by padding with grind walls or forced waits. Long sessions are a symptom of fun, not a lever you pull directly. Optimize the loop; let session length follow.

## Actionable Checklist

- [ ] Confirm you've cleared the **10+ DAU and 10+ play-hours for 7 consecutive days** gate; if not, your first goal is reaching it, not optimizing.
- [ ] Each week, read the dashboard **top-down**: Performance → Acquisition/qPTR → Engagement → Retention → Monetization/Economy.
- [ ] On the Retention tab, always **split by acquisition source** and judge against your **"similar experiences" benchmark set** — organic D1/D7 is the true PMF signal.
- [ ] Treat fast signals (DAU, crashes) as same-day; give 7-day windows and retention curves **~1–2 weeks** before judging a change.
- [ ] Instrument a **spawn → first move → first reward → tutorial complete** funnel and fix the **single biggest drop-off** first.
- [ ] Once per major update, **record and watch a brand-new player's first 60 seconds** — diagnose *why*, not just *where* (remember Mythical Mining).
- [ ] Run **Price Optimization** (≈+4% median) and 2–5 active thumbnails for **Thumbnail Personalization** — but don't expect clean per-variant stats from the bandit.
- [ ] Check the **Performance** tab on a low-end-Android basis every release (crashes/FPS/memory).
- [ ] Don't chase session length directly — fix the loop and let it rise as a symptom.

## Sources

- Roblox DevForum — Boost Your Discovery with the Improved Recommended For You Algorithm and Analytics for Creators (six RFY signals, Home Recommendations tab): https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- Roblox DevForum — Analytics: Recommendations Qualified Play-Through Rate and Similar Experiences Benchmarks: https://devforum.roblox.com/t/analytics-recommendations-qualified-play-through-rate-and-similar-experiences-benchmarks/3075185
- Roblox DevForum — Analytics: View Retention by Acquisition Source and Select Your Benchmark Set: https://devforum.roblox.com/t/analytics-view-retention-by-acquisition-source-and-select-your-benchmark-set/4010157
- Roblox DevForum — Analytics: New User First Session Retention & New/Returning Users: https://devforum.roblox.com/t/analytics-new-user-first-session-retention-new-and-returning-users/2890832
- Roblox DevForum — Analytics: Optimize Low-End Android Crash Rates, Server Memory and CPU Performance: https://devforum.roblox.com/t/analytics-optimize-low-end-android-crash-rates-server-memory-and-cpu-performance/3145364
- Roblox DevForum — Live Now: Personalize Your Thumbnails to Attract More Users (Thumbnail Personalization = multi-armed bandit): https://devforum.roblox.com/t/live-now-personalize-your-thumbnails-to-attract-more-users/3257233
- Roblox DevForum — Mythical Mining 23% D1 onboarding case (first-minute UI/tap-target diagnosis): https://devforum.roblox.com/t/my-day-1-retention-is-awful-23-losing-half-my-players-in-under-2-minutes-what-am-i-doing-wrong-with-onboarding/4186434
- Roblox Creator Docs — Analytics essentials (KPI categories, qualified play, A/B experiments): https://create.roblox.com/docs/production/game-design/analytics-essentials
- Roblox Creator Docs — Retention (D1/D7/D30 definitions + per-metric guidance): https://create.roblox.com/docs/production/analytics/retention
- RoWatcher — What the Roblox Algorithm Actually Rewards in 2026 (Not CCU): https://rowatcher.com/news/what-the-roblox-algorithm-actually-rewards-in-2026-not-ccu
- The 2025 Roblox Benchmark Report (GameAnalytics) — session-length / retention percentiles: https://www.gameanalytics.com/reports/2025-roblox-report
