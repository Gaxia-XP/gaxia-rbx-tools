# Super pathfinding M4, first slice: riding a moving platform

Addendum to `2026-11-09-super-pathfinding-design.md` (section 8.4 "moving things", 9 kinds 14 to 19, 10 "M4").
Written 2026-11-27 during an unattended run on the owner's "ทำท่าที่เหลือให้เสร็จ" (the owner's list named
"แท่นเคลื่อนที่"): the choices below that the parent design leaves open are my calls, not something the owner
picked, and are marked so.

## What is built

`playtest walk` (a followed run; `explore route` is unchanged): when the plan says the goal is out of reach, the
run looks for platforms that move and rides them, as it presses prompts (the M5 addendum): one thing tried at a
time, nearest first, the place read and planned again after each.

1. **Which parts move.** The course's blocks with a flat top at least 2 x 2 are noted when the run starts. One
   that is somewhere else once the first plan is made is taken out of the planner's world and the plan is made
   again. When the goal is out of reach the blocks are watched: for 3 s when none moves, else until each mover
   has travelled 1.2 times its span without the span growing (it has turned at both ends), 15 s at most. The
   two positions farthest apart are the ends of its way (`Ride.path`).
2. **Where to stand.** Beside the platform at each end: out from each of its four sides, with 0.2, 1.2 or 2.2
   studs between its edge and the body, on a floor at most the step height over the platform's top and at most 4
   under it, with room for the body and no kill part (`Ride.docks`). The platform is boarded at the end nearer
   the body when that end has such a place that can be walked to, else at the other end, and left at the far
   end's place nearest the goal.
3. **The ride** (`Ride.step`, fact F23): wait at the standing place; walk on when the platform is within 0.75
   studs of that end (a moving one 0.15 s of its way more) and its top is within reach of a step; hold a point
   1.25 studs inside the edge it will be left over, by walking toward it on every step (a tweened platform does
   not carry the character; one moved by forces does; this rides both); walk off when the far place is within
   3.5 studs and the platform's top is level with it (at most 0.6 under, 4 over); done when standing there.
   It fails when the character dies, is 8 studs under everything, or the ride's time is up (40 s, and the
   run's own limit).
4. **After it** the place is read again without the platforms and the goal is planned from where the body got
   off. A platform is ridden once in a run. Six things are tried at most, prompts and rides together.

The report says what each ride did, in `tried` (`how = "ride"`) and in the summary: "Rode X (a moving
platform): that opened the way.", "...: the goal stayed out of reach.", "X (a moving platform) could not be
reached.", "The ride on X (a moving platform) ended: fell off it."

Code: `plugin/follower/Ride.luau` (the logic, with no engine calls; `plugin/test/follower/ride.test.luau`),
`plugin/follower/Client.luau` (watching the blocks and driving the ride; it needs the live place).

## My calls (not picked by the owner)

1. **Riding is trying, not planning.** The planner does not know time: it plans to the platform's side, the
   ride is driven by its own small state machine, and the goal is planned again after it. Cost: no route that
   needs a jump onto or off a moving platform, two platforms that must be changed between in mid-way, or a
   platform that has to be left somewhere other than an end of its way. The parent design's time-aware
   planning for these is still open.
2. **Only blocks with a flat top that keep upright** are platforms. A spinner, a tilting or turning platform, a
   mesh or a wedge that moves is not ridden; it stays in the planner's world where it stood when the place was
   read, as before. Cost: a plan can still use such a part as a floor where it happened to be.
3. **A platform that stands still while it is watched is not found** (3 s when nothing moves; the short look
   before the first plan lasts only as long as that plan). Cost: a platform waiting longer than that at an end
   is planned on as a floor.
4. **The platform is boarded and left by walking** (gaps to 2 studs were walked over in F23). No jump on or off.
5. **The character keeps walking on the platform** though a carrying platform would not need it: one rule for
   both kinds, since nothing on the client says which kind a platform is.
6. **Conveyors, spinners, vanishing platforms, jump pads and speed pads are not built.** None is measured.

## Checked

- **CLI.** `ride.test.luau`, 24 checks: the ride against a small model of F23 (a platform that carries or does
  not, waits at its ends or turns at once, 8 and 16 studs/s, a gap of 1.2, a lift 12 up; a body that stands
  still on a tweened platform falls, in the model as in F23); a platform at twice the walk speed ("fell off
  it"); one that never comes (the ride's time); the two ends from positions seen; the standing places on a
  FakeWorld (too high, lower, a wall, a kill part); a platform that is leaving its end is not walked onto
  (hand-fed steps). Eight of nine mutations of `Ride.luau` each fail a test;
  the height rule for walking on does not (the model has no platform that is near and not level).
- **Studio, PF-Bench, 2026-11-27**, 5 followed runs a course, two floors 40 apart (`walk-plat-3` in the M4
  workspace): `plat_tween` (a tween, 1 s at each end) 5 of 5 and 10 of 10 more, `plat_turn` (turning at once)
  5 of 5, `plat_align` (it carries) 5 of 5, `plat_lift` (12 up) 5 of 5, `plat_fast` (32 studs/s, not
  carried) 0 of 5 with "The ride on ...P (a moving platform) ended: fell off it". Before the rule "not onto a
  platform that is leaving": `plat_tween` 4 of 5 and 14 of 15 ("fell getting on it").

## Known gaps

- One geometry in Studio (a platform 6 x 6, floors 40 apart, 8 studs/s) and a lift; one try a case in F23.
- Where the far end has no floor beside it (a platform that only passes a floor mid-way), there is no ride.
- The watch reads positions 10 times a second; a platform much faster than 20 studs/s has its ends read up to
  2 studs short.
- A moving kill part is not a platform and is still read where it stood (as before this change).
- The run's time limit has to cover the watch (up to 15 s), the wait for the platform and the ride: the bench
  gives these courses 80 s.

## Not built

M2b (re-plans, retries, going on after a death, learned hazards); time-aware planning (jumps onto moving
things, changes between platforms); conveyors, spinners, vanishing platforms, jump pads, speed pads;
ClickDetector buttons and pressure plates (M5); M6.
