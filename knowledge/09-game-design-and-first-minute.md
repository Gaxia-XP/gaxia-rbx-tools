# Game Design & The First Minute (Mobile-First)

**Why this matters:** On Roblox the first 30-60 seconds decide whether a player stays, and whether the discovery algorithm ever shows your game to anyone else. Roughly 80% of players are on phones, the audience skews young (56% are 16 or under), and the algorithm now ranks experiences on per-user retention signals — so a confusing, laggy, or desktop-first opening minute caps how big your game can ever get. This module covers the concrete craft of winning that first minute: onboarding, instant gratification, readable mobile-first UI, juice, accessibility, and the performance basics that underpin all of it.

## The first 30-60 seconds are the whole ballgame

New players decide within ~30 seconds whether to stay, and most who leave do so inside the first 2 minutes — *before* fatigue, because they were confused, bored, or blocked. New-user sessions average ~4 minutes versus ~20 for returning users, so the opening must hook fast. Day-1 (D1) retention is the master metric because Roblox's "Recommended For You" algorithm optimizes for long-term retention and reads Qualified Play-Through Rate (qPTR) — the share of impressions that convert to an *intentional, non-bounce* play. A weak first session drops both qPTR and D1, and the algorithm quietly stops promoting you. A strong icon plus a weak opening actively hurts you; the two must both be strong.

Roblox's official onboarding doctrine is three rules: **teach the essentials, get to the fun quickly, leave players wanting more.** Roblox's own guideline is "fun within 5 minutes," but real first-minute drop-off data (games losing 30%+ in the first 60 seconds) means *fun within seconds* is the safer target.

### Design the core loop first, and pay it off immediately
- The core loop is the 30-second-to-5-minute cycle players repeat hundreds of times; it must feel satisfying in isolation. Grey-box it and validate fun **before** investing in art (AlvinBlox: change the idea, not the art).
- Give an immediate reward for the core verb (coin pop, hit-flash, XP, floating number) within ~10-15 seconds, and a visible "moment of joy" the first time the player completes the loop.
- Set early-level XP thresholds extremely low so the first level-up fires inside the first minute.
- For casual games, surface a reward every 30-90 seconds.

### Keep the tutorial near-invisible
- Cut long, mandatory tutorials — they delay fun and inflate funnel drop-off.
- Teach contextually and just-in-time: a crafting tip appears only once the player holds two matching items; a hint highlights a button at ~11s if data shows most finish in 10s.
- Show each hint once; defer non-essential info to later sessions to cut cognitive load.
- Use in-world visual guidance (bouncing arrows, glowing trails, spotlighted buttons, particle markers) instead of text walls.

## Mobile-first, because ~80% of players are on a phone

A layout that "looks perfect on PC" is the default failure mode. Design for a 6-inch screen and a young player's thumbs from line one.

| Do | Don't |
|----|-------|
| Reserve bottom-left (joystick) and bottom-right (jump) for native controls | Cluster desktop UI that feels overcrowded on phones |
| 44x44pt minimum touch targets; size interactive UI ~1.3-1.5x larger on touch | Require tapping tiny (~10px) objects |
| Proximity-based pickup / auto-grab, larger hitboxes, move-while-interacting | Force precise clicking |
| Fixed `TextSize` 14-18 with `AutomaticSize`; respect `GuiService.PreferredTextSize` | Use `TextScaled` for body text (it shrinks text to unreadable sizes) |
| `ScreenGui.ScreenInsets = CoreUISafeInsets` for notches/safe areas | Ignore safe areas |
| Clean, consistent palette; minimal text | Emoji spam and dense descriptions (looks "spammy and cheap") |

A real DevForum case study (a mining game at 23% D1) lost ~30% of players in the first minute — diagnosed as **UI clutter, tiny targets, emoji spam, and shallow incentives, not lack of content.** One tester needed 10 seconds just to find a clickable element. *Bee Simulator* is the cited positive model for clean, readable UI. Test constantly in Studio's phone emulator and on a real low-end phone — "better too big than too small."

## Juice: feedback is what separates good from forgettable

Game juice is the layer of immediate sensory feedback on every action — and it's cheap to build on Roblox with `TweenService`, particle emitters, and sound.

- SFX on collect/upgrade, particle bursts on rewards, animated number pop-ups, screen/camera shake, hit-flashes, button-press tweens, FOV punches.
- Juice makes the core verb feel rewarding the *first* time, reinforcing the dopamine loop before any progression system exists.
- Tactic (bubDEV): record the current #1 game in your genre and match its feedback density frame-by-frame.
- **Caveat:** juice has a performance cost. Heavy particles and shake can tank framerate on the exact low-end Android phones most of your audience uses. Balance, don't maximize.

## Performance is part of game feel

