# Super pathfinding M2: the follower

Date: 2026-11-14. Status: approved by the owner on 2026-11-14 (the short design in chat, then this written document with the builder check's answers: "อนุมัติ เขียนแผน").

This is an addendum to the approved whole-feature design,
`2026-11-09-super-pathfinding-design.md` (called "the parent" below). The parent stays the authority: its goals,
non-goals, anti-goals and constraints all hold. This document narrows milestone M2, records what has been learned
since the parent was written, and settles the choices the parent left open for M2. Where the two disagree, the
parent wins, except for the items under "Calls made here", which the owner approved with this document.

## 1. Why

M1 gave agents a plan: `explore route` says whether a course can be finished, with every jump's margin or the first
blocker. A plan is a claim. The parent's bar is that a real playtest character gets there under its own physics,
and only a followed run may say "reached" (parent §6, "false confidence"). On 2026-11-14 the owner watched a live
plan-only demo and asked for the next step: the real character running the route.

## 2. What M2 is

`playtest walk`, upgraded: it starts its own Play test with the real player character, plans a route to the goal,
and drives the character along it with the calls the default controls make. It handles the moves M1 plans: walk,
step up, drop, and jump with air steering (including the lower jump under a ceiling). It re-plans when the character
leaves the plan or its numbers change, keeps going after a death from wherever the game respawns it, learns hazards
it touches, and reports what happened with the spot, the parts, the move and the numbers.

Not in M2: climbing, swimming (M3), moving things, pads (M4), doors, buttons and trying unknowns (M5), the agents'
docs, the version bump and the real map copy (M6). When a route needs one of these, the report says so by name.

## 3. What has changed since the parent

- **M0 facts** (`docs/superpowers/notes/2026-11-09-pathfinding-facts.md`, "For M2"):
  - The `playtest run` client runner (a LocalScript, no plugin security) drives the character: `Humanoid:Move`,
    `ChangeState`, and placing it with `PivotTo` all worked there. It survives a respawn.
  - A client runner's own report is cut at 2,000 characters. A long report goes through a RemoteEvent to the run's
    server code, whose return arrives whole.
  - No hang on a death was reproduced (parent §11 item 1).
  - A background Studio ran Heartbeat at about 34 FPS (worst frame 76 ms). At WalkSpeed 16 a jump triggered on the
    current position lags 0.5 to 1.2 studs. The follower triggers on the predicted position (position plus velocity
    times the expected frame time).
  - Air steering ramps at 100 to 150 studs/s².
  - Characters on a ControllerManager are driven through `MovingDirection`, not `Humanoid:Move`. M2 reports
    "unsupported character controller" for them (parent §5).
- **M1 as built** (v7.16.0, then PR Gaxia-XP/Roblox-MCP#139): the core is 14 Luau modules in `plugin/pathfinder/`,
  embedded in the plugin by `plugin/pathfinder/embed.mjs`. `Place.plan(req)` plans from Instances; jump and drop moves
  and blockers carry their two spots (`from_at`, `to_at`). The Studio bench is `server/bench/route-bench.mjs` in the
  scratch place PF-Bench (49 courses, all pass).
- **Gaxia Crew bundles the core.** The parent listed a Crew port as a non-goal; on 2026-11-13 the owner asked for
  the plan-only part in Crew anyway (Gaxia-XP/gaxia-crew#205). Crew's builder bundles every `.luau` file in
  `plugin/pathfinder/` and refuses a bundle over 90,000 bytes; the bundle is 81,659 bytes today. This is a new
  constraint on where M2's code lives (§6).

- **The lower jump under a ceiling is not proven.** M1 plans it as a jump with a smaller take-off speed
  (`Arc.luau`, `v0 * sqrt(f)`). The default controls cannot jump softer: a real character jumps at full speed, its
  head meets the ceiling, and it falls from there. That arc has less airtime than the planned one (about a fifth
  less when the ceiling cuts the jump to 75 % of its height), so a plan that says "reachable, low under X" may be
  too generous today. M0 did not measure this. M2a measures it first (§8).

## 4. Goals, non-goals, anti-goals

All of the parent's §4 to §6 hold. The ones M2 is judged by:

- A real playtest character reaches the goal on every proving-ground course the M1 moves can finish, at the rates
  in §8.
- Every number the follower uses is the character's own at that moment, read from the live Humanoid and Workspace,
  not from StarterPlayer.
- The report names what happened. "Reached" is said only for a followed run that ended at the goal.
- No faking: no teleport past a move, no CFrame or velocity writes during the run, no edits to the place. Placing
  the character at `start` before the clock starts is the one exception.
- A pass that left the course, died and respawned past a hard part, or bounced is named as that.
- Nothing is left in the place after a run.
- It never takes the owner's mouse or keyboard, and works with Studio in the background.

## 5. Approaches

Where the planner and the follower run during the Play test:

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | Both run in the player's client, in the run's client runner. | M0 proved the runner drives the character and survives respawns. A re-plan is a local call, so the character need not stop for a round trip. The core must be put into the place for the test and removed after it. |
| B | The plugin plans (as `explore route` does) and sends the plan to a client follower. | No core in the place. Every re-plan is a round trip through the server, and the plugin plans on the server's view of the world, not the client's (streaming). Rejected: the parent wants re-plans that don't stall the character. |
| C | A copy of the plugin runs in the play client. | It would have virtual input, which a ClickDetector click needs (M5). It needs the dev plugin and is the most complex host. Rejected for M2: nothing in M2 needs virtual input. M5 can revisit it. |

The owner handed the how to the builder and approved A.

## 6. How it works

**Host.** `playtest walk` starts a Play test the way `playtest run` does and injects a client runner. The core and
the follower go into the place as ModuleScripts for the test only, with no undo entry, and are removed when the test
ends, as the runner itself is. The `pre-playtest` checkpoint is taken as today.

**Code layout.** The follower is its own plain-Luau library beside the core, in a folder of its own (for example
`plugin/follower/`), so Crew's plan-only bundle does not grow. It needs an embed block of its own in the plugin:
`embed.mjs` today accepts only `require("./Name")` inside `plugin/pathfinder/`, and the plugin loads the core under
CoreGui, which a LocalScript cannot reach. For a run, the core and the follower are placed where the client can
require them (for example ReplicatedStorage), and the run's cleanup removes them. The core's public surface that
Crew uses (`Place.plan`, the Route result) does not change shape in M2; additions are allowed. Each addition to the
core is measured with Crew's bundle builder before it is kept: past 90,000 bytes it moves to the follower's folder.

**The world in Play.** The same `RobloxWorld` reader runs on the client, with three differences from Edit mode:
- it leaves the player's own character out of every cast and overlap (today the downward cast has no filter);
- the hazards that only a script reveals are found by the plugin in Edit mode, before the test starts, and handed
  to the client as a list (`RobloxWorld.new`'s `hazards` option), because a client cannot read server scripts
  (parent §8.3);
- on a streamed map the parent's rule holds: the area along the route is requested (the run's server code can
  call `RequestStreamAroundAsync`), space not yet received is unknown, and what never arrives is reported as a
  limit.

While the character is moving, the reader's work between yields follows the parent's budget (about 8 ms a frame),
not the 30 ms it uses in Edit mode.

**The character's numbers.** Read from the live Humanoid each time a plan is made: WalkSpeed, JumpPower or
JumpHeight (by UseJumpPower), HipHeight, the slope limit, the rig and scale, the body's collision box and collision
group, and Workspace.Gravity. This is a second source beside `Place.settings`, which reads StarterPlayer for Edit
mode. A change in any of them during the run triggers a re-plan with the new numbers (parent goal 2, M2b).

**Following.** The default controls are switched off for the run. Each frame the follower calls `Humanoid:Move`
toward the plan and compares position and velocity with it.
- Walk and step: steer along the path; a smaller magnitude for the last studs before a take-off mark.
- Jump: run up, trigger the jump on the predicted position at the take-off mark, steer in the air toward the landing
  spot in a closed loop that respects the measured air-steering ramp, brake if it would land long, then settle.
- Jump under a ceiling: the same full jump; the ceiling cuts it short. The follower never jumps softer by changing
  the character's numbers or its velocity. The planner's lower-arc model is corrected to what M2a measures (§8), so
  the plan and the run describe the same arc.
- Drop: walk off the edge, steer to the landing spot.

**Watchers** (parent §8.6): deaths (the run goes on from the respawn, re-planned and counted), falls below the
move's lowest floor, stuck (no progress for a few seconds), health loss (the part touched becomes a learned hazard
for the rest of the run), and the Humanoid state log (a "pass" that swam or climbed where it should have jumped is
flagged).

**Retries and re-plans.** A failed move is retried up to 2 times with what was learned, then the run goes around it
or ends with the report. Re-plans are counted and capped. While the character moves, planning yields between frames
(about 8 ms of work per frame); a big re-plan first stops the character on safe ground.

**Budget.** `timeout`, default 60 s, at most 300 s.

**The report's way back.** The follower's report goes through a RemoteEvent of its own to the run's server code,
whose return arrives whole. It does not use the client runner's own channel, which cuts a value at 2,000 characters.

## 7. What the agent calls

`playtest walk { goal, start?, course?, timeout? }` (parent §8.7). `goal` takes a path, `[x,y,z]`, or a list of
them followed in order. If `start` is given the character is placed there first; otherwise it starts where the
game spawns it.

The answer leads with one plain sentence, then small structured details: reached or not, the time, each move done
with its result and margin, every death, fall and stuck spot (spot, part, move, numbers), each place it left the
course and why, the re-plans, the character's measured numbers against the place's settings, the hazards it learned,
and the limits it hit (streaming gaps, things M2 does not do yet).

The old NPC walk stays callable until M6 (§9, call 2).

## 8. Two slices, and done when

Each slice is its own branch and PR, merged and synced only on the owner's word.

| Slice | What | Done when |
|---|---|---|
| **M2a** | First, a probe in PF-Bench: what a full jump does under a ceiling (airtime, reach, where it lands), and the planner's lower-arc model corrected to it, with the plan-only bench run again. Then the host, the follower for walk, step, drop and jump, the report, the bench in followed mode, the comparison with the old walk. One plan per run, on the numbers read from the live Humanoid and M0's measured constants; a move that fails ends the run with the report. | The ceiling facts are in the facts note and the plan-only bench still passes on the corrected model. On the static courses M1's moves can finish: the followed-run targets below are met; leftovers none; the old walk's table is in the PR. |
| **M2b** | Re-plans (left the plan, numbers changed, a failed move), retries, deaths and respawns, falls, stuck, learned hazards, the state-log flags, a list of goals. Measuring on the real character (parent §8.2): the short jump in place at the start, and the model refreshed by every move, with the measured numbers in the report. | A number changed mid-run by the bench (call 8) is followed by a re-plan, and the run agrees with that new plan: it clears a gap only the new numbers allow, and reports a gap they no longer allow instead of trying it. A death on a learned hazard is followed by a route around it or a report that names it. The targets below still hold. |

Targets (parent §9, the rows M2 owns), measured on the dev PC with the bench in the scratch place PF-Bench:

- **Followed runs, 5 per course:** on every course at or under 90 % of the real limit, at least 4 of 5 runs reach
  the goal, and at least 95 % of all those runs together do. Courses at 90 to 100 % are reported with their rate,
  not gated.
- **The real limit is real:** in a bench-only "try anyway" mode, at most 1 of 5 runs reaches the goal on the 105 %
  courses and none on the 110 % courses.
- **Speed-true:** at each WalkSpeed, JumpHeight and gravity variant the followed runs agree with the plan.
- **Against the old tool:** every course the NPC walk clears, the follower clears; the table shows how many more.
- **Leftovers:** none after any run (`explore snapshot` and `diff`).
- **Courses:** the parent's kinds 1 to 7 and 13 (flat gaps, the same gaps at other numbers, step-ups and drops,
  beams and turns, ceilings, hazards, shapes, leaving the course). Kinds 8 to 12 wait for M3 to M5.

## 9. Calls made here (approved with this document)

1. **Approach A** (§5).
2. **The old walk stays until M6.** The parent says the upgraded walk replaces the NPC walk. The NPC walk can climb
   a TrussPart; the follower cannot until M3. So through M2 to M5 the new follower is what `playtest walk` does by
   default, and the old one stays reachable through an option on the same action. The bench needs the old handler
   as its baseline in any case. M6 removes the option.
3. **Two slices** (§8).
4. **Built on PR #139.** M2 branches from `refactor/pathfinder-place`; that PR should be merged before M2a's PR.
5. **No route overlay.** Drawing the planned route in the 3D view (as in the 2026-11-14 demo) is not part of M2:
   in a followed run the character itself is what is seen.
6. **The bench may run several courses in one Play test**, as long as each run places the character at its start
   and sets that course's numbers before its clock starts. A single `playtest walk` call still starts its own test.
   Five runs of each course, one test each, would spend most of the bench's time starting and stopping Studio.
7. **The bench sets a course's numbers on the live Humanoid** (and Workspace.Gravity) before the clock starts. This
   is setup, like placing the character. The follower then reads them as it reads any character's.

8. **Mid-run number changes on the bench are written by the bench**, not by a course script: at a marked floor the
   harness sets the live Humanoid's WalkSpeed or JumpHeight. Speed pads that do this by themselves are M4.
9. **The follower is a library of its own**, outside the core's folder (§6). The parent's §8.1 put the follower's
   controllers in the core; the split keeps Crew's plan-only bundle small. Both stay plain Luau that an NPC could
   use later (parent goal 6).
10. **ControllerManager characters are reported as "unsupported character controller" in M2.** M0 found they are
    driven through `MovingDirection`, a different call from the default controls', so the parent's §5 applies.
11. **A jump under a ceiling is the character's own full jump** (§6), and the planner is corrected to the
    measurement. If the corrected model turns a bench course from reachable to impossible, the course's expected
    answer changes with it, and the PR says so.

Raised by the builder check (2026-11-14, a fresh reviewer) and settled above: the ceiling jump (11), mid-run changes
(8), script-judged hazards, streaming, the character in the reader's casts, the embed and the module location, the
report's channel, the start-of-run measurement (M2b), and Crew's bundle cap (§6).

## 10. Left to the builder

- Module names and layout within §6; how the modules reach the place and leave it; the runner's wiring.
- The follower's control law: the look-ahead, the approach speed, the air-steering controller, the settle rule, the
  deviation tolerance that triggers a re-plan, the stuck timer, the re-plan cap.
- The report's JSON shape within §7 and the tool's size limits; the option's name for the old walk; how the tool
  description pays for its new text.
- How the bench drives followed runs (an extension of `route-bench.mjs` or a second script) and how "try anyway"
  is switched on for the bench only.
- The bench's respawn points: its courses float far above the Baseplate spawn, so a course that tests a death
  needs a spawn of its own (for example the player's RespawnLocation set in setup), or no route back exists.
- The `goal` schema: a path, `[x,y,z]`, or a list of them; a list of three numbers is one point.
- Where a retry starts after a fall.
- R6: M0 found R6 lands ledges by climbing the face. Whether M2 follows R6 ledges that way or reports them is the
  builder's call on the bench's numbers.

## 11. Constraints carried over

- ASCII-only plugin and core sources; live locals in the plugin at or under 200 (193 today); the type-check baseline
  does not grow; selene clean; `embed.mjs --check` passes.
- Studio work happens only in the scratch place PF-Bench, never in the owner's places. The bench's server runs on
  its own port, never the shared broker's. The dev copy of the plugin is installed only after the owner's OK each
  time, because it loads into every open Studio window.
- No push, PR, merge, release or plugin sync without the owner's word.

## 12. Ledge limits by shape (added 2026-11-15, on the owner's "แก้ตามผลวัด")

M1 has one ledge limit: the apex plus `ledgeBonus` (1.8 for R15: 9.07 at the default jump). F14 and F15 measured
that the real limit depends on the ledge's shape, because the Humanoid climbs some edges and hangs on others.

**What changes.** Above the apex (`dh > rise`) the planner looks at the landing floor's edge and gives the jump
the limit of its shape; the track tells the follower the shape, and the follower has a second take-off for the
shape it must not face.

| shape of the landing edge | test (the column just behind the face, by `world:clear`) | highest ledge | follower |
|---|---|---|---|
| thin slab | solid for at most 1.2 under the top, then free air down to the take-off floor (or 6 under the top) | rise + 2.5 + its thickness | faces the edge, pushes once its top is over the ledge's top (F14) |
| wall | solid for 2.75 or more under the top, and nothing but air under the first air | rise + 1.8 (unchanged) | the same |
| other | everything else: 1.2 to 2.75 thick, a thin slab with something solid under it, a column that could not be read | rise + 1.2 | close (edge to edge at most 1.5): takes off 2.05 before the face, holds 1.5 before it and moves in once its feet are within 1.85 under the top; far: the flight as today |

**Calls made here.**

1. Limits sit inside the measured ones: thin 2.5 + thickness (measured 2.6), other 1.2 (measured 1.25), wall 1.8
   (F15's data agree with it at JumpPower 30, 50 and 75, so it stays).
2. The shape is read only above the apex. At or under it every shape is reached today (F15: slabs 1.6 to 2.5
   thick 3 of 3 up to 7.5), so those plans and runs do not change.
3. A thin slab has its limit at any distance the jump reaches. (First it was only for a close ledge; then the
   follower, on a build without that rule, reached 1-thick slabs 3, 5 and 6.5 studs away at 9.5, 10 and 10.5 up,
   3 of 3 each.)
4. R6 keeps its one number (3.6, M0) for every shape: F15 is R15 only.
5. A climb goes higher than the jump's arc, so for a thin slab the planner also checks that the body's box is
   free from the apex up to the ledge in front of the face.
6. Candidate search and the scan's height use the largest limit (rise + 2.5 + 1.2).
7. The route says the shape: a jump above the apex carries `ledge` (thin, wall, other), and the "studs up"
   blocker names the limit of that shape.
8. The proving ground's step courses are 1-thick slabs: they become 70, 90, 100 and 110 % of the thin limit, and
   wall and thick-slab courses are added beside them.

9. A close edge that isn't climbed needs a floor to stand on 2.05 before its face; with none it is reached only
   to the apex.

**Not in this change.** R6 by shape; walls with a slot under a thin lip below the apex (they are "other" above
it); the Crew bundle (it is rebuilt only on the owner's word, and this core is larger).

## 13. Flat gaps near the limit (added 2026-11-16, on the owner's "แก้ gate A/C ก่อน"; reworked the same day after the independent review the owner asked for)

**Why.** Gates A and C kept failing on flat gaps at 90 % of the limit (jump10_90, power50_90, walk24_90: 0 to
5 of 5 from bench to bench). Frame traces and a probe (F17) showed three causes, none of them the "fell" line:

- the follower took off 0.0 to 0.24 studs past the edge, often after a slowed frame, at 7.5 to 16 studs/s. A
  jump keeps the speed the body has, and near the limit a jump has about half a stud to spare;
- the planner's limit grew too fast with WalkSpeed: by 0.24 studs a stud/s, where the probe allows 0.041 to
  0.095 (M0 measured it with take-offs that frame lag had put past where the body stands). At 24 the 90 %
  course was a gap of 15.81, which the probe landed in 2 and in 4 tries of 5;
- a Play test's first second has frames of 60 to 140 ms, and a take-off can't be placed with those.

An independent review of the first version of this change (five readers and four checkers; 37 findings, all
confirmed) then found that it failed where frames are long but even (a steady 30 FPS), that the planner put a
backward jump over a gap narrower than the overhang, and that several numbers were stated more firmly than the
logs give them. This section describes the change as reworked. The facts note's F17 has the numbers as taken
again from the logs.

**What changes.**

1. The body stands with its centre to 0.5 past an edge at every speed measured (10, 16 and 24; the follower's
   window was 0.6 at 16 and 1.45 at 24). The window of an ordinary jump ends 0.05 short of that.
2. A jump near the limit (the planner's take-off point lies past the edge) needs every stud. Which rule sizes
   its run is decided once for the jump, as soon as eight frames have been seen:
   - *Frames come evenly* (the frame only one in ten outlasts is at most 1.6 x the median): the run is flat out
     and the jump is commanded on the first frame from which one more long frame could carry the centre past
     0.5. A long frame is that one-in-ten frame plus as much again as it lies over the median (a tenth at
     least). When one usual frame carries the body 0.375 studs or more (a steady 30 FPS from WalkSpeed 12,
     60 FPS from 23), the frame before the last is walked a little slower, so that it ends just short of that
     point and the last one, at full speed again, ends deep in the window. It is slowed only as much as a frame
     wins back (the ground changes the speed at 500 studs/s^2 or more).
   - *Frames don't* (a background Studio's 20 to 76 ms): the older sizing stays. It keeps the longest recent
     frame inside the window, at the price of speed, and now counts the distance braking takes. A body too
     fast to be kept inside even by braking jumps at once, a little early and at speed, rather than walk past
     the edge.
3. A walk hands over to the run-up of the jump after it as soon as one more frame could carry the body to the
   walk's end. With long frames a fast body walked through the whole window between two of them and never got
   a jump command.
4. No jump is commanded while the body still moves away from its landing (after a step back to the take-off):
   it would drift on in the air. A run-up begun beside its line first goes to a point far enough behind the
   edge to be at full speed again there.
5. Before it drives, a run waits until eight frames in a row come evenly (none longer than 1.6 x their median),
   2 s at most, and the follower starts with the frames seen in that wait: its first take-off is sized from
   them.
6. A run that walks off the take-off edge before its jump could be commanded says so: the summary names the
   frame that carried it past where it stands, and `failed.walked_off_ms` holds it.
7. The planner's overhang is 2.58 + 0.08 x (WalkSpeed - 16) from WalkSpeed 10 to 32, held at the 32 value above
   (it was + 0.24, held from 24): R15 3.22 at 24, R6 2.72 by the same slope. 0.08 is a pick inside the range
   the probe allows. The limit at WalkSpeed 16 does not change. Under 10 the line is followed down, and a
   WalkSpeed of 0 or less has no overhang (such a character reaches nothing). Near the limit the take-off and
   landing points lie half the overhang past each edge; over a gap narrower than the overhang, only as far as
   leaves the landing ahead of the take-off (the plan's jump pointed backwards there).
8. The fake body of the follower's tests follows the measurements: it stands to 0.5, a jump keeps its speed, the
   ground changes it at 600 studs/s^2, and a gap is landed by the rule fitted to the widest gaps the real
   character landed 5 of 5. Its standing signal never goes stale, and under 8.5 studs/s, for a rising body and
   for a higher or lower far floor it keeps kinder rules that were not measured (its header says so). A test
   holds the planner's overhang numbers equal in the three places they are written by hand.

**What is promised, and how far it was checked.** In Studio the first version (ef22980) passed gates A, B and
C: every followed course 5 of 5, and in a 10-run repeat of the 18 gap courses 89 of 90 at 75 to 90 % and 0 of
80 over the limit. Most frames of those runs were 6 to 11 ms; a third of the runs had a frame over 25 ms. The
rework has been run on the fake body only: it is not verified in Studio until the bench is run again. On the
fake body, flat gaps at 60, 75, 85 and 90 % of the limit, runs reached of 40, at WalkSpeed 16 / 24 / 32:

| Frames | 60 % | 75 % | 85 % | 90 % |
|---|---|---|---|---|
| 6 to 11 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 |
| steady 16.7 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 38 |
| steady 33.3 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 31 / 24 |
| 10 to 25 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 34 / 19 / 18 |
| 12 to 40 ms | 40 / 40 / 40 | 40 / 40 / 40 | 39 / 37 / 26 | 8 / 6 / 6 |
| 20 to 76 ms | 40 / 40 / 40 | 40 / 39 / 39 | 29 / 14 / 18 | 3 / 5 / 5 |

So gaps to 75 % are promised at every frame rate tried (39 of 40 at worst). Gaps at 85 % are promised with
steady frames or frames of 25 ms or less. Gaps at 90 % are promised with frames of 11 ms or less, with a steady
60 FPS, and with a steady 30 FPS at WalkSpeed 16 only. The first version reached 0 of 40 at 90 % (17 at 85 %)
with a steady 33.3 ms at WalkSpeed 24, and 27 of 40 at 75 % with 20 to 76 ms at WalkSpeed 32. The price of the
rework: with 20 to 76 ms at WalkSpeed 16 the 85 % gap went from 38 to 29 of 40.

**Not in this change.**

- Gaps over 90 %. From 90 to 94 % of the limit the probe landed 49 of 50 tries, and over 94 to 100 % 48 of 80:
  near 100 % the character lands a few in ten. The limit is not the widest gap it always clears, as the
  parent's section 8 words it. Plans still call that whole zone "hard", the same word as a jump at 65 %.
  Whether to name it apart is the owner's call: it changes what Crew is told.
- The overhang was measured on flat gaps only, and it moves every other limit with it: up-jumps, ledges,
  down-jumps and drops. At WalkSpeed 10 a ledge-zone limit is about 1 stud longer than before, at 24 about 1.3
  shorter. The bench's ledge courses run at WalkSpeed 16, where nothing changed.
- R6, and WalkSpeed under 10 or over 32, are not measured.
- A jump commanded on a stale standing signal. In some probe tries the signal was still true 0.8 to 2.1 studs
  past the edge, and a jump commanded there happens in the air (2 of 40 runs of the first version, both
  reached). The follower has no guard by geometry against it: no measurement says where a player's own jump
  still fires.
- A failed jump's report names the walk-off when there was one. It does not name the frame rate as a likely
  cause of other misses near the limit; `frame_ms` is in the report for that.
- A jump near the limit begun from a standstill at the edge has no run-up.
- These numbers were picked by hand or tuned on the fake body, not measured: eight frames and 1.6 x for
  "evenly", the long frame's margin, the 0.375-stud threshold and the pace of the shortened frame, the 2 s
  wait, the tolerance of 1 stud/s for "still moving away", and the window's 0.05 margin.
