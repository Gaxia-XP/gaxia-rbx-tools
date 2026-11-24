# Capability: Game Metrics → one decision

Load when the user shares their own game's numbers (retention, session length, qPTR, conversion, ARPDAU, CCU, votes) or asks how a live or test game is doing and whether to kill, iterate, spend, or scale.

> Adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md.

The knowledge base explains the metrics and how to read the Creator Dashboard: `knowledge/11-glossary-and-metrics.md` (definitions, benchmark ranges with sources), `knowledge/15-analytics-dashboard-guide.md` (tabs, unlock gate, refresh timing, the weekly review order), `knowledge/06-small-studio-playbook.md` §6–7 (soft-launch reads, kill / pivot / scale). This capability turns one check of the numbers into **one decision** and **1–3 actions**, and keeps a log so the trend over time is visible.

## Procedure

1. **Collect the context** with the numbers. Ask once, in one message, for what's missing:
   - game name and slug, genre, place version or update name;
   - traffic source: organic (Home recommendations, search), ads, creator seeding, sponsored;
   - the date range and roughly how many new players it covers;
   - which metrics exist: D1 / D7 / D30, session length, qPTR and impressions, FTUE funnel steps, payer conversion, ARPDAU / ARPPU, CCU, vote ratio.
2. **Check the data before judging it.**
   - Analytics below the unlock gate, or a few hundred new players: the read is **directional only**. Say so.
   - Don't mix acquisition sources. The dashboard splits retention by source; organic retention is the demand read (`knowledge/15`).
   - Don't compare across a big update. Before and after are separate cohorts.
   - Respect refresh timing: a day-old change hasn't shown up yet (`knowledge/15`).
3. **Build a threshold table for this game.** Start from `knowledge/11` and `knowledge/06` §6, which carry dates and sources. Prefer the dashboard's comparison with similar experiences when the user can see it. Re-check any number older than about 90 days on the web, and cite each threshold with its source and month. Never reuse a threshold from an older log entry without checking its date.
4. **Diagnose in funnel order**: performance → acquisition → engagement → retention → monetization (`knowledge/15` weekly review). The **first** weak stage is the problem; work on a later stage while an earlier one is broken is wasted.

   | Symptom | Likely cause | Try first |
   |---|---|---|
   | Low qPTR or click rate | The icon, thumbnail or title doesn't read | Thumbnail personalization test, a clearer icon subject, a payoff in the first thumbnail (`knowledge/07`) |
   | Low D1 | The first minute confuses or bores | Fun in the first 10 seconds, a shorter tutorial, check the FTUE funnel's biggest drop (`knowledge/09`) |
   | D1 fine, D7 low | No reason to come back | A daily reward or streak, a progression ladder, a scheduled event (`knowledge/04`) |
   | Short sessions | The loop runs out, or friction between rounds | Longer goals, faster restarts, auto-queue the next round |
   | One funnel step drops sharply | That step is unclear or too hard | Fix that one step; re-measure |
   | Retention fine, little revenue | No natural moment to buy | A product at a real "want" moment (skip, revive, boost), a pass with lasting value (`knowledge/05`) |
   | Vote ratio falling | Unfair difficulty, pay-to-win complaints, pushy prompts | Read recent comments and Discord; cap prompts; fix the unfair part |

5. **Decide**, using the thresholds and the GDD's pre-committed gate if the game has one (`roblox-game-builder`):
   - **KILL**: the first weak stage stays far below its threshold after a fair test (enough players, at least one fix tried on that stage).
   - **ITERATE**: below threshold, but one diagnosed cause has a cheap fix.
   - **SMALL PAID TEST**: organic retention meets the bar and the profile's budget allows a capped ad or creator-seeding test (spend steadily or not at all, `knowledge/07`).
   - **SCALE**: retention holds and organic or co-play growth shows up: pour effort into updates and live-ops (`knowledge/06` §7).
6. **Append to the log** `metrics/<game-slug>.md` in the user's project (create it if missing), then compare with earlier entries and call out what moved:

   ```text
   ## YYYY-MM-DD · version/update · ~N new players · source: organic | ads | seeding · markets: …
   | Metric | Value | Threshold (source, month) | Status |
   Decision: … because …
   Actions: 1) … 2) …
   Next check: YYYY-MM-DD, after …
   ```

## Output (in this order)

1. **Decision**, with a one-sentence reason.
2. **Metric table**: value, threshold with source, status.
3. **Bottleneck**: the first weak stage and its likely cause.
4. **Actions**: 1–3, ranked by expected effect divided by effort. Not five: with fewer changes, the next check can tell which one worked.
5. **Data caveats**: cohort size, mixed sources, missing metrics.
6. **Next check**: when, and what has to happen first.

## Revenue estimate (only when asked)

Show the inputs and label the result **estimate**: Robux per day from the dashboard (or DAU × ARPDAU), and the DevEx rate and eligibility checked live on Roblox's Creator Hub that day. Give a low and a high case. Never present it as income.

## Rules

- The numbers are the user's own. Don't ask for credentials or analytics access; work from what they paste or export.
- A threshold from memory is not a threshold. Cite or drop it.
- Don't recommend spending or changing live products as a done deal: say what the test would cost, and the user decides.