Stutter, long loads, and crashes are silent retention killers, and Roblox names performance as one of three D1 drivers (alongside core loop and FTUE).
- Build for low-end Android: instance streaming, texture/particle budgets, fewer parts/particles in the spawn area, and a light, fast-loading first scene so the first 30 seconds never lag.
- Monitor crash rates, frame rates, and errors with every update — Roblox surfaces low-end Android crash/memory/CPU analytics.

## Accessibility widens reach (and is platform-supported)

Over 26% of people have some disability and ~5% are color blind — meaningful addressable reach, and increasingly easy to honor.
- Respect `PreferredTextSize` (don't hardcode tiny text), `PreferredTransparency` (multiply your background transparency by it), and `ReducedMotionEnabled` (set tween time to 0 / use fades).
- Never convey critical info by color or sound alone — pair color with symbols/patterns; provide separate volume sliders.

## Retention benchmarks to aim at

Benchmarks are **directional** (third-party analyst figures, not official Roblox numbers) and vary sharply by genre — RPG/sim/tycoon retain far better than obbies.

| Metric | Good | Great | Elite |
|--------|------|-------|-------|
| D1 retention | ~20% | ~30% | ~40%+ |
| D7 retention | ~8% | ~15% | ~20%+ |
| D30 retention | ~3% | ~7% | ~10%+ |

Session-length is a quick health proxy: 0-3 min means the loop hasn't proven appeal; "hits emerge at ~19+ minutes," where retention, daily-session frequency, and monetization all spike together. Layer **short / mid / long-term goals** (instant reward → next unlock → skill tree/season pass) and surface them on-screen from the first minute. The single highest-leverage non-onboarding lever is **co-play**: players with friends retain ~3-5x better, and Roblox now ranks "7-Day Intentional Co-Play Days" directly — so one-click invite buttons and co-op objectives are both retention *and* free distribution.

## Actionable checklist

- [ ] Pitch the game in one sentence; if a 12-year-old can't grasp it and want to play, change the idea, not the art.
- [ ] Grey-box and validate the core loop is fun before building assets.
- [ ] Deliver a juicy first reward (particles + sound + screen shake + floating number) within ~10-15 seconds.
- [ ] Set early XP thresholds so the first level-up fires in the first minute.
- [ ] Cut long tutorials; teach contextually, just-in-time, one thing at a time, each hint shown once.
- [ ] Map the FTUE as a funnel (spawn → first move → first reward → tutorial done) and fix the biggest drop-off first.
- [ ] Design mobile-first: 44pt touch targets, thumb-zone layout, `CoreUISafeInsets`, no `TextScaled` body text, forgiving proximity input.
- [ ] Strip UI clutter and emoji spam; test on a real low-end phone, not just PC.
- [ ] Add juice to every core action — but budget particles/shake against framerate.
- [ ] Optimize for low-end Android; watch crash/FPS analytics every update.
- [ ] Honor accessibility settings (`PreferredTextSize`, `PreferredTransparency`, `ReducedMotionEnabled`); never use color/sound alone.
- [ ] Add one-click friend invites and a co-op/shareable moment to capture the 3-5x social multiplier and the co-play ranking signal.
- [ ] Surface short/mid/long-term goals on-screen from session one.

> **Honest caveats:** The "5-minute to fun" figure is Roblox's guideline; real data argues for "fun within seconds." Genre benchmarks are analyst estimates, not official medians, and obby vs. simulator targets differ wildly. "Reward every 30-90 seconds" borrows from F2P compulsion-loop design — effective but ethically debated for a young audience. And a great first 60 seconds is necessary but not sufficient: social, live-ops, and daily-reward loops carry retention beyond onboarding polish.

## Sources

- https://create.roblox.com/docs/production/game-design/onboarding
- https://create.roblox.com/docs/production/game-design/onboarding-techniques
- https://github.com/Roblox/creator-docs/blob/main/content/en-us/production/analytics/retention.md
- https://create.roblox.com/docs/production/publishing/accessibility
- https://devforum.roblox.com/t/my-day-1-retention-is-awful-23-losing-half-my-players-in-under-2-minutes-what-am-i-doing-wrong-with-onboarding/4186434
- https://devforum.roblox.com/t/design-mobile-first/3029532
- https://devforum.roblox.com/t/the-correct-way-to-design-mobile-buttons/2494558
- https://devforum.roblox.com/t/analytics-optimize-low-end-android-crash-rates-server-memory-and-cpu-performance/3145364
- https://www.pocketgamer.biz/80-of-roblox-users-are-on-mobile-contributing-46-of-robux-revenue/
- https://bloxg.com/statistics/roblox-retention-benchmarks
- https://www.gameanalytics.com/reports/2025-roblox-report
- https://devforum.roblox.com/t/analytics-recommendations-qualified-play-through-rate-and-similar-experiences-benchmarks/3075185
- https://devforum.roblox.com/t/boost-your-discovery-with-the-improved-recommended-for-you-algorithm-and-analytics-for-creators/3587441
- https://thedesignlab.blog/2025/01/06/making-gameplay-irresistibly-satisfying-using-game-juice/
