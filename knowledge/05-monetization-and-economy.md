# Monetization & Economy

**Why this matters:** Roblox is a brutal power-law market — in 2025 the platform paid creators over $1.5B, but the median paid developer earned roughly $1,440/year and most earned literally $0. Understanding exactly how money flows (the 30% cut, DevEx at $0.0038/Robux, Creator Rewards, gacha rules) and pacing a healthy in-game economy is the difference between a game that converts and one that leaves money on the table — or one that destroys itself by over-monetizing. This module gives you the real numbers and the design patterns that actually move revenue for a small studio.

## How the money actually flows

Every in-experience purchase — Passes, Developer Products, Paid Access, Subscriptions, UGC — is hit by a flat **30% Marketplace Fee**, so you keep 70% in Robux. You then cash that Robux to USD via **DevEx at $0.0038 per Earned Robux** (raised from $0.0035 on Sept 5, 2025), with a **30,000 Earned Robux minimum** to cash out (~$114). **As of June 8, 2026** DevEx is tiered: Roblox pays a ~42% higher *qualifying* rate on Robux spent by age-checked US players 18+ in eligible experiences, so $0.0038 is a conservative floor, not the only rate.

The headline take-home math every small studio must internalize:

| Player spends | You keep (after 30% fee) | USD after DevEx |
|---|---|---|
| 100 Robux | 70 Robux | **~$0.27** |
| 1,000 Robux | 700 Robux | ~$2.66 |
| 30,000 Robux (min cash-out) | 21,000 Robux | ~$80 |

So roughly **$0.27 net per 100 Robux of gross player spend** (a conservative floor — higher for age-checked US-18+ spend under the June 2026 DevEx tiering). Paid Access games priced in USD tiers ($9.99/$29.99/$49.99) yield a better 50%/60%/70% split, but that gates the core fun behind a wall — a poor fit for the young, free-to-play-conditioned audience.

## The five developer-facing levers

- **Passes** — one-time, permanent perks (VIP, exclusive area, 2x multiplier). Your revenue *floor*.
- **Developer Products** — repeatable consumables (currency packs, boosters, gacha pulls, skips). Your revenue *engine*: ~95% of Robux spent comes from repeat spenders, so consumables scale with engaged players and whales.
- **Paid Access** — one-time entry fee. Rarely right for a small studio chasing scale.
- **Subscriptions** — recurring Robux billing, minimum 49 Robux/month.
- **Creator Rewards** — engagement now pays directly (see below).

**Creator Rewards** replaced legacy Engagement-Based / "Premium" Payouts on July 24, 2025. Many third-party guides still list "Premium Payouts" — that framing is outdated. It pays two ways:
1. **Daily Engagement Reward** — 5 Robux per *Active Spender* (someone who spent ≥$9.99 in 60 days) who plays your game 10+ minutes as one of their first three experiences that day. No enrollment needed.
2. **Audience Expansion Reward** — 35% revenue share on the first $100 a New or Reactivated user spends *anywhere on the platform* within 60 days, attributed to the game that brought them in (via share/direct link or name search + 10 min play). Requires 100+ DAU for 60 days.

The strategic shift: passive income from a good map is fading. The model now rewards **acquiring spenders and continuously growing**, which is why live-ops and update cadence are now monetization tactics, not just retention ones.

## What actually makes money for a small game

The winning move is **one high-value, balance-respecting offer**, not a crowded shop:

- **Ship the 2x multiplier Pass first.** A 2x money/coins/speed/luck game pass is the most-purchased, lowest-effort monetization across virtually every genre — its value is instantly legible and felt every session. If you build only one thing, build this.
- **Launch lean:** 2-3 passes (multiplier + VIP/exclusive area + a discounted starter bundle) plus 1-2 dev products (currency pack, booster). Instrument what sells, then expand only into proven demand.
- **Use repeatable Developer Products to scale.** Boosters, currency packs, rerolls, and gacha pulls are where whale revenue comes from. Caveat: in idle/incremental games, late-game players become self-sufficient and stop buying currency — tie dev-product value to ongoing progression or new content.
- **Build a first-session spend funnel.** Grant ~100 starter coins after the player's first few actions, then immediately surface an affordable shop item so they experience the earn-then-spend loop *before* you ask for Robux. Conversion comes from a clean funnel and retention, not from stacking offers.
- **Turn on Regional Pricing** (2025) to lift international conversion — it auto-adjusts by purchasing power, never discounting more than 70% below or above your default.

## Pacing the economy: faucets and sinks

A healthy in-game economy keeps **total sources minus total sinks trending near zero**. Unchecked faucets cause inflation, currency loses value, and purchases stop converting.

