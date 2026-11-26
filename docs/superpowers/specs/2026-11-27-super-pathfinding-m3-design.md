# Super pathfinding M3: climbing a truss, and swimming

Addendum to `2026-11-09-super-pathfinding-design.md` (sections 8.4 "Climb" and "Swim", 9 kinds 8, 9 and 13, 10
"M3"). Written 2026-11-27 during an unattended run on the owner's "ทำท่าที่เหลือให้เสร็จ": every choice below
that the parent design leaves open is my call, not something the owner picked, and is marked so.

## What is built

`explore route` plans a climb up a TrussPart and a swim across Terrain water, and `playtest walk` follows both
with the real character.

### Climbing

- **Measured first** (fact F19, `docs/superpowers/notes/2026-11-09-pathfinding-facts.md`): walking into a truss's
  face starts the climb from up to 1.7 studs before it; the rise is 0.70 x WalkSpeed at WalkSpeed 10, 16, 24 and
  32; the body always goes to the truss's top; there it steps onto a floor behind the truss up to 2 studs over
  the top, stands on the truss's own top when nothing is in reach, and drops onto a lower floor; it hangs when
  the move stops; it cannot climb down.
- **Planned** (`plugin/pathfinder/Climb.luau`): a climb is an edge from a floor spot within 1.75 studs of a face
  to the nearest spot of each floor region on the truss's top, or on a floor that begins right behind it (a
  spot within 1.25 studs) and lies up to 2 over its top; a floor across a gap behind the truss is a jump from
  the truss's top. Targets on the course and off it are kept apart, so a truss that is not in the course's
  folder still ends its climb on the course's floor. The straight line between the two spots must pass through
  the truss, the column the body rises in must be clear of solids, and no hazard may touch it. Its cost is the
  walk plus the height at 0.7 x WalkSpeed. What lies lower than the top is reached by an ordinary walk, jump or
  drop from the top.
- **Followed** (`plugin/follower/Follow.luau`, phase "climb"): the follower walks at the spot the climb ends
  on, through the truss, and takes the last studs at the top no faster than ends on that spot.

### Swimming

- **Measured first** (fact F20): walking off a floor into Terrain water, the body swims within about half a
  second, its feet about 4 studs under the surface and never "standing"; it moves at 0.70 to 0.75 x WalkSpeed
  (WalkSpeed 10 to 32; planned at 0.74); the move alone never gets it out; a jump commanded while it swims, from 3 studs before
  a bank's face, puts it on banks 1 to 6 studs over the water.
- **Planned** (`Surfaces.luau`, `Graph.luau`): the scan puts a spot on the surface of every water column (unless
  a kill part touches a swimmer there or a solid stands in the column's middle). Water spots are linked to
  their neighbours at the swim speed. A floor beside water is left into it from up to 12 studs over the
  surface, and got onto from it up to 4 studs over the surface, with a second added for the hop; neither where
  something is over the water lower than a body standing on that floor (the water under a deck is no way onto
  the deck). A kill part is looked for down to 7 studs under the surface. The goal is a floor, never the water.
  A swim ends where it gets out of the water: getting in again is a move of its own.
  Water and floors stay apart as regions and are not each other's walk neighbours, so floors over water are
  still jumped between; no jump is planned from the water or into it.
- **Followed** (phase "swim"): a swim's points are followed as a walk's are. While the Humanoid swims within 3.5
  studs of the spot it gets out onto, a jump is commanded on every step. The "fell" watcher allows a swimmer 8
  studs under the surface.
- **The course rule** (parent 8.5): Terrain is outside a course's folder unless the course names it, so a swim
  is "leaving the course": the route takes it only when the course itself has no way, and says where and why.

### Both

- **Reported**: a climb move has its height and the truss's name, a swim move its length; the summary counts
  climbs and swims; neither is ever "the hardest move" (that stays a jump or a drop, which have a limit to be a
  percentage of).

## My calls (not picked by the owner)

1. **Only upright trusses turned by right angles are planned.** A truss that leans, stands at another angle or
   has its collisions off stays on the "not judged" list. Cost if wrong: a route that needs such a truss is
   called unreachable, with the truss named.
2. **Ladders of rungs are not planned yet.** F5 and F19 show that the character climbs them like a truss, but
   nothing in the place says which thin parts are a ladder: recognising one is a slice of its own. Cost: a
   route up a rung ladder is not found.
3. **No jump off a truss while climbing** (not measured). A jump from the truss's top is an ordinary jump and
   is planned.
4. **Swimming is planned on the surface only.** No diving, no route under a floor that lies in the water, no
   swimming up a waterfall. Cost: a goal under water, or an exit that needs a dive, is not found.
5. **A bank is got onto up to 4 studs over the water, and the water is entered from up to 12 over it.** Those
   are the highest measured with the follower's own commands (banks of 5 and 6 were got onto with
   Humanoid.Jump only; entries were measured at 0.5, 4 and 12). Cost: a higher bank or a higher dive is called
   out of reach. A bank that slopes into the water (a beach) is not measured: where the water meets a floor at its
   own level the planner links them, and the follower jumps there as at any bank.
