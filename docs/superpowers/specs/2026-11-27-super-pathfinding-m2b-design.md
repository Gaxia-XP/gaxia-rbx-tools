# Super pathfinding M2b: a run that goes on

Date: 2026-11-27. Status: approved by the owner on 2026-11-27 ("อนุมัติ แยก M2c": measuring on the real
character is its own slice, M2c, as section 7 recommends). A builder check (one fresh reviewer, reading the
code) was folded in the same day: how a failed move is named, what "changed" compares, the respawn's numbers, the
touch rule, the state log and the bench's writer came from it.

An addendum to `2026-11-14-super-pathfinding-m2-follower-design.md` ("M2" below) and its parent
`2026-11-09-super-pathfinding-design.md` ("the parent"). M2's section 8 already holds M2b's approved scope and its
"done when". This document settles how it is built. Where it narrows the approved scope (section 7), it says so
and the owner decides.

## 1. Why

A followed run today makes one plan and one drive. The first move that fails ends it: a character that fell to a
lower floor and stands there unhurt, got stuck on a corner, died and respawned, or had its WalkSpeed changed by
the game reports a failure where a player would just go on. The agent then learns less than the place could tell
it ("fell at Stage 3" instead of "fell twice at Stage 3, went round by the stairs, reached the goal").

M4 left one gap that this closes: a platform that waits at an end all through the first plan is a floor to that
plan, and the run ends "stuck" or "fell".

## 2. What M2b is (M2 section 8, in this document's words)

1. **The run goes on after a failed move.** It plans again from where the body stands, tries the same move up to
   2 more times, then goes round it or ends with the report.
2. **Number changes.** WalkSpeed, JumpPower or JumpHeight, HipHeight, the body's size and Workspace.Gravity are
   watched. A change is followed by a new plan on the new numbers.
3. **Off the plan.** A body that stands on a floor the plan did not put it on gets a new plan from there.
4. **Deaths.** The run waits for the respawn and goes on from wherever the game puts the character, counted.
5. **Learned hazards.** A part touched just before health was lost is a hazard for the rest of the run.
6. **An honest pass.** A run that reached the goal after a death, past a move it never completed, or by swimming
   or climbing where the plan jumped, says so.
7. **A list of goals**, followed in order.
8. **Measuring on the real character**: see section 7.

Not in M2b: everything M2, M3, M4 and M5 list as not built, and section 8 below.

## 3. What is there today

- `plugin/follower/Client.luau`, function `one`: reads the world once, plans, and when the goal is out of reach
  tries prompts and platform rides (6 at most), reading and planning again after each. Then one
  `drive(track, ...)` to the goal, and the report. The character, its Humanoid and its root are read once.
- `plugin/follower/Follow.luau`: one track, one outcome: reached, fell, stuck, died or timeout, with the segment
  and the spot. "Fell" already covers a jump or drop that lands more than 1.5 studs over or under its planned
  landing, and a body below its segment's lowest floor. There is no log of Humanoid states: a step is told only
  whether the body swims.
- `RobloxWorld.new` takes a `hazards` list (the parts a script scan found in Edit mode). Learned hazards can use
  it with no change to the core.
- `Pathfinder.plan(world, m, { start, goal, courseRoots, budgetSeconds })` has no way to leave a move out.
- `playtest walk`'s `goal` is one path or one point.

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (my pick)** | A loop in the host around `Follow`: plan, drive, read the outcome, decide, plan again. Every new plan is made with the character stopped on a floor. The decisions live in a module of their own with no engine calls. | Fits what is there: prompts and rides already work this way. `Follow` keeps its 810 lines of measured take-off rules untouched. The decisions can be tested on the Luau CLI. The character stands still for each new plan (a fraction of a second to a few seconds). |
| B | Plan again while the character moves, and swap the track inside `Follow`. | No stop. But the planner's slices would run during run-ups, and F17 and F18 showed that take-offs depend on frame times; a track swapped mid-stride needs `Follow`'s state handed over. The parent (section 8.5) allows a stop for a big re-plan. Not now. |
| C | The server orders each new plan as a new run. | M2 rejected this (its approach B): a round trip per plan, and the plugin's view of the world instead of the client's. |

## 5. How it works (approach A)

**The run's decisions: `plugin/follower/Run.luau`** (new, plain Luau, no engine calls). It holds what a run has
learned (failed moves and their tries, learned hazards, deaths, re-plans) and answers one question: given what
just happened, what comes next. The host does what it says.

| What happened | What the run does next |
|---|---|
| Reached the goal | The next goal of the list, or the report. |
| The numbers changed | A new plan on the new numbers. Not a failure, not counted against a move. |
| Fell or stuck, and alive | The move it was on has failed once more. The step that tries things runs again (below). A new plan from where the body stands. |
| The new plan holds a jump, drop or climb that has failed 3 times | That move is left out and the plan made again. With no route without it, the run ends and the report names the move and its tries. |
| A walk or a swim has failed 3 times at one spot | The run ends and the report names the spot: nothing can leave a walk out. |
| Lost health, alive | The part touched is learned. The drive goes on; the part counts from the next plan. |
| Died | Wait for the respawn, 10 s at most. Learn the part touched. Read the character and its numbers again. A new plan from the respawn spot. With no respawn in time, the run ends "died". |
| Time is up, a cap is reached | The report. |

