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

## 13. Flat gaps near the limit (added 2026-11-16, on the owner's "แก้ gate A/C ก่อน"; reworked the same day after the independent review the owner asked for, and twice more after the checks of the rework)

> Since section 14 (2026-11-16) the follower's take-off rules are section 14's: rules 1 and 2 below and the
> fake body's "stands to 0.5" in rule 8 are replaced there, after the Studio bench of this section's last
> version failed its gates. The planner's part (rule 7), rules 3 to 6 and the numbers of this section stand as
> the record of what was built and measured then.

**Why.** Gates A and C kept failing on flat gaps at 90 % of the limit (jump10_90, power50_90, walk24_90: 0 to
5 of 5 from bench to bench). Frame traces and a probe (F17) showed three causes, none of them the "fell" line:

- the follower took off 0.0 to 0.24 studs past the edge, often after a slowed frame, at 7.5 to 16 studs/s. A
  jump keeps the speed the body has, and near the limit a jump has about half a stud to spare;
- the planner's limit grew too fast with WalkSpeed: by 0.24 studs a stud/s, where the probe allows 0.041 to
  0.095 (M0 measured it with take-offs that frame lag had put past where the body stands). At 24 the 90 %
  course was a gap of 15.81, which the probe landed in 2 and in 4 tries of 5;
- a Play test's first second has frames of 60 to 140 ms, and a take-off can't be placed with those.

The first version of this change (ef22980) passed the bench in Studio. Three rounds of independent review
followed, before anything was pushed:

- A review of the first version (five readers and four checkers; 37 findings, all confirmed) found that it
  failed where frames are long but even (a steady 30 FPS), that a fast body walked through the take-off window
  with a background Studio's frames, that the planner put a backward jump over a gap narrower than the
  overhang, and that several numbers were stated more firmly than the logs give them. The follower's take-off
  rules were reworked (18fc86a).
- A check of that rework (four checkers, each finding verified by another; 34 findings, 30 confirmed) found
  that the rework itself broke three things the first version did: the first jump after a Play test's start-up
  frames, a sharp turn into a jump with long even frames, and a run whose frames turn short on the last studs.
  It also found that the planner still mis-planned up-jumps close ahead at a low WalkSpeed, and more numbers
  that the logs don't give. A second fix pass followed (1aacd85).
- A check of the second fix pass (the same shape; 25 findings, 24 confirmed, none critical) confirmed its fixes
  and both tables below, and found one more thing of its own making: a rule that read two long frames in a row
  as frames that had turned long, which cost gaps at 90 % after a double hitch. That rule is gone. It also
  found, in all versions, that slabs 1.5 to 2 thick close ahead are planned and not completed on the fake body
  (the last part of this section).

This section describes the change after all three. Every version after the first has run on the Luau CLI and
the fake body only. The facts note's F17 has the numbers as taken again from the logs.

**What changes.**

1. The body stands with its centre to 0.5 past an edge at every speed measured (10, 16 and 24; the follower's
   window was 0.6 at 16 and 1.45 at 24). The window of an ordinary jump ends 0.05 short of that.
