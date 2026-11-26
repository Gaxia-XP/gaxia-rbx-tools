# Super pathfinding M3, first slice: climbing a truss

Addendum to `2026-11-09-super-pathfinding-design.md` (sections 8.4 "Climb", 9 kind 8, 10 "M3"). Written
2026-11-27 during an unattended run on the owner's "ทำท่าที่เหลือให้เสร็จ": every choice below that the parent
design leaves open is my call, not something the owner picked, and is marked so.

## What is built

`explore route` plans a climb up a TrussPart and `playtest walk` follows it with the real character.

- **Measured first** (fact F19, `docs/superpowers/notes/2026-11-09-pathfinding-facts.md`): walking into a truss's
  face starts the climb from up to 1.7 studs before it; the rise is 0.70 x WalkSpeed at WalkSpeed 10, 16, 24 and
  32; the body always goes to the truss's top; there it steps onto a floor behind the truss up to 2 studs over
  the top, stands on the truss's own top when nothing is in reach, and drops onto a lower floor; it hangs when
  the move stops; it cannot climb down.
- **Planned** (`plugin/pathfinder/Climb.luau`): a climb is an edge from a floor spot within 1.75 studs of a face
  to the nearest spot of each floor region on the truss's top, or behind it (within 2.5 studs) and up to 2 over
  its top. The straight line between the two must pass through the truss, the column the body rises in must be
  clear of solids, and no hazard may touch it. Its cost is the walk plus the height at 0.7 x WalkSpeed. What
  lies lower than the top is reached by an ordinary walk, jump or drop from the top.
- **Followed** (`plugin/follower/Follow.luau`, phase "climb"): the follower walks at the spot the climb ends
  on, through the truss, and takes the last studs at the top no faster than ends on that spot.
- **Reported**: a climb move has its height and the truss's name; the summary counts climbs; a climb is never
  "the hardest move" (that stays a jump or a drop, which have a limit to be a percentage of).

## My calls (not picked by the owner)

1. **Only upright trusses turned by right angles are planned.** A truss that leans, or stands at another
   angle, stays on the "not judged" list ("climbing a truss that leans"). Cost if wrong: a route that needs
   such a truss is called unreachable, with the truss named.
2. **Ladders of rungs are not planned yet.** F5 and F19 show that the character climbs them like a truss, but
   nothing in the place says which thin parts are a ladder: recognising one (parts stacked at a spacing of
   2.5 or less, wide enough, with a free face) is a slice of its own. The parent design calls ladders "likely,
   confirmed by trying"; trying needs the re-plan loop of M2b. Cost: a route up a rung ladder is not found.
3. **No jump off a truss.** The parent's course list has "a jump off a truss". A jump while Climbing is not
   measured. A jump from the truss's top is an ordinary jump and is planned.
4. **The climb's code lives in the planner core** (`plugin/pathfinder/Climb.luau`, about 5,700 bytes), which
   Gaxia Crew bundles under a 90,000-byte cap. Crew pins the core at an older commit, so nothing breaks today;
   the next Crew rebuild has to leave `Climb.luau` out or raise the cap. The alternative (the M2 design's
   "past the cap it moves to the follower's folder") would have kept `explore route` from planning climbs in
   Edit mode.
5. **The foot of a truss may hang up to 2 studs over the floor** (a pick: F5's ladder had its first rung 2.5
   up; a hanging TrussPart is not measured).
6. **M2b is still not built** (re-plans, retries, going on after a death, learned hazards, lists of goals).
   M3's climb needs none of it. M4's pads and M5's doors do.

## Checked

- CLI: `plugin/test/pathfinder/climb.test.luau` (15 checks: reachable by a climb, the same course without the
  truss, a floor 2 and 3 over the top, a truss past a floor, a slab over the climb, a hazard collar, a truss
  hanging too high) and `plugin/test/follower/climb.test.luau` (14 checks on the fake body: 20 of 20 runs on
  five courses, at WalkSpeed 32, with short frames; the fake body's climb; a truss shorter than planned ends
  the run "stuck" on the climb). Each was watched failing before the code existed.
- Studio, PF-Bench, 2026-11-27, quiet machine: the six truss courses of the proving ground (kind 8), 5 followed
  runs each: truss_wall, truss_over2, truss_over3 (a climb, then a jump from the truss's top), truss_drop (over
  the top, then a drop) and truss_top (the goal on a truss that stands alone) 5 of 5 each, 25 of 25;
  truss_lean planned "not reachable" with the truss named as not judged. The old NPC walk cleared one of them.

## Not built in M3 yet

Swimming (parent 8.4, kind 9): F6 has the speed and the exits; nothing is planned or followed. Ladders of
rungs, a jump off a truss, R6, trusses wider than 2 studs with a start offset sideways (see F19's "not
measured").
