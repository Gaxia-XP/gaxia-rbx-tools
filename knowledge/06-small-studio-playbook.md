# The Small / Solo Studio Playbook

**Why this matters.** Roblox is an extreme power-law market: in 2025 it paid out $1B+ to creators, yet the *median* paid developer earned roughly **$1,440/year** and most earned literally $0 (never hitting the 30,000-Robux / ~$114 cash-out floor). For a tiny team the winning move is not a magnum opus — it's taking many cheap, fast, trend-aware shots, reading live metrics ruthlessly, and pouring effort only into the one that catches. This is the "what do I actually do Monday morning" doc.

---

## 1. The mindset: plan for the power law

Internalize three uncomfortable truths before you build anything:

- **Most of your games will fail.** Experienced devs openly say having "a few dozen failed games" before a hit is normal. Treat each release as a cheap experiment, not your identity.
- **The hard problem is distribution, not creation.** Over 90% of platform traffic starts on the Home page, which serves ~10.5B impressions/day. An unproven game with no playerbase essentially *cannot* be cold-recommended. You must manufacture initial traction yourself.
- **Speed beats polish.** Many casual hits are built in a week or less. *Grow a Garden* was prototyped in ~3 days by a 16-year-old; *Steal a Brainrot* in ~4 months. Spending 3 months polishing one idea means the trend can die before you ship.

> **Debated / honest caveat:** The 2025 megahits (Grow a Garden at ~22M CCU, Steal a Brainrot at ~25.4M CCU, some trackers up to 25.8M) are extreme, once-in-a-cycle outliers — and Grow a Garden only scaled after acquisition by a live-ops studio (Splitting Point). They prove the *model* exists; they are **not** a typical or repeatable outcome. Survivorship bias is heavy in this space.

---

## 2. Niche selection: clone-and-improve, don't invent

For a *first* hit, original IP carries discovery and validation risk you can't absorb. The reliable path is **fast-follow a proven, currently-rising loop** and out-execute on one axis.

