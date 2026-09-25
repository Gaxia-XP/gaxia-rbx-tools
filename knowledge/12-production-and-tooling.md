# Production & Tooling — Actually Shipping the Game

**Why this matters:** A tiny studio's edge is not engineering depth — it's *throughput*. The winning playbook is many cheap, fast, trend-aware bets, so the real production question is "how do we ship a playable core loop in days, validate it, and migrate to the next bet without the discovery algorithm punishing us?" This module covers the technical side the other modules skip: kit selection, the prototype→MVP pipeline, code reuse across a quarterly cadence, performance on low-end Android, soft-shutdown updating, and AI-assisted development (which cuts your costs *and* everyone else's).

---

## 1. Start from a kit, not a blank baseplate

For a fast-follow, building genre plumbing from scratch (saving, leaderstats, shop, pet/rebirth systems, data stores) is wasted weeks — that work is commodity. Genre **kits/templates** ship it pre-wired so you spend your time on the *one* differentiator (theme, twist mechanic, better onboarding) instead of re-solving solved problems.

- **Simulator kits** — full collect→sell→rebirth→pet loop with DataStore saving (e.g. **bubblx's Simulator Kit** in the bubDEV/bubblx ecosystem). Clone, reskin, ship in days.
- **Tycoon kits** — dropper/conveyor/button-plot framework; the classic "claim a base, expand it" loop.
- **Tower-defense kits** — wave spawner, tower placement grid, currency/upgrade systems.
- Roblox's own built-in **templates** (Obby, Racing, Team/FFA Combat, Modern City) are a free, lower-level starting point.

The payoff is speed: **ship in days, not months.** *Grow a Garden* was prototyped in ~3 days; that timescale is only realistic when the loop's scaffolding already exists.

> **Honest caveat:** Specific kit names, prices, and availability (including bubblx's) change constantly, and quality varies wildly. Audit any kit for clean code, anti-exploit server authority, and a license that permits commercial resale *before* building on it. A kit with server-trusting RemoteEvents is a security liability, not a head start.

---

## 2. The build pipeline: paper → grey-box → MVP

Roblox's official docs draw the line by **scope**: prototyping should be "fast and quick, hitting certain aspects of the feature you are unsure about — not the entire feature." Build "the simplest version of your core gameplay loop" and cut every system not integral to it.

1. **Paper-prototype (minutes).** Test rules and UX flow with dice/cardboard/a spreadsheet. Use Studio prototyping only for the genuinely *technical or reusable* pieces. The point is to surface design flaws in pre-production, not in month three.
2. **Grey-box the core loop (days).** Build the loop with untextured parts and placeholder UI. **Validate that it's fun before spending a single hour on art** — "change the idea, not the art." A satisfying 30-second-to-5-minute loop in grey-box beats a beautiful loop nobody repeats.
3. **MVP (weeks).** Add only what the loop needs to be shippable: save/load, the first reward, basic juice, mobile controls, one monetization offer. Soft-launch and read live metrics (see Module 06/09). Everything else — content, seasons, social systems — comes *after* the loop clears its retention bar.

The failure mode this prevents: a solo dev sinking months into an ambitious open-world before ever testing whether the core verb is fun.

---

## 3. Build a reusable framework so each bet is cheaper

A quarterly cadence of cheap bets (ship something every ~8–12 weeks) only compounds if **each prototype is cheaper than the last.** Treat your codebase as an asset library, not throwaway:

- Maintain a **personal/studio framework** — a reusable module set you drop into every new place: DataStore wrapper, currency/leaderstats, shop & game-pass handler, anti-exploit/remote-validation layer, daily-reward/streak system, juice helpers (tween/particle/SFX), and analytics hooks.
- Keep core-loop scripting **in-house and reusable**; outsource only discrete, swappable assets.
- Post-mortem every launch with analytics, then **roll the code (and the lessons) into the next bet** instead of polishing a dead game forever.

Over several quarters this turns a multi-week MVP into a multi-day one — which is the entire economic premise of the small-studio playbook.

---

## 4. Performance engineering for low-end Android

Most of your audience is on cheap Android phones, and Roblox names performance as one of three D1 drivers (alongside core loop and FTUE). Stutter, long loads, and crashes are silent retention killers that hit *before* the player ever sees your loop.

- **Enable instance streaming (`StreamingEnabled`).** This streams only nearby instances to each client instead of loading the whole place at join — the single biggest lever for join time and client memory on low-end devices. Tune `StreamingMinRadius` / target radius so the spawn area is responsive.
- **Keep the first scene light and fast.** Fewer parts, particles, and textures in the spawn area so the first 30 seconds never lag. This is also where most churn happens.
- **Budget particles/textures/parts.** Juice has a real framerate cost on the exact phones your audience uses — balance, don't maximize.
- **Use Studio's Performance tab + live analytics.** Profile crash/FPS/memory *in Studio* before shipping, then watch Roblox's low-end Android crash-rate, server-memory, and CPU analytics on **every** update.

### A rough first-scene budget (directional, not official)

| Asset class | Spawn-area target (low-end safe) | Why |
|---|---|---|
| Parts in render distance | Keep low; lean on `StreamingEnabled` | Each part = draw + physics cost |
| Active particle emitters | A handful, short-lived | Particles tank FPS on cheap GPUs |
| Unique textures/decals at spawn | Minimal, reused/atlased | Texture memory crashes low-RAM Android |
| Target client FPS | 30+ on low-end Android | Below this, players feel it and leave |
| Target join-to-playable time | A few seconds | Long loads spike early bounce |

> **Caveat:** These are practitioner rules of thumb, not Roblox-published limits. Profile your actual game on a real low-end phone — emulators understate the problem.

---

## 5. Soft-shutdown: update without reading as a crash to zero

Discovery rewards retention and qPTR, and the ranking reads engagement signals continuously. A naïve update — clicking "shut down all servers" to push new code — **drops your CCU to zero on every release**, which can look to the algorithm like a game that crashes/empties, hurting discovery. The fix is **soft-shutdown (teleport-based) updating**:

- On `game:BindToClose()`, reserve a temporary holding server with `TeleportService:ReserveServer()` and teleport every player there (looping over `Players` plus a `PlayerAdded` handler for stragglers).
- The reserved server waits a few seconds for the new code to deploy, then teleports everyone **back into the freshly updated main place**.
- Mechanically: players are *migrated*, not disconnected, so CCU never flatlines and active sessions/qPTR aren't interrupted by your release. The player experiences a brief loading screen instead of a "this game is shutting down" kick.

This is why hits "update on a steady cadence without full server shutdowns." Bake the soft-shutdown handler into your reusable framework (§3) so every game gets it for free.

> **Caveat:** Teleport-on-shutdown is finicky — developers report `TeleportAsync`/`BindToClose` teleports occasionally failing or dumping players to the start place. Test your soft-shutdown flow before relying on it for a live launch, and keep the `BindToClose` window within Roblox's ~30-second close budget.

---

## 6. AI-assisted development: cheaper for you, and for everyone else

Roblox's AI tooling genuinely lowers production cost:

- **Roblox Cube 3D** (open-sourced March 2025) is a generative foundation model that turns a text prompt into a textured `MeshPart`. Invoke it inside **Studio Assistant** with `/generate` (e.g. `/generate orange safety cone`) to get a mesh in seconds — a real shortcut for placeholder and even shippable props when you have no 3D artist.
- **Studio Assistant** also scaffolds and explains scripts, speeding up the commodity systems work.

But this is **double-edged**. The same tools lower the barrier for *every* competitor, so production cost falls platform-wide and more games ship faster. That **worsens discovery saturation** — the bottleneck was never creation, it was distribution, and AI does nothing for your distribution while flooding the front of the funnel. Net: use AI to hit your quarterly cadence cheaper, but assume your differentiator and live-ops — not your production speed — are what actually win discovery.

---

## Production facts worth memorizing

- **Analytics unlock gate:** the create.roblox.com dashboard unlocks at **10+ DAU AND 10+ play-hours for 7 consecutive days** — so your soft-launch must clear that bar before you get retention/qPTR data. Instrument early.
- **Audience:** roughly **half of users are under 17**, most play on **mobile / low-end Android**, and the **18+ cohort is the fastest-growing segment** — build for the low-end majority while eyeing the aging-up opportunity.
- **Discovery rewards retention/qPTR**, so a game that appears to crash to zero CCU on every update is penalized — hence soft-shutdown.

---

## Actionable Checklist

- [ ] Pick a genre **kit/template** (simulator/tycoon/tower-defense; e.g. bubblx's Simulator Kit) and audit its code, anti-exploit, and commercial license before building.
- [ ] Paper-prototype rules/UX in minutes; reserve Studio for technical/reusable pieces.
- [ ] Grey-box the core loop and **validate fun before any art** — change the idea, not the art.
- [ ] Scope the MVP to the *simplest playable loop* ("fast and quick, not the entire feature"); ship in weeks.
- [ ] Maintain a **reusable studio framework** (saving, currency, shop, anti-exploit, juice, analytics, soft-shutdown) so each bet is cheaper than the last.
- [ ] Turn on **`StreamingEnabled`**; keep the spawn scene light; set part/particle/texture budgets.
- [ ] Profile **crash/FPS/memory in Studio's Performance tab** and watch low-end Android analytics on every update.
- [ ] Implement **soft-shutdown** (`BindToClose` + `ReserveServer` + teleport back) so CCU never reads as crashing to zero; test it before launch.
- [ ] Instrument for the **10+ DAU / 10+ play-hours / 7-day** analytics gate from day one.
- [ ] Use **Cube 3D / Studio Assistant** to cut production cost — but don't expect it to fix discovery; lean on differentiation and live-ops for that.
- [ ] Post-mortem each launch, reuse the code, and ship the next bet on a **~quarterly cadence**.

---

## Sources

- https://github.com/Roblox/creator-docs/blob/main/content/en-us/production/game-design/prototyping.md
- https://create.roblox.com/docs/production/game-design/content-updates
- https://devforum.roblox.com/t/analytics-optimize-low-end-android-crash-rates-server-memory-and-cpu-performance/3145364
- https://create.roblox.com/docs/production/analytics/retention
- https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- https://about.roblox.com/newsroom/2025/03/introducing-roblox-cube
- https://devforum.roblox.com/t/beta-cube-3d-generation-tools-and-apis-for-creators/3558947
- https://devforum.roblox.com/t/essential-guide-to-keeping-your-game-on-the-algorithm/3281485
- https://naavik.co/deep-dives/the-state-of-ugc-games-2026/
- https://rowatcher.com/news/the-roblox-analytics-stack-how-studios-win-with-data-in-2026
- https://www.gameanalytics.com/reports/2025-roblox-report