- **Faucets** (currency in): quest rewards, drops, daily/timed rewards, IAP.
- **Sinks** (currency out): shops, upgrades, crafting, consumables, rebirth resets.
- **Tactics:** cap daily earnings, use rotating/limited shop stock, escalating upgrade costs, and prestige/rebirth resets that re-open demand.
- **Instrument it:** Roblox's Analytics > Economy dashboard tracks Source / Sink / IAP / TimedReward event types so you can watch net flow per currency. Use the **Price Optimization tool** plus competitor benchmarking instead of guessing prices.

## Benchmarks for a small studio

These are directional, community/analyst figures (not official Roblox numbers) and vary enormously by genre and region — treat as a compass, not a target.

| Metric | Weak | Solid | Top-tier |
|---|---|---|---|
| **ARPDAU** (Robux) | ~0.5 | ~2 | 8+ |
| **Payer conversion** | <1% | ~1.4% (≈80th pctile) | low single-digit % |
| **Avg session** (drives Creator Rewards) | 0-6 min | 8-9 min | 19+ min |

**Realistic revenue expectation:** assume base-rate failure. Top-100 studios average ~$6M/yr and top-1,000 ~$1-1.3M, but those are extreme outliers built by professional teams with $100K-$500K/yr budgets. A new studio should plan for **multiple cheap, fast game attempts** — most will earn near $0 — rather than one expensive bet, and bootstrap via Roblox Group revenue-share splits instead of upfront cash.

## Gacha and ethical/policy constraints

Paid random/loot mechanics are **allowed but regulated**, and the young audience makes ethics a hard constraint, not a nicety:

- **You MUST disclose actual numerical odds** (e.g. "30% chance") before purchase — even when Robux buys an intermediate currency that's then spent on the pull. Rewards earned through non-paid actions are exempt. Hiding odds risks moderation.
- **Avoid dark patterns:** no fake "discount" pricing, no deceptive anchoring, no pay-to-win that gates the core loop. These erode trust with a young community and may be illegal in some jurisdictions.
- **Regulatory heat is rising:** the FTC's 2025 child-safety focus pushes clear disclosure to parents about chance, odds, and realistic total USD cost. RNG/gacha aimed at minors is under active scrutiny — design conservatively, consider pity timers, and never target paid randomness at the youngest cohort.

### Cautionary tale: over-monetization kills hits

**Fisch** (fishing game) hit 1M CCU, then after a sale was loaded with pay-to-win mechanics and shop spam — the player base collapsed to ~10K. Reverting to non-P2W in Aug 2025 revived it. The documented #1 cause of post-viral collapse is rushing aggressive gamepasses at peak traffic. Conversely, **Brookhaven** dominates (~$8M+ DevEx-equivalent) on *light cosmetic/convenience* monetization at massive scale. **Keep the core fun free; sell convenience, cosmetics, and accelerants.**

## Actionable checklist

- [ ] Model your real take-home: ~$0.27 net per 100 Robux spent. Plan for the 30,000 Robux cash-out floor.
- [ ] Ship a 2x multiplier Pass as your flagship offer before anything else.
- [ ] Launch lean: 2-3 passes + 1-2 dev products; expand only into what sells.
- [ ] Build an earn-then-spend onboarding funnel in the first session.
- [ ] Balance faucets vs sinks; watch the Analytics > Economy dashboard so net flow trends to zero.
- [ ] Disclose real numerical odds on any paid random item, direct or indirect.
- [ ] Never pay-to-win the core loop; sell cosmetics/convenience/accelerants.
- [ ] Drive Audience Expansion via share/direct links (35% of new users' first $100).
- [ ] Turn on Regional Pricing; use the Price Optimization tool, not guesswork.
- [ ] Update consistently — retention now directly feeds Creator Rewards earnings.

## Sources

- https://create.roblox.com/docs/production/monetization
- https://create.roblox.com/docs/creator-rewards
- https://devforum.roblox.com/t/introducing-creator-rewards-earn-more-by-growing-the-community/3777628
- https://create.roblox.com/docs/marketplace/marketplace-fees-and-commissions
- https://en.help.roblox.com/hc/en-us/articles/13061189551124-Developer-Exchange-Help-and-Information-Page
- https://devforum.roblox.com/t/guidelines-around-users-paying-for-random-virtual-items/307189
- https://create.roblox.com/docs/production/monetization/randomized-virtual-items-policy
- https://create.roblox.com/docs/production/analytics/economy-events
- https://create.roblox.com/docs/production/game-design/balance-virtual-economies
- https://create.roblox.com/docs/production/monetization/regional-pricing
- https://create.roblox.com/docs/production/monetization/price-optimization
- https://endsights.com/roblox-creator-economy
- https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
- https://www.reedsmith.com/articles/ftc-starts-2025-with-a-focus-on-safeguarding-kids/
- https://gammalaw.com/how-does-us-consumer-protection-law-apply-to-video-game-loot-boxes-and-gacha-mechanics/
- https://www.gameanalytics.com/reports/2025-roblox-report