| Decision | Recommendation for a tiny studio |
|---|---|
| Original IP vs clone-and-improve | **Clone-and-improve.** "Fish where the fish are, not by digging your own ponds" (Gamefam). Save original IP for after you've shipped 1–2 proven-genre games. |
| Where to find the niche | A genre with **proven demand but low saturation** — high CCU-per-game, few titles. Watch *week-over-week CCU change*, not absolute CCU. |
| How to differentiate | Exactly **one** clear axis: free vs paid, a fresh theme/IP skin, a twist mechanic, or better mobile onboarding. (E.R.P.O. cloned Steam's R.E.P.O. and won simply by being free vs $9.99 → 52M visits.) |
| What to avoid | Saturated, mature lanes (classic collect-upgrade simulators, generic anime "a dime a dozen") and **late 1:1 clones** — the algorithm rewards retention, which copy-paste lacks. |

**Hot lanes (2025–26):** tycoon / "Steal a X" / idle hybrids, RNG/luck-rolling (Sol's RNG), anime fighting/sports-gacha (Blue Lock Rivals, Blade Ball), co-op survival-horror (99 Nights — cheap for small teams, relies on pacing/audio over systems), social hangout/roleplay (Brookhaven), fashion/self-expression (Dress to Impress — underserved tween/teen-girl audience). The **18+ cohort grew ~50% YoY and monetizes ~40% higher** — an underserved aging-up opportunity.

> **Risk note:** Pure clones now carry real legal risk — Spyder Games (Steal a Brainrot) filed 4+ lawsuits since Nov 2025 against imitators. Differentiate; don't replicate.

---

## 3. Trend-spotting: enter while the wave is forming

By the time a theme dominates the front page, the window has closed. Watch a **three-tier signal stack** in order:

1. **Leading (off-platform):** TikTok/YouTube meme velocity, Steam breakout hits to port, and **Roblox in-app search volume** — the earliest tell. (Players searched *Squid Game* before the season aired; Grow a Garden and Steal a Brainrot hit top-3 most-searched before mainstream awareness.)
2. **Momentum (platform):** Use **Rotrends / RoMonitor / RTrack** to sort by *CCU growth rate*, not raw size. The textbook early target: an experience **under ~60–90 days old** with a **steep CCU slope** in a low-saturation genre.
3. **Validation (your dashboard):** qualified play-through rate (qPTR) and retention **split by acquisition source** — strong *organic* D1/D7 is the only real product-market-fit signal; numbers propped up by one viral video are a fad mirage.

**The clone window is short** — Steal a Brainrot reached cultural saturation in ~7 weeks. Decide in **days, not weeks**, and ship a differentiated fast-follow within roughly two weeks of a breakout.

---

## 4. Scoping the MVP: the simplest playable core loop

Roblox's own docs define the MVP by **scope**: build "the simplest version of your core gameplay loop" and deliberately cut every system not integral to it.

- **Pitch in one sentence.** If a 12-year-old can't understand it and immediately want to play, change the *idea*, not the art.
- **Paper-prototype rules/UX in minutes** (dice, cardboard); use Studio prototyping only for technical or reusable pieces. Surface design flaws in pre-production, not month three.
- **Grey-box the loop and validate fun before touching assets.** A satisfying 30-second-to-5-minute loop beats polished graphics every time.
- **Build it in weeks, not months.** Reuse code/templates (simulator/tycoon kits) so each new game ships faster than the last.

---

## 5. Win the first 60 seconds (and design for mobile)

~80% of players are on mobile; 56% are 16 or under; most churn happens in the **first 2 minutes**. D1 retention is the master metric because the algorithm uses it to decide who gets surfaced.

- **Action in ~10s, first reward in ~60s.** Cut tutorials; teach contextually and just-in-time. Set early XP thresholds extremely low so the first level-up fires inside the first minute.
- **"Juice" every action** — particles, screen shake, SFX, floating numbers, tweens. Cheap to build, and it's the difference between a flat loop and an addictive one.
- **Design mobile-first:** 44pt minimum touch targets, thumb-zone-aware layout, fixed text size 14–18 (not TextScaled), forgiving proximity-based interactions, and smooth performance on low-end Android.
- **Build in a "TikTokable" money shot** — a 15-second clip-able moment (theft reaction, absurd pose, co-op disaster) that works without explanation. This is a *product feature*, not marketing afterthought.

---

## 6. Soft-launch and read live metrics against benchmarks

Judge against your genre's in-Studio percentile band, not vibes. Reference points:

| Metric | Weak | Solid | Strong/Elite |
|---|---|---|---|
| **D1 retention** | <10% (often 2–5%) | ~20%+ | 30%+ / 40%+ elite |
| **D7 retention** | <3% | ~8% | 15–20%+ |
| **Avg session length** | 0–3 min | 7–12 min | 19+ min ("hits emerge at 19+") |
| **Payer conversion** | <0.5% | ~1.4% | (~85th percentile) |
| **qPTR** | — | watch as your impressions→plays gate | — |

> Retention varies sharply by genre — RPG/sim/tycoon retain far better than obbies. Compare to *similar experiences*, and use **retention by acquisition source** (organic vs ads/social) to know if you have real demand.

---

## 7. Kill / pivot / scale criteria — decide *before* launch

Pre-commit thresholds so attachment doesn't burn your time and ad money:

- **KILL or PIVOT** if D1 retention and session length sit well below your genre's 50th percentile *after* you've fixed obvious onboarding issues. The core loop is the problem — **never add content to a loop nobody returns to.** Pivot the hook or move to the next bet.
- **SCALE** if retention clears benchmark *and* you see any organic / co-play growth. That's the signal to pour in live-ops. (Grow a Garden was only ~1,000 CCU before live-ops scaled it.)

---

## 8. Live-ops, discovery & monetization (the multiplier)

**Live-ops separates a spike from a hit.** Plan an update cadence as part of the product: small updates every **2–4 weeks**, major features every **2–3 months**; sustained hits run weekly/bi-weekly. Stockpile 2–3 months of content and stand up a Discord *before* the spike, not during it.

**Feed the algorithm's signals.** The 2025 "Recommended For You" ranks on six per-user 7-day signals — qPTR, playtime (capped 60 min/day), play days, spend days, Robux spent, and the headline **Intentional Co-Play Days**. Build explicit friend mechanics (invite rewards, party/co-op, easy private servers) — social games out-discover solo ones *and* players with friends retain 3–5×.

**Manufacture launch traction** off-platform (coordinate 3+ creators in a tight window) plus steady — never spiky — Ads Manager spend (~$0.007–$0.011 CPP). Spiky low-retention ad traffic makes the algorithm *stop* recommending you.

**Monetize after investment, never gate the core fun.** Ship lean: a **2× multiplier game pass** (the highest-converting, lowest-effort offer across genres), plus 1–2 repeatable Developer Products (currency/boosts — ~95% of spend is repeat spenders). **Avoid pay-to-win** — it killed Fisch, which collapsed from 1M CCU to ~10K until P2W was removed. Net math: ~100 Robux gross → ~70 kept → ~$0.27 after DevEx.

---

## 9. Budget, roles & outsourcing

Top-1,000 games run ~$100K–$500K/yr — out of reach for a tiny studio. Bootstrap instead:

- **Pay collaborators in revenue-share %** via Roblox Group splits (no upfront cash) — get written agreements and verify asset/IP rights.
- **Outsource discrete assets cheaply:** ~$20–70/hr (LatAm/SEA) or low-cost Fiverr gigs; keep core-loop scripting and live-ops decisions in-house.
- **Minimum effective roles:** a scripter/systems owner, a builder/3D-UI artist, and a community/live-ops/marketing lead (the founder usually wears two hats).

---

## Actionable checklist

- [ ] Build a daily 15-min signal scan: TikTok/meme velocity, Roblox in-app search, Steam top-played, + RoMonitor/RTrack sorted by **CCU growth rate**.
- [ ] Pick a genre with **proven demand + low saturation**; identify the rising breakout (age <60–90 days, steep CCU slope) to fast-follow.
- [ ] Differentiate on exactly **one** axis (free, theme, twist mechanic, mobile UX). Never 1:1 clone.
- [ ] Write the one-sentence pitch and storyboard the icon + first 10 seconds *before* writing code.
- [ ] Paper-prototype, then grey-box the core loop; validate fun before assets. Ship the MVP in **weeks**.
- [ ] Engineer the first 60s: action in ~10s, first reward in ~60s, juice every action, mobile-first UI.
- [ ] Upload 3–5 genuinely different thumbnails (triggers Thumbnail Personalization), keyword-first title, strong first description sentence, single best-fit genre.
- [ ] Soft-launch; read D1/D7, qPTR, session length, payer conversion vs genre benchmark — split by acquisition source.
- [ ] Apply pre-set **kill/pivot/scale** thresholds. Don't add content to a loop players won't return to.
- [ ] If it clears benchmark: pour in live-ops (weekly+ updates, events, co-play hooks), seed creators, run steady ads.
- [ ] Ship lean monetization (2× pass + repeatable dev products); never paywall the core loop; no pay-to-win.
- [ ] If it fails: post-mortem with analytics, reuse the code, and ship the **next** bet (~quarterly cadence).

---

## Sources

- https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
- https://endsights.com/roblox-creator-economy
- https://github.com/Roblox/creator-docs/blob/main/content/en-us/production/game-design/prototyping.md
- https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- https://devforum.roblox.com/t/analytics-view-retention-by-acquisition-source-and-select-your-benchmark-set/4010157
- https://create.roblox.com/docs/production/analytics/retention
- https://create.roblox.com/docs/production/game-design/content-updates
- https://www.gameanalytics.com/reports/2025-roblox-report
- https://rowatcher.com/news/one-year-on-the-charts-what-really-happens-after-a-roblox-game-goes-viral
- https://en.wikipedia.org/wiki/Grow_a_Garden
- https://en.wikipedia.org/wiki/Steal_a_Brainrot
- https://www.maxpowergaming.co/post/the-copycat-effect-how-r-e-p-o-became-a-viral-hit-on-roblox
- https://create.roblox.com/docs/production/monetization
- https://devforum.roblox.com/t/design-mobile-first/3029532
- https://about.roblox.com/newsroom/2025/12/roblox-replay-decoded-search-style
