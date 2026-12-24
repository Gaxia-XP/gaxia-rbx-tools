# Capability: Build Brief → hand-off to the build agents

Load when a concept has been chosen (from the Concept Generator, the Evaluator, or the user) and the user wants it built with the gaxia-rbx-tools agents as a first, smallest test build, without a full GDD package.

> Adapted from [game-trend-skills](https://github.com/malicaki/game-trend-skills) by malicaki (MIT); see THIRD_PARTY_NOTICES.md.

The brief is one file, `briefs/<game-slug>.md` in the user's project, that the orchestrator (`/gaxia-rbx-tools:orchestrator`) and its `roblox-designer` read with **no other context**. It targets the **smallest build that tests the concept's hypothesis**. The designer turns it into Contracts and per-agent briefs; the build follows roblox-dev's production flow (`references/production-flow.md` in that skill), whose gates the user signs off by playing.

- Want the full package (GDD, balancing model, fun-gate, pitch)? Use `/gaxia-rbx-tools:roblox-game-builder` instead. When a GDD exists, the brief points to it rather than repeating it.
- This capability writes the brief; it doesn't write Luau or build anything.

## Before writing

- You need the concept brief or the scorecard. Without either, write the core loop in one sentence (input → action → feedback → goal → fail) and confirm it with the user.
- Read the studio profile (`references/concept-gen.md` → Studio profile): team, tools, the kit or packages they use, devices they test on.
- Ask everything that changes the build and can't be inferred (target devices, single-player or rounds, art source) in **one** message.

## The brief, section by section

1. **Goal and hypothesis.** "We believe {loop + twist} will reach {organic D1 / session-length targets, cited per `references/game-metrics.md`}. This build exists to test that."
2. **Not in this build.** Name what to leave out: trading, guilds, a full shop UI, many maps, localization, leaderboards. Agents build what they aren't told to skip.
3. **Core loop rules with numbers.** Input → action → feedback → win → lose, with exact values: round length, player count, spawn rates, prices, cooldowns. "Like game X" is not a rule; the agents have never played X.
4. **Controls and feel.** Touch first (most players are on phones), then keyboard and gamepad. Name the one satisfying moment the muted 15-second clip depends on (the sound, effect, camera move or reaction) so the FX and animation work aims at it.
5. **Content pipeline first.** If the game needs many levels, stages, items or plots, the first job is a generator plus a checker, not hand-built content: for example a generator run with `script run`, and a check that every stage is reachable (`build lint` with goals, `explore pathfind`) and that difficulty rises. Acceptance: "generates N stages, all reachable, difficulty rising".
6. **Systems in build order.** Numbered, each with one line of purpose. A system goes in only if the hypothesis or the first monetization test needs it. The server owns every number that matters (scripting skill §2).
7. **Monetization hooks, stubbed.** Every purchase point calls one small module (for example `Store.prompt(placement)`). Real product and pass ids come later, created by the user; the brief never asks agents to create, price or publish products.
8. **Analytics events.** The minimum: the FTUE funnel steps, round start / win / fail with time, currency earned and spent, and each purchase prompt shown. Built per the scripting skill's `references/live-config-and-analytics.md`.
9. **Tech constraints.** Mobile performance first (FPS and memory checked with `playtest profile` on the low end), the part budget (`build lint`), StreamingEnabled or not, Gaxia packages first and no new libraries unless named, `ui lint` on phone, tablet and desktop sizes.
10. **Milestones with checks.** Each one is something a person can verify:
    - **M0 content tool**: N generated stages, all passing the checker.
    - **M1 greybox loop**: one full round playable from spawn to win and to lose.
    - **M2 feel + content + stubs**: a muted 10–15 second capture reads like a clip worth posting; 20+ stages; purchase and analytics stubs fire.
    - **M3 device check**: runs within the performance budget on a phone-size screen; `ui lint` clean.
11. **How each milestone is proven.** Unit tests for the generator and the economy math, one `playtest run` smoke test of the round, `build lint` and `ui lint` results, `view screenshot` captures. The user signs off each milestone by playing it.
12. **Open questions.** Each with the default the agents use if nobody answers.

## Splitting

One brief per game. Shared code (a store module, analytics helpers, a level generator) gets its own small brief only once a second game needs it.

## Mistakes to avoid

- "Make a game like X." Spell out the rules and numbers.
- Hand-placing 50 stages inside the build. The generator and its checker come first.
- Real products, prices or ads in the test build. Stubs until the launch plan (`references/zero-budget-launch.md`).
- A milestone called "polish". Every milestone has a check someone can run.
- One brief covering several games.
