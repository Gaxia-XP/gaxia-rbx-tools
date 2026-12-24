# Super pathfinding M5, first slice: doors opened by a ProximityPrompt

Addendum to `2026-11-09-super-pathfinding-design.md` (section 8.4 "trying the unknowns", 9 kinds 11 and 12,
10 "M5"). Written 2026-11-27 during an unattended run on the owner's "ทำท่าที่เหลือให้เสร็จ": the choices below
that the parent design leaves open are my calls, not something the owner picked, and are marked so.

## What is built

`playtest walk` (a followed run; nothing changes in `explore route`, which still lists prompts as "not judged"):
when the plan says the goal is out of reach, the run tries what might open the way before it gives up.

1. It lists the enabled ProximityPrompts inside the course (the run's course roots).
2. Nearest first, it plans a way to the prompt's part (3 s at most for the plan), follows it, turns the camera
   to look at the prompt, waits up to a second for the prompt to show, and holds it for its HoldDuration and
   half a second more, or until it fires (facts F7a, F22).
3. After a prompt fired it waits a second, reads the place again and plans to the goal again. If the goal is in
   reach now, it follows that route; if not, it goes on to the next prompt.
4. It stops after 6 prompts, when none is left, or when the run's time is up.

The report says what each prompt did, in `tried` and in the summary: "Pressed X (a prompt): that opened the
way.", "...: the goal stayed out of reach.", "X's prompt did not fire.", "X (a prompt) could not be reached.",
"The walk to X (a prompt) ended: died: ...". The run's time limit starts when the first drive does (planning
and the wait for even frames are not the follower's time), or after the first plan when the run tries things.

Code: `plugin/follower/Client.luau` (the loop; it needs the live place, so it has no CLI test),
`plugin/follower/Report.luau` (`Report.withTried`, tested in `plugin/test/follower/report.test.luau`).

## Two faults found on the way, both fixed

- **A jump planned through a shut door** (fact F21): a Blockcast does not see a face its box starts flush
  against, and the planner's start check (GetPartsInPart) calls that box clear. In a Play test's first moments
  the live body measured exactly 2.000 wide, a spot's box touched the door exactly, and the first plan went
  through the door. The same happens when a step of a flight ends that near a face. `RobloxWorld.sweep` now
  checks a cast that met nothing where it ends: a part its box is in there is the hit; a long cast (a climb's
  column) is also made again from 0.01 behind its start (course `truss_slab`). This was in the planner
  since M1; the course `wall_flush` shows it in Edit mode (reachable before, not reachable after).
- **The second prompt never fired** (fact F22): with two prompts in range only the one nearest the middle of
  the view is on screen, and holding the other does nothing. The follower now looks at the prompt first.

## My calls (not picked by the owner)

1. **Only ProximityPrompts, only inside the course.** A prompt elsewhere in the place is not walked to. Cost if
   wrong: a door whose button is outside the course's folder stays shut, and the report names no prompt.
2. **At most 6 prompts a run, nearest first** (the parent design says "about 6"). No learning between runs: the
   next run of the same Play test presses the decoy again.
3. **Pressing is trying, not planning.** The planner does not know what a prompt opens, so the route to the goal
   is planned only after the press. A prompt that must be pressed while standing somewhere else, two prompts
   pressed in order, or a door that shuts again on a timer before the body is through are not handled: the run
   ends "stuck" or "not reachable" and says what it pressed.
4. **The camera is turned by the run** (CameraType Scriptable for the press, then back). A game with its own
   camera script may fight it; then the prompt is reported "not on screen".
5. **ClickDetectors and pressure plates are not built.** A click needs the dev plugin's virtual input (F7), a
   plate needs "what does standing here change", and neither is measured.

## Checked

- **CLI**: `report.test.luau` (the sentences of `withTried`, 40 checks in the file).
- **An independent review** (one reviewer, a fresh context, on the prompt slice and the swim fixes together): no
  critical finding; fixed after it: the run's clock (it had begun to count the first plan), a death on the way
  to a prompt read as "could not be reached", a climb's long sweep through a thin slab, a prompt already on
  screen called "not on screen", prompts switched off by an earlier press, and two gaps in the swim tests.
- **Studio, PF-Bench, 2026-11-27**, 5 followed runs a course (`walk-door-4`): `door_prompt` (hold 0.5 s) 5 of 5,
  `door_decoy` (the nearer prompt does nothing) 5 of 5, `door_hold` (hold 2 s) 5 of 5, `door_dead` (the prompt
  opens nothing) 0 of 5 with "Pressed ...Decoy (a prompt): the goal stayed out of reach.", `wall_flush` not
  reachable. Before the two fixes: `door_prompt` and `door_hold` 4 of 5 (the first run of a Play test stood
  stuck before the door), `door_decoy` 0 of 5.

## Known gaps

- The live body's width is read from the character's pose at that moment: 2.000 in a Play test's first moments,
  2.03 to 2.10 later (Edit mode plans with 2.11). Plans of the same course can differ by that much from run to
  run.
- A course whose roots are a whole folder of courses (the bench's default) has every course's prompts as
  candidates; each one out of reach costs a plan of up to 3 s and a line in the report.
- One geometry each for F21's door and F22's two prompts; no test of a prompt on a moving part, a prompt behind
  a wall, or a game with its own camera.

## Not built

ClickDetector buttons, pressure plates, keys and carried items, doors on a timer; M2b (re-plans, retries, going
on after a death, learned hazards); M4 (conveyors, moving platforms, spinners, vanishing platforms, jump pads,
speed pads: nothing measured yet); M6.