2. A jump near the limit (the planner's take-off point lies past the edge) needs every stud. Which rule sizes
   its run is asked on every frame, from all the frames seen by then (the rework decided it once, from the
   first eight: the noisiest estimate, kept for the whole jump):
   - *Frames are short* (1.25 x the frame only one in ten outlasts is at most 25 ms: the bench's Studio, a
     steady 60 FPS; the first version's rule) *or come evenly* (that frame is at most 1.6 x the usual one: a
     steady 30 FPS). The run is flat out, and the jump is commanded on the first frame from which one more
     long frame could carry the centre past 0.5, when the body has 0.8 of its speed along its line or more. A
     body at that point without the speed (it still turns onto the line, or began by the edge) is left to the
     other rule for that frame. The usual frame is the middle of the recent ones (the mean of the two middle
     ones, or of the two beside the middle one), and a long frame is the one-in-ten frame plus as much again as
     it lies over the usual one (a tenth at least): a hitch, or two in a row, is in neither. When one usual
     frame carries the body 0.375 studs or more (at a steady 30 FPS from WalkSpeed 11.25, at 60 FPS from 22.5),
     the frame before the last is walked a little slower, so that it ends just short of the launch point and
     the last one, at full speed again, ends deep in the window; only when braking can end it there, and only
     as slowly as a frame wins back.
   - *Frames are long and uneven* (a background Studio's 20 to 76 ms): the older sizing. It walks no faster
     than keeps the longest recent frame inside the window, counting the distance braking takes. That costs
     speed, and the air gives speed back only at about 100 studs/s^2 (F3): slowing by a stud/s keeps that
     frame's length in studs of the window, and costs the jump (speed - pace) / 100 studs. So under the pace
     `speed - 100 x the longest recent frame` slowing costs more reach than it keeps, and from there the body
     jumps at once, before the window, at the speed it has. Only while it moves along its line, and only for a
     jump that does not rise onto its floor (one that does must leave from where it was planned to, or it
     meets the floor's face). The longest recent frame is 1.3 x the longest of the last 45, and 30 ms at
     least. Without that rule a fast body with long frames walked through the window, and a body sized for
     long frames that no longer came crawled to the edge at 5 studs/s.

   With a jump a frame after its command (the fake's test mode) the run is flat out only on short frames.
3. A walk hands over to the run-up of the jump after it as soon as one more frame could carry the body to the
   walk's end. With long frames a fast body walked through the whole window between two of them and never got
   a jump command.
4. No jump is commanded while the body still moves away from its landing (after a step back to the take-off):
   it would drift on in the air. A run-up to a jump near the limit begun beside its line first goes to a point
   far enough behind the edge to be at full speed again there.
5. Before it drives, a run waits until eight frames in a row come evenly (none longer than 1.6 x their median),
   2 s at most. The follower starts with the newest eight frames of that wait (the stretch that ended it, or
   its last frames when it timed out), so a first jump near the limit is sized from them. The rework kept the
   frames before them too, the start-up's, and the first jump was then crawled into and fell. The eight count
   for the longest frame as well only when the wait needed no more than them. A stretch that had to be waited
   for is the evenest of many: the longest frame then stays the assumed 75 ms (or the longest of the eight, if
   that is longer) until 12 frames of the drive have been seen, as in the first version.
6. A run that walks off the take-off edge before its jump could be commanded says so: the summary names the
   frame that carried it past where it stands, and `failed.walked_off_ms` holds it. A body seen off the ground
   before the edge has not walked off it, and its fall is not put down to a frame.
7. The planner's overhang is 2.58 + 0.08 x (WalkSpeed - 16) from WalkSpeed 10 to 32, held at the 32 value above
   (it was + 0.24, held from 24): R15 3.22 at 24, R6 2.72 by the same slope. 0.08 is a pick inside the range
   the probe allows. The limit at WalkSpeed 16 does not change. Under 10 the line is followed down, and a
   WalkSpeed of 0 or less has no overhang (its limit is 0, and any gap is 999 % of it). Near the limit the
   take-off and landing points lie half the overhang past each edge; over a gap narrower than the overhang,
   only as far as leaves the landing ahead of the take-off (the plan's jump pointed backwards there). Not for
   an up-jump, more than a step high, onto a floor so close that the body would touch its face from that
   take-off point: it keeps its own take-off point, clear of the face, and its landing point on the floor.
   Those two points need more than the walk speed only at a WalkSpeed of about 15 or less: of 552 plans swept
   (WalkSpeed 4 to 32, gaps, walls, slabs, drops) 78 changed, all at WalkSpeed 4 to 10, and none at 12 or over.
8. The fake body of the follower's tests is built on the measurements: it stands to 0.5, a jump keeps its
   speed, and a gap is landed by a rule with two fitted constants, through the widest gaps the real character
   landed in every try at WalkSpeed 10, 24 and 32 and a gap it landed 14 of 15 at 16. A body that missed by
   that rule is not taken up onto the floor afterwards. Where it is not measured, its header says so: its
   ground changes the speed at 600 studs/s^2, one value picked inside the 125 to 930 the traces show and never
   under the follower's 500, so a real body can brake more slowly than the fake's; its standing signal never
   goes stale, and is probed at 9 points, which at the corner of a turned platform can call a body off its
   floor that is within half a stud of it; and under 8.5 studs/s, for a rising body and for a higher or lower
   far floor it keeps kinder rules. A test holds the planner's overhang numbers equal in the three places they
   are written by hand.

**What was checked, and what it shows.** In Studio the first version (ef22980) passed gates A, B and C: every
followed course 5 of 5, and in a 10-run repeat of the 18 gap courses 89 of 90 at 75 to 90 % and 0 of 80 over
the limit. Most frames of those runs were 6 to 11 ms; a third of the runs had a frame over 25 ms. The logs hold
each run's shortest, mean and longest frame only, and some runs had a mean of 15 to 19 ms: a usual frame of 16
ms or more is not ruled out. No Studio run has used any version after the first: the bench has to be run again
before any of them counts as verified.

On the fake body, flat gaps at 60, 75, 85 and 90 % of the limit, runs reached of 40 (40 seeds, each start a
little farther back; every run begins after a wait for eight even frames of its own kind, as a later run of a
Play test begins; the first run, with start-up frames before them, is in the second table), at WalkSpeed
16 / 24 / 32. This version, and the first version in brackets where it differs:

| Frames | 60 % | 75 % | 85 % | 90 % |
|---|---|---|---|---|
| 6 to 11 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 |
| steady 16.7 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 38 (40 / 36 / 32) |
| steady 33.3 ms | 40 / 40 / 40 | 40 / 40 / 40 (40 / 40 / 33) | 40 / 40 / 40 (40 / 17 / 9) | 40 / 31 / 24 (38 / 0 / 9) |
| 10 to 25 ms | 40 / 40 / 40 | 40 / 40 / 40 | 40 / 40 / 40 (40 / 40 / 36) | 33 / 15 / 19 (16 / 34 / 23) |
| 12 to 40 ms | 40 / 40 / 40 | 40 / 40 / 40 (40 / 40 / 38) | 40 / 40 / 39 (40 / 39 / 25) | 5 / 7 / 4 (17 / 12 / 8) |
| 20 to 76 ms | 40 / 40 / 40 (40 / 40 / 35) | 40 / 39 / 40 (40 / 38 / 27) | 40 / 36 / 31 (38 / 18 / 18) | 4 / 3 / 5 (6 / 6 / 6) |

On the fake, then: gaps to 75 % were reached in every run but one (39 of 40 with 20 to 76 ms at WalkSpeed
24). Gaps at 85 % were reached 40 of 40 with short frames, steady frames and 10 to 25 ms, and 31 to 40 of 40
with the longer uneven ones, where the first version reached 18 at WalkSpeed 24 and 32. Gaps at 90 % were
reached 40 of 40 with frames of 11 ms or less, with a steady 60 FPS at WalkSpeed 16 and 24 (38 at 32), and with
a steady 30 FPS at WalkSpeed 16 only (31 and 24 at 24 and 32: one frame there carries the body 0.8 and 1.07
studs, more than the 0.5 it stands on). With uneven frames over 11 ms a 90 % gap is a lottery: 3 to 33 of 40 in
this version, 6 to 34 in the first. The first version's slow take-off inside the window does better there in
some cells (12 to 40 ms: 17 / 12 / 8 against 5 / 7 / 4; 10 to 25 ms at WalkSpeed 24: 34 against 15) and worse
in others (10 to 25 ms at WalkSpeed 16: 16 against 33). These are counts on the fake body, not promises for
Studio.

The first version, the rework and this version were also run side by side on 609 courses, 20 runs each. Runs
reached, of 20 a course:

| Courses | Courses x frames | First version (ef22980) | Rework (18fc86a) | This version |
|---|---|---|---|---|
| Flat gaps (WalkSpeed 16 to 32 from two starts, 10 from one), and a gap 6 across and 4 up | 165 | 2670 | 2888 | 2972 |
| Start-up frames before the wait's even ones | 108 | 1800 | 905 | 2120 |
| A sharp turn into the jump | 90 | 1425 | 1528 | 1667 |
| Frames that change on the last studs | 48 | 498 | 460 | 527 |
| A run begun beside its line | 36 | 421 | 587 | 608 |
| Two gaps in a row | 36 | 512 | 598 | 659 |
| One long frame, or two in a row, among short ones | 60 | 881 | 889 | 919 |
| Walls, slabs and drops | 54 | 1013 | 1014 | 1012 |
| A jump a frame after its command | 12 | 220 | 220 | 220 |
| All | 609 | 9440 | 9089 | 10704 |

This version reaches the most runs in every group but one: on the walls, slabs and drops it reaches 1012 of
1080 against 1013 and 1014, and 100 runs a course showed no difference there (the up-jump onto a slab 2 thick:
with frames of 6 to 11 ms 100, 94 and 95 of 100 at WalkSpeed 10, 16 and 32 for the first version and for this
one alike; with 20 to 76 ms 97, 96 and 90 against 97, 95 and 89). Course by course it is behind the first
version in 29 of the 609 and behind the rework in 6. Those are gaps at 85 and 90 % with frames over 11 ms that
don't come evenly (three of them after a sharp turn, one begun beside its line), frames that turn long on the
last studs, two frames of 60 ms in a row right at the edge, and the two slab courses above. Twenty-seven of the
29 differ by 1 to 3 runs of 20; the two largest are 11 against 5 and 16 against 10 (gaps at 90 % with 12 to 40
ms at WalkSpeed 16 and with 10 to 25 ms at 24; from the other start those are 0 against 4 and 1 against 12).
The first version is behind this one in 115 courses. (The second fix pass reached 10718: the 14 runs between
are the courses whose frames turn long, which its two-frames rule won.)

**Not in this change.**

- Gaps over 90 %. From 90 to 94 % of the limit the probe landed 49 of 50 tries, and over 94 to 100 % 48 of 80:
  near 100 % the character lands a few in ten. The limit is not the widest gap it always clears, as the
  parent's section 8 words it. Plans still call that whole zone "hard", the same word as a jump at 65 %.
  Whether to name it apart is the owner's call: it changes what Crew is told.
- Gaps at 85 and 90 % with frames longer than 11 ms that don't come evenly. The tables have them: no rule lands
  them every time, and which rule lands more depends on the speed and on where the run began. At WalkSpeed
  16 and 24 the first version's slow take-off inside the window landed some 90 % gaps that the flat-out run
  now misses (12 to 40 ms at 16: 11 against 5 of 20 from one start, 0 against 4 from the other; 10 to 25 ms at
  24: 16 against 10, and 1 against 12).
- Frames that turn long on the last studs (a Studio window that went to the background). Nothing reads that in
  time: with frames of 6 to 11 ms that turn to 20 to 76 ms a stud before a gap at 75 %, 3 runs of 20 land and 17 walk
  off the edge on a frame of up to 76 ms (the first version 4, the rework 3); 3 studs before it, 12 land. A rule that read two long frames in a row as that change landed 14 of 20 there, and
  jumped up to 0.9 studs early after two hitches in a row (0 and 6 of 20 where 20 land without it); it was
  taken out again.
- Up-jumps onto an edge that isn't climbed (a slab 1.3 to 2.75 thick) that the planner does not give its step
  back: a slab whose top is below the jump's apex, or one more than 1.5 across. On the fake the body rises
  within the edge's reach and hangs there. With frames of 6 to 11 ms, of 450 plans called reachable at
  WalkSpeed 16 (walls and slabs 0.5 to 3 thick, 6 to 9 up, 0.6 to 2.5 across) 41 were not completed every time
  and 25 in 2 runs of 10 or fewer, all of them slabs 1.5 and 2 thick (30, 37 and 48 at WalkSpeed 20, 24 and
  32); a slab 1.5 thick, 6 up and 0.6 across reached 0 of 20, and 20 of 20 with 20 to 76 ms. The same in all
  versions, and at every WalkSpeed from 4 up. The Studio bench has no such course: its thick slabs are above
  the apex and get the step back, where F15 measured the trap. Whether the real character hangs on a lower
  slab needs a probe in Studio. An up-jump from a step back onto a slab 2 thick, 7 up and 1 across, also
  fails with steady frames of 33 ms in every version (0 of 100; 94 to 100 with 6 to 11 ms).
- The overhang was measured on flat gaps only, and it moves every other limit with it: up-jumps, ledges,
  down-jumps and drops. At WalkSpeed 10 a ledge-zone limit is about 1 stud longer than before, at 24 about 1.3
  shorter. The bench's ledge courses run at WalkSpeed 16, where nothing changed.
- R6, and WalkSpeed under 10 or over 32, are not measured. On the fake, rule 7's change to close up-jumps is
  better or equal for R15 from WalkSpeed 4 up (of 738 changed plans in the checker's sweeps 447 better, 283
  equal, 8 mixed, none worse); at WalkSpeed 2 and 3, 11 of 210 changed plans got worse (far up-jumps that
  needed the split: 20 of 20 before, 0 now), and for R6, which has no step back, 8 of 240 at WalkSpeed 4 to 8
  (close slabs at WalkSpeed 6 that the rework's plan happened to land). At WalkSpeed 40 with 20 to 76 ms
  frames two zig-zag courses reach 2 and 1 runs of 20 fewer than with the rework's "runaway" jump. At
  WalkSpeed 16 a slab 2 thick, 8.0 up and 1.8 or 2.0 across (95 % of its limit) is reached less often since
  the rework than by the first version (0 and 3 of 20 with frames of 6 to 11 ms against 5 and 7).
- A jump commanded on a stale standing signal. In some probe tries the signal was still true 0.8 to 2.1 studs
  past the edge, and a jump commanded there happens in the air (2 of 40 runs of the first version, both
  reached). The follower has no guard by geometry against it: no measurement says where a player's own jump
  still fires.
- A standing signal that drops for a frame during a run-up. The follower then takes the body as off its floor
  and gives the jump up, as it always did; the run-up now begins earlier (rule 3), so there is more of it for
  that to happen in. Nothing says whether Studio's signal does that: the next bench run will show it as jumps
  given up before the edge.
- A failed jump's report names the walk-off when there was one. It does not name the frame rate as a likely
  cause of other misses near the limit; `frame_ms` is in the report for that.
- A jump near the limit begun from a standstill at the edge has no run-up.
- With a jump a frame after its command (the fake's test mode) and long frames, gaps at 90 % are landed at
  WalkSpeed 10 and mostly at 16, and not above (the rework's flat-out run landed some at 24 to 50).
- These numbers were picked by hand or tuned on the fake body, not measured: eight frames and 1.6 x for
  "evenly", 25 ms for "short", the long frame's margin, 0.8 of the speed for a flat-out jump, the 0.375-stud
  threshold and the pace of the shortened frame, 500 studs/s^2 for the ground in the follower and 600 in the
  fake (F17 c saw 125 to 930, by how far off the command is), half the speed across the line for "along its
  line", the 2 s wait, the tolerance of 1 stud/s for "still moving away", and the window's 0.05 margin. The
  pace floor uses the planner's 100 studs/s^2 for the air (F3 measured 76 to 146).

## 14. Take-offs by what a frame does to a standing body (added 2026-11-16, on the owner's "แก้เลย", after the Studio bench of section 13's rules failed its gates)

**Why.** The Studio bench was run again on section 13's last version (932a5a9), as that section said it had to
be. It failed: gate A (jump10_90 2 of 5, power50_90 2 of 5, off_baseplate 3 of 5; 148 of the 160 gated runs
reached) and gate C; gate B passed (0 of 40 over the limit). The machine was loaded that day (CPU about 80 %
of 12 threads, four to six other Studio windows): the longest frame was 50 ms or more in 111 of 215 runs,
against 29 of 220 in the bench the first version (ef22980) had passed. Five of the 12 misses were runs with no
character within 15 s, not falls.

A control on the same machine, the dev copy alternated between the two versions with a frame trace, 100 runs
each on five courses: 932a5a9 reached 87, fell in 10 and did not attempt 3; ef22980 reached 78, fell in 21 and
did not attempt 1. So under that load the rework is not shown to be worse than the first version overall. It
is not shown to be better either: most of the difference in falls is one of the four rounds, where the first
version's block also had the heavier frames, and on jump10_90 the rework fell as often (4 of 19 against 3 of
20). Neither lands gaps at 90 % every time. No run was made on a quiet machine: a regression there is not
ruled out.

The traces show how each version lost its jumps. ef22980 braked for the longest frame it had seen and took off
slowly (19 of its 21 falls at 1.1 to 10.1 studs/s). 932a5a9 jumped before the edge at WalkSpeed 24 (4 falls,
0.64 to 1.2 studs before it), took off slowly (4), and fell twice at full speed. Both held the body back for
the same reason: a long frame might carry it past 0.5 studs, "where it still stands" (section 13, rule 1).

A probe (F18) then measured what a long frame does to a standing body, on that loaded machine:

- A frame simulates 1/15 s at most. However long it took, it moved the body WalkSpeed / 15 studs at most.
- Whether the body stands through a frame is decided as the frame begins. Seen standing 0.34 studs or less
  past the edge, it stood through the next frame every time (92 of 92; 34 of those frames lasted 60 ms or
  more), and ended it standing on nothing, as far as 2.13 studs past the edge at WalkSpeed 32. Seen 0.42 or
  more past the edge, it was in the air a frame later every time (93 of 93).
- A jump by ChangeState(Jumping), the follower's way, commanded on a step that sees the body standing, was
  taken every time (3 of 3 in the probe, and all 196 traced runs of the control; the farthest 1.11 past the
  edge).

So "it stands to 0.5" was a misreading: the last step that sees the body standing lies 0.40 or more past the
edge, by a frame's travel at most. A flat take-off needs no frame to end at a given place, and nothing has to
be braked for one. The braking and the early jumps cost what they were meant to save.

What F18 does not have: of the 34 long frames that the body stood through, 20 began at the edge or before it,
7 up to 0.2 past it and 7 from 0.2 to 0.34 past it, and those 14 were all at WalkSpeed 10 and 16. At WalkSpeed
24 and 32 no long frame was seen to begin past the edge and inside 0.34 (of the seven long frames at those
speeds six began at the edge or before it, and one 2.13 past it, which dropped the body). And a jump commanded
more than 0.34 past the edge with a long frame right after it was tried twice. The rules below lean on both.

**What changes.**

1. Rules 1 and 2 of section 13 go. Where only the edge limits a take-off (every jump but an up-jump with a
   latest point to leave from, rule 3 below), there is no far end to command the jump before, and no frame is
   braked for: the jump is commanded on the first step that sees the body at the edge or past it (the edge, as
   before, not the planner's take-off point, which lies a quarter stud before it for such a jump).
   A jump near the limit (the planner's take-off point lies past the edge) is run flat out and commanded on
   the first step that sees the body standing 0.3 studs or more past the edge. 0.3 is inside the 0.34 from
   which every measured frame was stood through: by F18 a step that sees the body nearer than that is followed
   by one that sees it standing. The take-off then lies between 0.3 and 0.3 plus one frame's travel past the
   edge (at most WalkSpeed / 15: 1.07 studs at 16, 1.6 at 24, 2.13 at 32), at full speed.
   Gone with them: telling short and even frames from long uneven ones, the launch point one long frame
   before 0.5, the 0.8 of the speed a flat-out jump waited for, the shortened frame before the last, and the
   early jump of a body that would have to slow more than the air gives back.
2. A body seen standing 0.3 or more past the edge, and not moving back, is jumped there and then even when it
   is beside its line (it came out of a sharp turn, or began by the edge): the jump keeps its speed and is
   steered in the air, and the other way is to walk off. Not for an up-jump.
3. An up-jump (more than half a stud up, from a take-off point at the edge or before it) keeps a latest point
   to leave from, before its ledge, and the frames before it are still walked no faster than keeps the longest
   recent frame short of that point. Where that point lies nearer the edge than 0.45, the rules for a floor
   close ahead apply as before (the jump rises in front of the ledge, a body too close steps back first, and
   the speed is held so that the frame it jumps on and the drift after it don't carry it under the floor).
   0.45 was the far end of section 13's window: the same up-jumps get these rules as before.
4. In the air the time is counted as the body is moved: 1/15 s a frame at most. A jump near the limit aims
   three quarters of a stud inside its landing edge, where an ordinary jump's landing point lies (it aimed 4
   studs past its landing point: never braked). Taken from where it was planned to, that is farther than the
   body gets, and it flies flat out as before. Taken later, after a long frame carried the body past the edge
   first, it brakes for a landing that is small. Without this a late take-off flew over a landing 1.6 deep
   (14, 4, 15 and 0 runs of 20 in the four cases the tests have; 20 each with it).
5. With a jump a frame after its command (the fake's test mode; in Studio a jump is at once), the command is
   given on the first step from which a frame like the longest lately would carry the body to its take-off
   point.
6. Kept from section 13: a walk hands over to the run-up as soon as one more frame could carry the body to its
   end (rule 3); no jump while the body still moves away from its landing, and a run-up to a jump near the
   limit begun beside its line first goes behind the edge (rule 4); the wait for eight even frames before a
   run (rule 5); the walk-off report (rule 6; its sentence still says a frame "carried it past where it
   stands", and the frame it names is the one the body was seen off its floor on, which by F18 is the frame
   after the one that carried it there); the planner's overhang and take-off points (rule 7). Nothing in the
   planner changes here.
7. The fake body of the follower's tests (replacing "stands to 0.5" in rule 8): a frame simulates 1/15 s at
   most; whether the body stands through a frame is decided once, as the frame begins, by a floor within 0.34
   of its centre (probed under the centre and at 16 points around it); a body that is held keeps its height
   for the whole frame wherever that carries it, and one that is not falls from the frame's first instant; a
   jump commanded on a step that sees it standing is taken. It drops at 0.34, the near end of the band where
   Studio went either way (0.34 to 0.42). Where it goes past the measurement, its header says so: it holds at
   every WalkSpeed and takes a jump however far a frame has carried the body; a held body that crosses a gap
   steps onto a far floor up to 2.0 higher or lower, as a walk would; a body that lands in the middle of a
   frame is held for the rest of it, past the floor's far edge too; and it does not model the few ms (up to
   15) that a short frame after a long one simulates over its own length. Its standing signal still never
   goes stale.

The longest recent frame that an up-jump is paced for is not cut to 1/15 s, though a frame moves the body no
longer than that. Cut, a close up-jump onto a thick slab approached faster and hung on the edge on the fake;
the only Studio runs of those shapes had slow approaches (below), so the slower pace stays until that is
measured.

**What was checked, and what it does not show.** Nothing in this section has run in Studio. The tests were
written first: 21 checks failed against section 13's rules on the new fake body and pass now. The follower's
five test files hold 297 checks (jump 141, fake body 77, walk 24, failures 23, report 32).

The three versions side by side on the fake body as it is now, 20 runs a course (the first two columns are
section 13's first and last version; its table was counted on the fake that stood to 0.5):

| Courses | Courses x frames | First version (ef22980) | Section 13's last (932a5a9) | This version |
|---|---|---|---|---|
| Flat gaps (WalkSpeed 16 to 32 from two starts, 10 from one), and a gap 6 across and 4 up | 165 | 2685 | 2918 | 3300 |
| Start-up frames before the wait's even ones | 108 | 1800 | 2120 | 2160 |
| A sharp turn into the jump | 90 | 1468 | 1670 | 1775 |
| Frames that change on the last studs | 48 | 638 | 661 | 960 |
| A run begun beside its line | 36 | 423 | 606 | 717 |
| Two gaps in a row | 36 | 573 | 656 | 720 |
| One long frame, or two in a row, among short ones | 60 | 1167 | 1180 | 1200 |
| Walls, slabs and drops | 54 | 1005 | 1004 | 1015 |
| A jump a frame after its command | 12 | 220 | 216 | 240 |
| Section 13's courses | 609 | 9979 | 11031 | 12087 |
| Landings 1.6, 2.5 and 4 deep behind gaps at 60 to 80 % (WalkSpeed 16 and 32) | 72 | 1330 | 1177 | 1440 |
| Gaps at 60 to 90 % with frames of 20 to 300 ms, and with one frame in eight of 60 to 400 ms | 24 | 330 | 259 | 480 |
| All | 705 | 11639 | 12467 | 14007 |

This version misses 93 runs of 14,100: 65 on the slabs (the up-jumps onto thick slabs of section 13's last
part; the other two versions miss 66 and 65 there), 25 after a sharp turn and 3 begun beside the line. Course
by course it is behind another version in 3 of the 705, by one run of 20 each (a sharp turn and a start beside
the line at WalkSpeed 32 with frames of 20 to 76 ms, and a slab 2 thick). These are counts on a fake body that
holds as F18 measured: they say the rules do what they were written to do there, and no more than that. The
review below found courses outside this grid where this version is behind.

The control's frames, replayed. The 157 traced runs of flat gaps from the control gave their real frame
sequences to the fake body, on a copy of the bench's gap course. The first version reached 128 (33 take-offs
under 0.95 of the speed), section 13's last version 132 (20 jumps before the edge), this version 157 (none
before the edge, none slow, no walk-off). This shows where and how fast each version takes off under frames
that Studio really produced. It shows nothing about the physics: the fake supplies the standing, the jump and
the landing.

What if the hold is weaker than measured? The new rules lean on long frames that begin past the edge being
stood through; the old ones did not, and F18 has such frames at WalkSpeed 10 and 16 only (above). A fake body
whose long frames (60 ms or more) are stood through only when they begin with a floor within H of the centre,
on 324 of the courses (6,480 runs):

| H | First version | Section 13's last | This version | This version's walk-offs |
|---|---|---|---|---|
| 0.2 | 5324 | 5386 | 6400 | 80 |
| 0.1 | 5322 | 5386 | 6369 | 111 |
| 0 (only under the centre) | 5309 | 5378 | 6327 | 153 |

So even if a long frame is stood through only when it begins before the edge, this version reaches more runs
in all than the other two. Course by course it is then behind another version in 18, 27 and 29 of the 324 (H
0.2, 0.1 and 0), by up to 4 runs of 20, most of them courses with frames of 20 to 300 ms or the loaded
machine's. And it walks off the edge in 153 runs where section 13's last version does in 9: that is the bet
this change makes, and the fake cannot settle it.

**The fake's numbers pass no gate.** The fake body was rebuilt from F18 and the rules were written from F18: on
the fake they cannot walk off a straight edge, by construction. A design critique before the change (three
readers; 28 findings) said so first, and it is why the probes below came before these rules counted as
verified.

**In Studio, 2026-11-26, on a quiet machine** (CPU 1 to 7 %, the machine's own frames 5 to 10 ms; the facts
note's last bullet has the counts). Probe A: a long frame (60 to 400 ms, burnt by the probe) that began with
the body past the edge and within 0.34 of it left it standing 73 times of 73, 29 of 29 at WalkSpeed 24 and 29
of 29 at 32; begun 0.42 or more past the edge it dropped 23 of 23. Probe B: a jump commanded on a step that
saw the body standing rose in full 77 times of 77, 60 of them commanded more than 0.34 past the edge with a
frame of 102 to 256 ms right after, 12 a stud or more past it. Probe C: the rule on gaps at 90 % (WalkSpeed
16, 24 and 32) landed 96 of 96, with take-offs from 0.32 to 2.37 past the edge. Then the full bench at
5e97075: gates A, B and C pass (159 of the 160 gated runs reached; the other had no character within 15 s),
0 of 55 over the limit, the old walk's courses all cleared, no leftovers
(`docs/superpowers/notes/pathfinding-bench/m2a-follow.md`). What this does not cover: the control against
the earlier versions was not run (the bench passing made it less needed, and it rewrites the dev copy in
every open Studio window); the two courses the review asks for below were not built; a loaded machine was
not tried again with these rules; and tries of one probe case repeat almost exactly (the body moves in
steps of WalkSpeed / 240), so the probes hold fewer independent samples than tries.

**What the review of the change found** (four independent readers of the diff, each finding checked by a
sceptic: 30 findings, 26 confirmed, 3 refuted, 1 unclear). The numbers and wording it corrected are corrected
above and in the facts note. Two findings are courses where this version is behind section 13's last on the
fake body. Neither is fixed here:

- *A take-off edge that is not square to the jump's line.* The follower measures how far past the edge the
  body is along the jump's line, from one point of the edge. Beside its line at a slanted edge, the real edge
  is nearer than that. Section 13's braking brought the body to the edge slowly and hid this. With an edge
  turned 40 degrees, a gap at 50 %, WalkSpeed 32 and steady frames of 62 to 67 ms the body arrives 0.7 to 1
  stud beside its line and is not commanded in time: 0 of 20 against 20 of 20 (two starts); with frames of 55
  to 76 ms 15 against 20; with 20 to 76 ms 19 against 18. Over the reviewer's sweeps of slanted edges: 1658
  against 1698 runs on 90 courses, and 5621 against 5657 on 324 courses with long frames (behind in 16
  courses, ahead in 6). The fix is to know the real edge under the body: the planner giving the edge's
  direction with each jump, or the client reading the floor under the character. That is a change of its own.
- *A jump planned under a low ceiling that ends over the gap.* The plan counts on the ceiling to cut the jump
  short. A take-off a frame's travel late can be past the ceiling's end: the body then jumps its full height,
  flies longer than planned, and the air phase, which steers by the planned time, overshoots or drifts off
  the landing. On 288 ceiling courses (WalkSpeed 16, 24 and 32; the ceiling 3.5 and 4.78 over the head; gaps
  at 70 and 90 % of the limit under it; the ceiling ending 1, 1.5, 2 or 8 studs past the edge; six kinds of
  frames; 20 runs each) section 13's last version reaches 5003 runs and this version 5195, but single courses
  go either way by all 20 runs: at WalkSpeed 32 with the ceiling 3.5 over the head, a gap at 70 % and the
  ceiling ending 1.5 past the edge, steady frames of 60 and 67 ms give 0 of 20 against 20; the ceiling ending
  1 past the edge with frames of 60 ms gives 20 against 0. Giving such jumps section 13's window and early
  jump back was tried: 5209 runs, the same courses traded the other way (behind this version in 8 of the 288,
  by up to 20 runs). It was not taken. What would help is an air phase that copes with a flight longer than
  planned, or a plan that knows where its ceiling ends.

Smaller things it confirmed, left as they are: with a jump a frame after its command (the fake's test mode
only) one long frame among the last 45 makes the command come a hitch's travel early (1339 against 1530 runs
on 180 courses with one hitch); the launch of rule 2 also fires for a body that stands still 0.3 or more past
the edge beside its line on a floor that runs on there, which needs a start off the plan; in both versions an
up-jump that the fake lands within one frame of 1/15 s is jumped a second time; and nothing in the tests
pins the 0.45 of rule 3, while rule 2 and the pacing of an up-jump are each held by one check.

**To verify in Studio** (needs the owner's word: the dev copy of the plugin loads into every open Studio
window, and the machine must have no other load):

- *Probe A, the hold where it was not measured.* The standing probe (`standprobe.luau`) at WalkSpeed 24 and 32
  with a burnt frame of 60 ms or more beginning 0.0 to 0.34 past the edge (and at 16 beginning 0.25), 20 kept
  tries a speed. Pass: every such frame leaves the body standing.
- *Probe B, the jump after a late command.* ChangeState(Jumping) commanded 0.45 past the edge with a burnt
  frame right after it, at WalkSpeed 16, 24 and 32, and 0.6 past it at 32, 8 tries each. Pass: every jump
  rises (7.0 studs or more).
- *Probe C, the rule itself.* The gap-jump probe with a burnt frame half a stud before the edge, on gaps at
  90 %, on a quiet machine.
- *The control.* This version (N), the first version (E) and section 13's last (P) in counterbalanced order (a
  Latin square over six rounds, or one bench build that carries all three and picks one a run), 20 runs each
  for N and E on walk24_90, jump10_90, power50_90, walk10_90, jump5_90, gravity98_90, starterplayer_speed and
  gap_85. Every step's frame time is logged, with the host's CPU load and the number of Studio processes.
  Judged on quiet runs only (no frame over 34 ms from a second before the take-off to the landing, a median of
  17 ms or less).
- *Mechanism checks, no tolerance.* No walk-off. Every flat-out take-off at 0.95 of the WalkSpeed or more, and
  between 0.3 and 0.3 + WalkSpeed / 15 + 0.05 past the edge. No jump near the limit before the edge.
- *Two courses the review asks for:* a gap behind a take-off edge turned 40 degrees, and a jump under a
  ceiling that ends 1 to 2 studs past the edge, both at WalkSpeed 24 or 32, N against P.
- *The change is dropped* if probe A or B fails, or if N falls in 5 runs of 160 more than E.
- Then the full bench, gates A to C, as section 8 has them.

**Not in this change.**

- Everything section 13 lists that this section does not name stays as it says: gaps over 90 %, the overhang
  on other shapes, R6, WalkSpeed under 10 and over 32, the standing signal that drops for a frame.
- Gaps at 85 and 90 % with long uneven frames. On the fake they are landed now, because the fake holds as F18
  measured. In Studio under load the same take-off rule in a probe landed 26 of 30 gaps at 90 % (every jump
  rose; the four misses were at the far edge): a gap at 90 % is not landed every time on a loaded machine by
  any take-off.
- A jump near the limit begun from a standstill at the edge still has no run-up, in every version. Seen
  standing 0.3 or more past the edge it is commanded at once, at about no speed, and falls; a step back first
  would land it.
- A kill strip that lies on a floor which runs on under it. The planner's edge is where the body's box first
  touches the strip, and every version dies there on nearly every run (0 or 1 of 8 on the fake). At WalkSpeed
  32 with long frames section 13's early jumps saved a few (3 or 4 of 8); this version saves none. The bench
  has no such course.
- Up-jumps onto slabs 1.3 to 2.75 thick close ahead (section 13's last part): unchanged, and still open. A
  Studio probe of 71 such jumps reached 71, but only 26 were shapes the fake fails, and 24 of those took off at
  4.9 studs/s or less: whether the real body hangs there after a fast take-off with short frames is not
  measured.
- No bench course runs at WalkSpeed 32, where the latest take-offs are (0.3 to 2.43 past the edge), and the
  WalkSpeed-24 courses start 3 studs before the edge.
- The follower's tests have gap cases with frames of 20 to 300 ms, and the grid has frames over 76 ms in its
  start-up, hitch, small-landing and loaded groups (to 400 ms). Frames like the loaded bench's (to 650 ms)
  reach the rules only through the replay above, which is not in the repo's suite.
- Picked, not measured: 0.3 for the take-off (anything up to 0.34 fits F18, and later keeps more of the gap),
  0.45 for a ledge close ahead (carried over), 0.75 for the aim inside the landing edge.