6. **No jump into water and none out of it across a gap.** Water is entered by walking off a floor beside it.
   A jump that would land in water is still planned as before: it needs a floor to land on.
7. **The new code lives in the planner core**, which Gaxia Crew bundles under a 90,000-byte cap
   (`Climb.luau` is about 5,900 bytes, the water changes about 2,500). Crew pins the core at an older commit, so
   nothing breaks today; the next Crew rebuild has to leave the new parts out or raise the cap. The
   alternative (the M2 design's "past the cap it moves to the follower's folder") would have kept
   `explore route` from planning climbs and swims in Edit mode.
8. **The foot of a truss may hang up to 2 studs over the floor** (a pick: F5's ladder had its first rung 2.5
   up; a hanging TrussPart is not measured).
9. **M2b is still not built** (re-plans, retries, going on after a death, learned hazards, lists of goals).
   M3 needs none of it. M4's pads and M5's doors do.

## Checked

- **CLI.** Planner: `plugin/test/pathfinder/climb.test.luau` (18 checks) and `swim.test.luau` (13). Follower, on
  the fake body: `plugin/test/follower/climb.test.luau` (17) and `swim.test.luau` (15), 20 of 20 runs on every
  course in them, at WalkSpeed 32 and with short frames too. Each was watched failing before its code existed.
  Mutations of the swim code (no jump near the bank, no depth allowance, any bank height, jumps from water)
  each fail a test.
- **An independent review** of the climb (one reviewer, a fresh context): no critical finding, three important
  ones, all fixed with a test first where a test could show it: the nearest target per region dropped the
  course's floor when the truss was not in the course's folder; a top that could also be walked to off the
  course was not climbed to; and the follower's climb tests missed mutations (see "Known gaps").
- **A second independent review**, of the swim (one reviewer): two critical findings and five important ones,
  all fixed with a test first (the plan could end in the water; the water under a deck was a way onto the
  deck; a swim over a wall in the pool was one move with its jump only at the end; the fake body got out
  through anything; a kill part 4.2 to 4.6 under the surface was missed; six mutations survived the tests;
  "from any height" was firmer than the three heights measured). Ten mutations of the planner's swim code and
  two of the follower's now each fail a test.
- **Studio, PF-Bench, 2026-11-27, quiet machine**, 5 followed runs a course: the five reachable truss courses
  25 of 25 (twice: before and after the review's fixes); truss_lean "not reachable" with the truss named;
  swim_across and swim_out4 5 of 5 each; off_water (an obby over water with one gap at 110 %: swum under)
  5 of 5; swim_out7 (a bank 7 over the water) "not reachable". The old NPC walk cleared one of the ten.
- **Studio again after the swim review's fixes** (`walk-m3-4`, `walk-m3-5`): the four truss courses 20 of 20,
  swim_across and swim_out4 5 of 5 each, off_water 5 of 5, swim_out7 and swim_deck (a railed deck over the
  water, the goal on it) "not reachable", swim_wall (a wall across a pool 40 long: out onto it and in again)
  5 of 5.

## Known gaps

- The follower's pacing at a truss's top, its "standing" condition for ending a climb, and the planner's
  "line through the truss" rule are not pinned by a test: on the fake body the run comes out the same without
  them (the fake's ground turns a body around within a frame, and with the 1.25-stud rule every target that
  fails the line test is also blocked by the body's column). They are kept as cheap guards.
- The walk across the top of a truss wider than 2 studs is not swept for solids. Roblox did not build a
  TrussPart 2 x 10 x 4 as asked (F19), so this may not exist.
- With hundreds of trusses the search tries every truss for every spot it expands (not timed).
- Climbables ignore collision groups.
- Swimming: a current, water shallower than the body, a ceiling less than a stud over the water, and R6 are
  not measured. What is over the water is read at each column's middle only (a deck's edge that covers half a
  column is missed or over-counted by half a stud).
- A hop out of the water can carry the body onto a ledge over the one planned: with a roof's edge right over a
  wall in the pool the character ended on the roof (5 of 5 runs of a first `swim_wall` course), and the follower
  called each segment done where it stood, then ended "stuck before the goal". A swim (like a walk) is not
  checked for the floor's height it ends on: that belongs to M2b's "not where the plan says".
- The swim courses were benched with the pool as wide as the bank; a narrow channel with a turn is only in the
  CLI tests' straight pools.

## Not built

Ladders of rungs; M2b (re-plans, retries, deaths, learned hazards, goal lists); M4 (conveyors, moving
platforms, spinners, vanishing platforms, jump pads, speed pads: nothing measured yet); M5 (doors, buttons,
pressure plates, trying the unknowns: F7a has the prompt's hold time, a ClickDetector is not measured); M6.
