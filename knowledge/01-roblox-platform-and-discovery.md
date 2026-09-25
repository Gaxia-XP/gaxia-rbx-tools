# The Roblox Platform & Discovery Engine

**Why this matters:** On Roblox, over 90% of all traffic begins on the Home page, and the recommendation algorithm — not marketing — decides which games get seen. For a small studio with no audience and no budget, understanding exactly what the algorithm rewards (and what it ignores) is the difference between a game that compounds into millions of plays and one that never escapes single-digit concurrency. This module maps the discovery funnel and shows why retention and re-engagement are the master levers you must optimize first.

## The funnel: how a player reaches your game

Every Roblox play flows through the same pipeline. Each stage gates the next, so a weakness at any step caps everything downstream:

```
Impressions → CTR / qPTR → Qualified Plays → Playtime & Retention → Re-engagement & Co-Play
   (thumbnail)   (icon + first 60s)   (core loop)        (return rate)        (friends, invites)
```

- **Impressions.** Roblox served roughly **10.5 billion impressions/day in 2025** (up from 7.5B a year earlier). A fraction of a percent is meaningful traffic for a small game.
- **Qualified Play-Through Rate (qPTR).** Launched July 2024, qPTR = qualified plays ÷ impressions from recommendations. A "qualified play" is intentional engagement, **not** an accidental click or quick bounce (Roblox does not publish the exact second/minute threshold). This is the impressions→plays gate and an explicit **anti-clickbait filter** — your thumbnail and first 60 seconds are make-or-break here.
- **Retention & playtime.** Once in, the algorithm watches whether players stay and return.
- **Re-engagement & co-play.** The newest and most-emphasized signals reward players coming back and bringing friends.

The practical takeaway: thumbnails/icons gate step one; **core-loop retention gates everything after**. A magnetic icon on a leaky game actively *hurts* you, because bounces tank qPTR.

## What the algorithm actually rewards

The dominant surface, **"Recommended For You" (RFY)**, is a personalized retention-prediction system that rolled out globally in December 2025. It ranks experiences on **six per-user engagement signals computed over a rolling 7-day window**:

| Signal | What it measures | Design implication |
|---|---|---|
| Qualified Play-Through Rate | qualified plays ÷ impressions | Win the click *and* the first minute |
| 7-day Playtime per user | total time, **capped at 60 min/day/user** | Marathon grinds can't dominate ranking |
| 7-day Play Days per user | distinct days a user returns | Reward return frequency, not session length |
| 7-day Spend Days per user | days a user makes a purchase | Monetization frequency |
| 7-day Robux Spent per user | depth of spend | Monetization depth |
| 7-day Intentional Co-Play Days | joins via invite, friend's session, or private/reserved server | Build for friends |

Two facts make this small-studio-friendly. First, signals are **per-user averages, not totals**, so a small game with highly engaged players is not structurally disadvantaged against a giant one. Second, Roblox states **no single signal dominates** — they act collectively, optimizing for long-term retention. (Any "exact signal weights" you see online are folklore; Roblox has never published them.)

### Return rate beats session length — the master lever

Because of the 60-min/day cap and the per-user-day signals, the 2026 analyst consensus is that **games players return to out-rank games with long single sessions**. A 90-minute single-session player can look algorithmically similar to a churned one, because the system reads *return behavior*. Target **~1.5+ sessions per user per day** and a short, completable core loop (~10–15 min) with an explicit re-entry hook.

- **Dress to Impress** wins discovery with sessions often under 15 minutes by driving constant returns through new outfit/round cycles.
- **Fisch** engineered daily quests specifically to pull players back in short windows.
- Traditional RPGs/tycoons with 60+ minute sessions fell off a cliff when the algorithm shifted to reward return rate — *the content didn't change, the ranking signal did.*

> ⚠️ **Debated:** "Retention is the #1 factor" is strong analyst/community consensus, but Roblox's own framing is more careful (multiple collective signals optimizing long-term retention). Treat it as the master lever, not an official ranking.

## The surfaces beyond RFY

Roblox is not one feed. Each surface has its own logic, and knowing where a small studio can actually enter matters:

- **Home page** — funnel mouth; ~90% of traffic starts here. A personalized mix of Continue, RFY, Up-and-Coming, Today's Picks, and People You May Know.
- **Up-and-Coming** — surfaces games growing **faster than their own recent baseline**. This is the genuine **cold-start path** for new games; it doesn't require absolute scale, just velocity.
- **Search** — relevance + quality + popularity, driven by **title, description, and genre tags**. Roblox logs **50M+ searches/day**, skewed to broad genres/themes (horror, roleplay) over specific titles. Put your primary keyword in a concise title, front-load the first two description lines with a keyword-bearing pitch (front-loading helps regardless of whether Roblox actually renders it in the search snippet), and fill every genre/tag slot.
- **Charts (Popular / Top Rated)** — aggregate-engagement leaderboards driven by raw concurrency and ratings. These reward *already-large* games; they are a **downstream reward**, not an entry point for newcomers.
- **Paid discovery (Ads Manager)** — Sponsored Experiences via a second-price auction (bid on CPP/CPM/CPV15). Paid ads can **seed** the organic loop but cannot fake retention. Critically, spiky/inconsistent ad spend can make the algorithm read your traffic as low-quality and *stop* recommending you — spend consistently or not at all. Reported CPP runs ~$0.007–$0.011 (2025).

A subtle but important fact: **RFY ranking ignores engagement from ad-, friend-, search-, and social-acquired users.** Only *organic* recommended plays count toward ranking. This makes **organic retention** the true product-market-fit signal — numbers propped up by one viral video or an ad burst are a mirage.

## Implications: what a small studio must optimize

Distribution is the hard problem, not creation. Budget as much effort for getting seen as for the game itself:

1. **Treat the thumbnail/icon as your qPTR gate.** It appears at 150×150px across every surface. Use Thumbnail Personalization (2–5 active variants; a multi-armed bandit routes impressions to winners — Roblox reported an average +12% qPTR lift). Hold each variant 7+ days.
2. **Win the first 30–60 seconds.** ~80% of players are on mobile; deliver action in ~10s and a first reward in ~60s, with no long tutorial or paywall. Most churn happens in the first two minutes.
3. **Build a 10–15 min completable loop plus a visible re-entry hook** (daily quest, rotating content) — not a generic login popup.
4. **Engineer co-play.** One-click invites, friend-join, co-op objectives, and frictionless private/reserved servers directly feed the Intentional Co-Play signal — the most-emphasized 2025 addition and the structural reason "play-with-friends" games out-discover solo ones.
5. **Use Up-and-Coming as your cold start.** Manufacture a quality traffic burst (coordinated creators, consistent ads) so you grow faster than your own baseline.
6. **Watch the bottleneck, not vanity metrics.** Use the Home Recommendations analytics tab plus qPTR/benchmark tabs to find which single funnel stage (impressions, qPTR, retention, or co-play) is failing, and fix that one. Allow ~1–2 weeks for the algorithm to register changes.

## Actionable checklist

- [ ] Bright, high-contrast icon with one clear subject, legible at 150×150px (dark theme is the default browse mode).
- [ ] 3–5 genuinely different active thumbnails uploaded to trigger Thumbnail Personalization; held 7+ days each.
- [ ] Keyword-first concise title; strong first description sentence; every genre/subgenre slot filled (genre changeable only once per 3 months).
- [ ] First reward delivered within ~60 seconds; tutorial cut or contextual; zero paywall on the core loop.
- [ ] Core loop completable in ~10–15 min with a visible reason to return tomorrow.
- [ ] One-click invite + co-op/private-server hooks built in to feed the Intentional Co-Play signal.
- [ ] Mobile-first performance audited on a low-end Android device.
- [ ] Instrument D1/D7/D30 retention, average session length, sessions-per-user-per-day, and **retention by acquisition source** (organic vs paid) from day one.
- [ ] Ad spend kept consistent (steady daily budget) or zero — never spiky.
- [ ] Steady update cadence with soft-shutdown teleports so player count never reads as crashing to zero.

## Sources

- https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- https://devforum.roblox.com/t/analytics-recommendations-qualified-play-through-rate-and-similar-experiences-benchmarks/3075185
- https://devforum.roblox.com/t/testing-improvements-to-the-recommended-for-you-algorithms/3275201
- https://devforum.roblox.com/t/roblox-2025-discovery-roadmap-and-ways-to-reach-and-engage-your-audience/3557533
- https://create.roblox.com/docs/discovery
- https://create.roblox.com/docs/production/promotion/ads-manager
- https://en.help.roblox.com/hc/en-us/articles/21416941036564-Recommendations-and-Ranking-on-Roblox
- https://rowatcher.com/news/what-the-roblox-algorithm-actually-rewards-in-2026-not-ccu
- https://devforum.roblox.com/t/essential-guide-to-keeping-your-game-on-the-algorithm/3281485
- https://www.maxpowergaming.co/post/why-roblox-s-new-discovery-algorithm-favors-games-that-bring-friends-together
- https://about.roblox.com/newsroom/2025/12/roblox-replay-decoded-search-style
- https://devforum.roblox.com/t/live-now-personalize-your-thumbnails-to-attract-more-users/3257233