Caps: 8 new plans after a failure, a death or a change, 3 deaths, 3 tries of one move (the parent's "retried up
to 2 times"), and 6 prompts and rides for the whole call, as today (the plans those make are not among the 8).
The run's `timeout` covers everything: plans, waits and respawns.

**The step that tries things runs again.** Today the course's blocks are watched and prompts and platforms tried
once, before the drive, when the goal is out of reach. In M2b the same step runs before every new plan after a
failure: the blocks are compared with where they were (one that moved since the last plan is watched, as M4's
"suspect" rule does for the first plan), and when the new plan says the goal is out of reach, prompts and rides
are tried. That is what lets `plat_dwell` pass.

**A failed move's name.** A jump, drop or climb is known by the two floors it joins (the parts' refs) and its
kind. Two spots would not do: the planner's grid is a stud wide, and with one pair of spots left out the next
plan takes off a stud along the same edge. So a move left out is every jump of that kind between those two
floors. A walk or swim that failed is known by the spot, within 2 studs.

**New ways a drive ends** (the host ends it; `Follow` gets no new rules for moving):
- *changed*: on each frame the host reads the live properties themselves (WalkSpeed, JumpPower, JumpHeight,
  UseJumpPower, HipHeight, the Humanoid's scale values, Workspace.Gravity) and compares them with their values
  when the plan was made. Not the mover built from them, which holds the bench's what-if numbers, and not the
  body's box, which follows the pose. On the ground the drive ends at once, and the host writes that segment's
  log entry itself. In the air the move in flight is finished first. The bench's what-if numbers are laid over
  the new ones as before.
- After *fell* the host waits until the body stands or is dead, 3 s at most, before it decides. A body that
  stands is planned for from there, on whatever floor that is: this is M2b's "not where the plan says".

**After a respawn** the host reads `Players.LocalPlayer.Character`, the Humanoid, the root, the numbers and the
standing height again, builds its two movers again from them, connects its touch watching to the new parts, and
switches the default controls off again if the new character brought them back. The new character has the
numbers the game gives it (StarterPlayer's, unless a script sets others), not the ones the old one had: the plan
after a respawn is made on those. A bench course that tests a death therefore runs on the place's own numbers.

**Learned hazards.** While a run drives, the host keeps which parts the character's parts touch now and since
when (`Touched` and `TouchEnded` on the client, or the touching parts read each frame: the builder's pick). When
health drops or the character dies, the parts whose touch began in the last 0.3 s become hazards: they are added
to the `hazards` list the world is read with. Not learned:
- a part touched for longer than that without harm before (the floor walked on);
- anything, when health drops as a fall of more than the jump's own height ends: that is taken for fall damage,
  and the report says "lost health landing a drop of N studs";
- anything, when no touch began in that time (a fall into the void, a kill by a script's timer or zone): the
  report says "cause not found".

Learned hazards last for the call (all goals of a list), not longer. Every learned part is in the report with
what it did, so one learned wrongly that only made the route longer can be seen. When a goal is out of reach and
something was learned, the goal is planned once more without the learned parts, and the report says whether that
is what closed it.

A new plan that would start on a learned part (a body that fell onto one and stands there) ends the run with the
report naming it. Walking it off to safe ground first is not built.

**The state log.** New: the host notes the Humanoid's state on each frame, and a segment that the plan walked,
jumped or dropped during which the body swam or climbed is flagged. A segment planned as a swim or a climb is
not.

**Leaving a move out.** The one addition to the core: `Pathfinder.plan`'s request takes
`avoid: { { from: Ref, to: Ref, kind: string } }?`, and a jump, drop or climb of that kind between those two
floors is not used. The core is measured with Crew's bundle builder before the addition is kept (M2 section 6).

**A list of goals.** `goal` takes one target or a list of them (a list of three numbers is one point). A list is
one run with one clock, not one run a goal: what was learned carries over, and the server's wait and its
streaming request cover every goal. The run stops at the first goal it does not reach; the later ones are listed
as not tried. The report has one entry a goal and one sentence for the whole call.

**The report.** Added: `deaths` (each with the spot, the part when known, and the move), `replans` (each with its
reason), `learned` (each part and what it did), `retries` a move, `goals`, and `clean`. `clean` is false, and the
first sentence says why, when the goal was reached after a death, when a move that failed was never completed
(the respawn or a fall put the body past it), or when the state log shows swimming or climbing on a segment the
plan walked or jumped. Example: "Reached Obby.Finish in 48.0 s, not clean: died once on Stage2.Beam (learned),
respawned at Checkpoint2; Stage2.A → Stage2.B was never completed."

**The tool.** `playtest walk`'s description and `goal` schema say the new things in the room there is: the tool
schemas are at 62,387 of 66,000 characters.

## 6. Done when

M2's row for M2b, made concrete. All in the scratch place PF-Bench, 5 followed runs a course:

| Course (new) | Shows | Passes when |
|---|---|---|
| `speed_up` | A gap only WalkSpeed 24 clears; the bench sets 24 at a marked floor (M2 call 8). | Reached, with a re-plan named "numbers changed". |
| `speed_down` | A gap WalkSpeed 16 clears; the bench sets 10 before it. | Not reached; the gap is reported as over the new limit and is not tried. |
| `hazard_round` | A kill part that neither its name nor the script scan gives away, a spawn of the course's own, and a way round. | Reached, not clean: one death, the part learned and named, the second route round it. |
| `hazard_only` | The same with no way round. | Not reached; the report names the learned part as what closes the route. |
| `fall_stairs` | A move the bench makes fail (its "try anyway" mode on a gap over the limit), a floor below, stairs back up. | The move is tried 3 times and named with its tries; the run does not die and leaves nothing running. |
| `plat_dwell` | A platform that waits at an end through the first plan. | Reached (today: stuck or fell). |
| `checkpoint` | A death whose respawn lies past a hard move. | Reached, not clean, and the move named as never completed. |
| `goals3` | Three goals in a row. | All three reached, in order, one clock. |

And: the 80 courses there are today still pass gates A, B and C; no leftovers after any run; `Run.luau`'s table
(section 5) and its caps are held by tests on the Luau CLI; the checks of M2 section 11 pass.

## 7. Measuring on the real character: the owner's decision

M2's approved row for M2b also holds: "the short jump in place at the start, and the model refreshed by every
move, with the measured numbers in the report".

**My recommendation: its own slice (M2c), after this one.** Why:
- Since M2 was written, F12 to F18 and three probes measured the default Humanoid's jump, and the bench passes
  its gates on numbers read from the live Humanoid. Nothing measured says the model is off for a default
  character. The case it would help is a game with its own jump or movement script, and the bench has no such
  course yet.
- A jump in place at the start costs each run about a second and can set things off in a game (a jump counter, a
  stamina bar, a ceiling too low to jump under).
- A model that corrects itself from single moves is a new source of runs that differ from each other. It needs
  its own courses and its own bench before it can be trusted.
- Nothing in M2b's "done when" needs it.

What M2b does either way: reads the numbers live, plans again when they change, reports the numbers used against
the place's settings (as today), and logs each jump's measured rise and length beside the plan's, with no
change to the model, so M2c starts with data.

**The owner's decision (2026-11-27): M2c.** M2b does only the paragraph above.

## 8. Calls made here (mine; approved with this document)

1. Approach A: new plans with the character stopped on a floor.
2. A number that changes while the body is in the air: the move in flight is finished first.
3. The caps of section 5.
4. A hazard is learned only from a part touched just before health was lost. Nothing is guessed: no part, no
   lesson, and the report says so.
5. Learned hazards and failed moves last for one call.
6. A list of goals stops at the first goal not reached.
7. The planner's `avoid` list is the only change to the core.
8. A move left out is every jump of its kind between its two floors, and a walk can't be left out (section 5).
9. Health lost while alive does not stop the drive.
10. After a respawn the plan is made on the new character's numbers.
11. Not in M2b: planning while moving (approach B); a new plan because the body drifted sideways off its line
    while walking (the parent's "leaves the plan beyond a tolerance": `Follow` steers back as today, and a body
    on a wrong floor is planned for only once it has ended as fell or stuck); a new plan because the world near
    the route changed (the world is read again only when a new plan is made for another reason); a new plan
    when a streamed area loads; fall damage learned from a drop's height; walking off a learned part before
    planning; R6; ControllerManager characters.

## 9. Left to the builder

- `Run.luau`'s shape, the host's loop, the names of the new outcomes and report fields.
- The tolerances: the touch window (0.3 s above is a starting value), the waits, a walk's spot.
- The bench's new parts: a writer that sets a live Humanoid's number when the character reaches a marked floor
  (M2 call 8; today the numbers are set only before the go), a course's own spawn (M2 section 10), a kill part
  the scans miss, and a move that fails on purpose.
- Whether the tries of one move differ (a longer run-up, a step back first) or are the same move again. The
  second is the default; the first only if the bench shows the same move failing the same way.
- How the tool's description pays for its new words.

## 10. Constraints carried over

M2 section 11, unchanged: ASCII-only sources, the plugin's live locals at or under 200 (193 today), the
type-check baseline, selene, `embed.mjs --check`; Studio work only in PF-Bench, on the bench's own port, with the
dev copy of the plugin installed only after the owner's OK each time; no push, PR, merge, release or plugin sync
without the owner's word.

One thing to check, not solved here: Crew's bundle of the core was 86,509 of 90,000 bytes before climb and swim
went into the core. It has not been built since. The `avoid` list adds to it.
