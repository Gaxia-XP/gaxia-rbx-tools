# M1 Studio bench: `explore route` (plan only)

- Run 2026-11-09T11:19:32.530Z on branch `feat/super-pathfinding` at 504698a plus the working tree that was then committed as 25c0bfe (the course-first pass and the summary's move count) and this note's commit (the bench files): this branch's server and its plugin as the dev copy RobloxMCP_PFDev (port 8791), in the scratch place PF-Bench.rbxl #383d.
- The place's numbers: walk 16, jump power 50, gravity 196.2; R15: real limit 10.73 flat, Crew line 6.52, highest ledge 8.17, step 2, walkable slope 65.
- Command: `node server/bench/route-bench.mjs --place PF-Bench --out docs/superpowers/notes/pathfinding-bench/m1-route.md`. Courses: `plugin/test/proving-ground/courses.luau` and `big.luau`.
- ms is the plan's own clock (`stats.ms`); the end-to-end call time is in the list below. pathfind is the baseline `explore pathfind` (PathfindingService, its default agent) from the Start pad to the Goal.

| course | expected | got | pass | ms | pathfind |
|---|---|---|---|---|---|
| gap_60 | reachable, safe | reachable, safe 60% | yes | 23 | Success |
| gap_75 | reachable, hard | reachable, hard 75% | yes | 29 | NoPath |
| gap_85 | reachable, hard | reachable, hard 85% | yes | 27 | NoPath |
| gap_95 | reachable, hard | reachable, hard 95% | yes | 30 | NoPath |
| gap_105 | impossible | impossible (105%) | yes | 129 | NoPath |
| gap_110 | impossible | impossible (110%) | yes | 70 | NoPath |
| gap_crew | reachable, safe | reachable, safe 60% | yes | 33 | Success |
| walk10_90 | reachable, hard | reachable, hard 90% | yes | 34 | Success |
| walk10_110 | impossible | impossible (110%) | yes | 55 | Success |
| walk24_90 | reachable, hard | reachable, hard 90% | yes | 91 | NoPath |
| walk24_110 | impossible | impossible (110%) | yes | 206 | NoPath |
| jump5_90 | reachable, hard | reachable, hard 90% | yes | 35 | NoPath |
| jump5_110 | impossible | impossible (110%) | yes | 98 | NoPath |
| jump10_90 | reachable, hard | reachable, hard 90% | yes | 54 | NoPath |
| jump10_110 | impossible | impossible (110%) | yes | 114 | NoPath |
| power50_90 | reachable, hard | reachable, hard 90% | yes | 59 | NoPath |
| power50_110 | impossible | impossible (110%) | yes | 107 | NoPath |
| gravity98_90 | reachable, hard | reachable, hard 90% | yes | 144 | NoPath |
| gravity98_110 | impossible | impossible (110%) | yes | 190 | NoPath |
| step_70 | reachable, hard | reachable, hard 70% | yes | 95 | Success |
| step_90 | reachable, hard | reachable, hard 90% | yes | 94 | NoPath |
| step_100 | reachable, hard | reachable, hard 100% | yes | 77 | NoPath |
| step_110 | impossible | impossible (110%) | yes | 89 | NoPath |
| drop_20 | reachable | reachable, safe 31% | yes | 32 | Success |
| beam_1 | reachable | reachable | yes | 40 | Success |
| zigzag | reachable | reachable | yes | 28 | Success |
| spiral | reachable | reachable, safe 49% | yes | 237 | NoPath |
| ceiling_low_jump | reachable | reachable, hard 62% | yes | 47 | NoPath |
| ceiling_too_low | impossible | impossible | yes | 86 | NoPath |
| kill_brick | impossible | impossible (150%) | yes | 312 | Success |
| kill_half | reachable | reachable | yes | 131 | Success |
| kill_flush | reachable | reachable | yes | 100 | Success |
| laser_gap | impossible | impossible | yes | 86 | Success |
| fake_floor | impossible | impossible (110%) | yes | 141 | NoPath |
| ghost_wall | reachable | reachable | yes | 64 | NoPath |
| union_hole | impossible | impossible (130%) | yes | 202 | NoPath |
| terrain_platform | reachable | reachable, hard 65% | yes | 106 | NoPath |
| mesh_platform | reachable | reachable, safe 50% | yes | 140 | Success |
| off_baseplate | off_course | off_course, hard 75% | yes | 1088 | Success |
| off_water | impossible | impossible (110%) | yes | 133 | Success |
| obby_possible | reachable | reachable, hard 75% | yes | 231 | Success |
| goal_in_workspace | reachable | reachable | yes | 189 | Success |
| steep_ramp | impossible | impossible (147%) | yes | 85 | NoPath |
| ramp_60 | reachable | reachable | yes | 80 | NoPath |
| canquery_bridge | reachable | reachable | yes | 46 | Success |
| trigger_goal | reachable | reachable, safe 56% | yes | 69 | Success |
| floating_goal | impossible | impossible | yes | 51 | Success |
| starterplayer_speed | reachable | reachable, hard 85% | yes | 92 | NoPath |
| big_map | reachable | reachable, hard 75% | yes | 8589 | NoPath |

**Totals:** 49 courses: 49 pass, 0 fail, 0 skipped. Plan answers right: `explore route` 49 of 49; `explore pathfind` 27 of 49 (Success read as reachable).
Course plan times: slowest 1088 ms (limit 2,000), median 89 ms. big_map: 8589 ms (limit 10,000).

**Leftovers:** `explore diff` against `pf-pre` after the last route: 0 added, 0 removed.

## After the final-review fixes (305aef1)

Run 4, 2026-11-09 ~12:50-13:05 UTC, same command, same place, with the machine's CPU at 81-100 % (other Studio windows busy):

- **Answers:** every course's answer is the same as in the table above (expected, got and pathfind columns identical, 49 of 49), and the same work: big_map 14,490 spots, 201 regions, 5,730 checked, 397 moves, 199 jumps. Leftovers: none.
- **Time:** 48 of 49 pass; big_map 17,486 ms against its 10,000 ms gate, small courses' median 98 ms (slowest 1,646 ms, limit 2,000).
- **Under the same load, the code before the fixes is as slow:** A/B runs alternating dev copies of the plugin: e9bba80 (this table's code, 8,589 ms when the machine was quiet) 16,955 and 17,198 ms; 305aef1 17,486 and 17,931 ms (+3 to 4 %); medians 86-93 ms against 93-98 ms. One more run of 305aef1 with the yield gate patched from 0.03 to 0.25 s (the dev copy only) took 20,067 ms, so more frequent waits are not the cost.
- **So the 10 s gate is not verified for 305aef1:** it waits for a run on a quiet machine. The answers are.

## Courses

- **gap_60** (gap 6.44, 60% of the real limit 10.73) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gap_60.A -> PF_Bench.gap_60.B (6.5 of 10.7 studs, 60%, safe)." call 112 ms; spots 72, regions 2, checked 18 pathfind Success (4 waypoints)
- **gap_75** (gap 8.05, 75% of the real limit 10.73) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gap_75.A -> PF_Bench.gap_75.B (8.1 of 10.7 studs, 75%, hard)." call 101 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **gap_85** (gap 9.12, 85% of the real limit 10.73) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gap_85.A -> PF_Bench.gap_85.B (9.1 of 10.7 studs, 85%, hard)." call 99 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **gap_95** (gap 10.20, 95% of the real limit 10.73) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gap_95.A -> PF_Bench.gap_95.B (10.2 of 10.7 studs, 95%, hard)." call 100 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **gap_105** (gap 11.27, 105% of the real limit 10.73) "Not reachable (plan only): PF_Bench.gap_105.A -> PF_Bench.gap_105.B is 11.3 studs across, the real limit is 10.7 (6.5 is safe): 105%." call 2412 ms; spots 72, regions 2, checked 54 pathfind NoPath (0 waypoints)
- **gap_110** (gap 11.81, 110% of the real limit 10.73) "Not reachable (plan only): PF_Bench.gap_110.A -> PF_Bench.gap_110.B is 11.8 studs across, the real limit is 10.7 (6.5 is safe): 110%." call 125 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **gap_crew** (gap 6.42, 0.1 under the Crew line 6.52) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gap_crew.A -> PF_Bench.gap_crew.B (6.4 of 10.7 studs, 60%, safe)." call 99 ms; spots 72, regions 2, checked 18 pathfind Success (4 waypoints)
- **walk10_90** (gap 5.61, 90% of the real limit 6.24 ({"walk_speed":10})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.walk10_90.A -> PF_Bench.walk10_90.B (5.6 of 6.2 studs, 90%, hard)." call 102 ms; spots 72, regions 2, checked 18 pathfind Success (4 waypoints)
- **walk10_110** (gap 6.86, 110% of the real limit 6.24 ({"walk_speed":10})) "Not reachable (plan only): PF_Bench.walk10_110.A -> PF_Bench.walk10_110.B is 6.9 studs across, the real limit is 6.2 (4.1 is safe): 110%." call 114 ms; spots 72, regions 2, checked 52 pathfind Success (4 waypoints)
- **walk24_90** (gap 15.06, 90% of the real limit 16.73 ({"walk_speed":24})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.walk24_90.A -> PF_Bench.walk24_90.B (15.1 of 16.7 studs, 90%, hard)." call 2400 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **walk24_110** (gap 18.41, 110% of the real limit 16.73 ({"walk_speed":24})) "Not reachable (plan only): PF_Bench.walk24_110.A -> PF_Bench.walk24_110.B is 18.4 studs across, the real limit is 16.7 (9.8 is safe): 110%." call 291 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **jump5_90** (gap 8.82, 90% of the real limit 9.80 ({"jump_height":5})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.jump5_90.A -> PF_Bench.jump5_90.B (8.8 of 9.8 studs, 90%, hard)." call 111 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **jump5_110** (gap 10.78, 110% of the real limit 9.80 ({"jump_height":5})) "Not reachable (plan only): PF_Bench.jump5_110.A -> PF_Bench.jump5_110.B is 10.8 studs across, the real limit is 9.8 (5.8 is safe): 110%." call 173 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **jump10_90** (gap 11.52, 90% of the real limit 12.80 ({"jump_height":10})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.jump10_90.A -> PF_Bench.jump10_90.B (11.5 of 12.8 studs, 90%, hard)." call 168 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **jump10_110** (gap 14.08, 110% of the real limit 12.80 ({"jump_height":10})) "Not reachable (plan only): PF_Bench.jump10_110.A -> PF_Bench.jump10_110.B is 14.1 studs across, the real limit is 12.8 (8.2 is safe): 110%." call 193 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **power50_90** (gap 9.66, 90% of the real limit 10.73 ({"jump_power":50})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.power50_90.A -> PF_Bench.power50_90.B (9.7 of 10.7 studs, 90%, hard)." call 169 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **power50_110** (gap 11.81, 110% of the real limit 10.73 ({"jump_power":50})) "Not reachable (plan only): PF_Bench.power50_110.A -> PF_Bench.power50_110.B is 11.8 studs across, the real limit is 10.7 (6.5 is safe): 110%." call 374 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **gravity98_90** (gap 17.00, 90% of the real limit 18.89 ({"gravity":98.1})) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.gravity98_90.A -> PF_Bench.gravity98_90.B (17.0 of 18.9 studs, 90%, hard)." call 255 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **gravity98_110** (gap 20.78, 110% of the real limit 18.89 ({"gravity":98.1})) "Not reachable (plan only): PF_Bench.gravity98_110.A -> PF_Bench.gravity98_110.B is 20.8 studs across, the real limit is 18.9 (13.0 is safe): 110%." call 271 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **step_70** (1 across, 5.72 up: 70% of the highest ledge 8.17) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.step_70.A -> PF_Bench.step_70.B (1.0 of 8.0 studs, 70%, hard)." call 151 ms; spots 72, regions 2, checked 60 pathfind Success (4 waypoints)
- **step_90** (1 across, 7.35 up: 90% of the highest ledge 8.17) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.step_90.A -> PF_Bench.step_90.B (1.0 of 6.7 studs, 90%, hard)." call 156 ms; spots 72, regions 2, checked 60 pathfind NoPath (0 waypoints)
- **step_100** (1 across, 8.16 up: 100% of the highest ledge 8.17) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.step_100.A -> PF_Bench.step_100.B (1.0 of 6.7 studs, 100%, hard)." call 136 ms; spots 72, regions 2, checked 60 pathfind NoPath (0 waypoints)
- **step_110** (1 across, 8.99 up: 110% of the highest ledge 8.17) "Not reachable (plan only): PF_Bench.step_110.A -> PF_Bench.step_110.B is 9.0 studs up, the highest ledge is 8.2." call 2277 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **drop_20** (a drop 20 down onto a 2 x 2 platform 3 out) "Reachable (plan only): 1 moves, no jumps." call 100 ms; spots 40, regions 2, checked 18 pathfind Success (2 waypoints)
- **beam_1** (a beam 1 wide and 30 long) "Reachable (plan only): 1 moves, no jumps." call 100 ms; spots 30, regions 1, checked 0 pathfind Success (2 waypoints)
- **zigzag** (4 beams 1 wide, turned +-45 deg, end to end) "Reachable (plan only): 1 moves, no jumps." call 110 ms; spots 28, regions 1, checked 0 pathfind Success (8 waypoints)
- **spiral** (12 platforms 6 x 6 round an axis, each turned 30 deg and 3 higher (edge gaps about 4)) "Reachable (plan only): 12 moves, 11 jumps, hardest PF_Bench.spiral.Step7 -> PF_Bench.spiral.Step8 (4.7 of 9.6 studs, 49%, safe)." call 2603 ms; spots 432, regions 12, checked 58 pathfind NoPath (0 waypoints)
- **ceiling_low_jump** (a 6 gap under a beam whose underside is 9 above the floors (a full jump's head reaches 11.2)) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.ceiling_low_jump.A -> PF_Bench.ceiling_low_jump.B (6.0 of 9.6 studs, 62%, hard)." call 172 ms; spots 132, regions 3, checked 18 pathfind NoPath (0 waypoints)
- **ceiling_too_low** (a 6 gap under a block 27 tall whose underside is 3 above the floors) "Not reachable (plan only): PF_Bench.ceiling_too_low.A -> PF_Bench.ceiling_too_low.B: the jump is blocked by PF_Bench.ceiling_too_low.Ceiling." call 146 ms; spots 60, regions 2, checked 48 pathfind NoPath (0 waypoints)
- **kill_brick** (a kill brick 14 long across the whole bridge (14 > the real limit)) "Not reachable (plan only): PF_Bench.kill_brick.Bridge -> PF_Bench.kill_brick.B is 16.1 studs across, the real limit is 10.7 (6.5 is safe): 150%." call 414 ms; spots 264, regions 2, checked 50 pathfind Success (2 waypoints)
- **kill_half** (the same kill brick on half the bridge's width) "Reachable (plan only): 1 moves, no jumps." call 190 ms; spots 296, regions 1, checked 0 pathfind Success (2 waypoints)
- **kill_flush** (half the bridge's top is a panel flush with it that kills on touch (a script, no hazard name)) "Reachable (plan only): 1 moves, no jumps." call 176 ms; spots 192, regions 1, checked 0 pathfind Success (2 waypoints)
- **laser_gap** (a 6 gap with a CanCollide-off laser 3 to 4 above the floors across it) "Not reachable (plan only): PF_Bench.laser_gap.A -> PF_Bench.laser_gap.B: the jump passes through the hazard PF_Bench.laser_gap.Laser." call 145 ms; spots 60, regions 2, checked 48 pathfind Success (4 waypoints)
- **fake_floor** (a CanCollide-off floor across a 11.81 gap (110%)) "Not reachable (plan only): PF_Bench.fake_floor.A -> PF_Bench.fake_floor.B is 11.8 studs across, the real limit is 10.7 (6.5 is safe): 110%." call 223 ms; spots 72, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **ghost_wall** (a wall 10 tall across a corridor, in the group PFGhost that doesn't collide with Default) "Reachable (plan only): 1 moves, no jumps." call 178 ms; spots 180, regions 1, checked 0 pathfind NoPath (0 waypoints)
- **union_hole** (one union: a slab 40 long with a 14-stud hole across its middle) "Not reachable (plan only): PF_Bench.union_hole.Slab -> PF_Bench.union_hole.Slab is 14.0 studs across, the real limit is 10.7 (6.5 is safe): 130%." call 282 ms; spots 156, regions 2, checked 50 pathfind NoPath (0 waypoints)
- **terrain_platform** (a 8.05 gap (75%) from a part onto a Rock terrain block 12 x 4 x 8) "Reachable (plan only): 2 moves, 1 jumps, hardest PF_Bench.terrain_platform.A -> Terrain (7.1 of 10.8 studs, 65%, hard)." call 167 ms; spots 154, regions 2, checked 24 pathfind NoPath (0 waypoints)
- **mesh_platform** (a 5.37 gap (50%) from a part onto a MeshPart 12 x 2 x 8 (rbxasset://fonts/torso.mesh)) "Reachable (plan only): 2 moves, 1 jumps, hardest PF_Bench.mesh_platform.A -> PF_Bench.mesh_platform.Mesh (5.4 of 10.7 studs, 50%, safe)." call 537 ms; spots 160, regions 2, checked 24 pathfind Success (4 waypoints)
- **off_baseplate** (an obby over a Baseplate 5 below, with one gap at 110%) "Reachable (plan only): 5 moves, 2 jumps, hardest PF_Bench.off_baseplate.Obby.P1 -> PF_Bench.off_baseplate.Obby.P2 (8.1 of 10.7 studs, 75%, hard). Leaves the course 1 time: PF_Bench.off_baseplate.Obby.P2 -> PF_Bench.off_baseplate.Obby.P3 is 11.8 studs across, the real limit is 10.7 (6.5 is safe): 110%, so the route leaves the course at PF_Bench.off_baseplate.Baseplate." call 5169 ms; spots 5748, regions 4, checked 142 pathfind Success (7 waypoints)
- **off_water** (the same obby over Terrain water 4 below (M1 doesn't swim)) "Not reachable (plan only): PF_Bench.off_water.Obby.P2 -> PF_Bench.off_water.Obby.P3 is 11.8 studs across, the real limit is 10.7 (6.5 is safe): 110%. Not judged in Edit mode: Terrain water (swimming isn't planned yet)." call 191 ms; spots 108, regions 3, checked 54 unjudged: Terrain water (swimming isn't planned yet) pathfind Success (10 waypoints)
- **obby_possible** (the same obby over a Baseplate with every gap at 75%) "Reachable (plan only): 3 moves, 2 jumps, hardest PF_Bench.obby_possible.Obby.P1 -> PF_Bench.obby_possible.Obby.P2 (8.1 of 10.7 studs, 75%, hard)." call 287 ms; spots 3828, regions 4, checked 36 pathfind Success (10 waypoints)
- **goal_in_workspace** (a walk of 40 on the Baseplate to a goal placed directly in Workspace (any route counts)) "Reachable (plan only): 1 moves, no jumps." call 830 ms; spots 6144, regions 1, checked 0 pathfind Success (2 waypoints)
- **steep_ramp** (a 70 deg wedge up to a platform 12 above (MaxSlopeAngle 89, walkable 65)) "Not reachable (plan only): PF_Bench.steep_ramp.Floor -> PF_Bench.steep_ramp.Top is 12.0 studs up, the highest ledge is 8.2." call 130 ms; spots 186, regions 2, checked 36 pathfind NoPath (0 waypoints)
- **ramp_60** (the same with a 60 deg wedge) "Reachable (plan only): 1 moves, no jumps." call 175 ms; spots 216, regions 1, checked 0 pathfind NoPath (0 waypoints)
- **canquery_bridge** (a 16 gap with a bridge, CanCollide on and CanQuery off (F10: still solid to queries)) "Reachable (plan only): 1 moves, no jumps." call 169 ms; spots 168, regions 1, checked 0 pathfind Success (2 waypoints)
- **trigger_goal** (the goal is a CanCollide-off box 6 x 8 x 6 standing on B) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.trigger_goal.A -> PF_Bench.trigger_goal.B (6.0 of 10.7 studs, 56%, safe)." call 135 ms; spots 72, regions 2, checked 18 pathfind Success (4 waypoints)
- **floating_goal** (the goal floats 20 up over nothing) "Nothing walkable touches the goal PF_Bench.floating_goal.Goal." call 174 ms; spots 72, regions 2, checked 0 pathfind Success (4 waypoints)
- **starterplayer_speed** (StarterPlayer.CharacterWalkSpeed 24 (restored after), no agent: a 14.22 gap, 85% at 24, 132% at 16) "Reachable (plan only): 1 moves, 1 jumps, hardest PF_Bench.starterplayer_speed.A -> PF_Bench.starterplayer_speed.B (14.3 of 16.7 studs, 85%, hard)." call 196 ms; spots 72, regions 2, checked 18 pathfind NoPath (0 waypoints)
- **big_map** (4835 parts: a ground, 1528 houses, an obby of 200 platforms over 2772 studs corner to corner, 30 above the ground) "Reachable (plan only): 397 moves, 199 jumps, hardest PF_Bench.big_map.Obby.P114 -> PF_Bench.big_map.Obby.P115 (7.5 of 10.0 studs, 75%, hard)." call 9825 ms; spots 14490, regions 201, checked 5730 pathfind NoPath (0 waypoints)

## Earlier runs

- Run 1 (10:47 UTC, 504698a): 47 of 49. `laser` failed: a course folder named `laser` is a whole-name hazard folder (spec 8.3), so its own floors were hazards and the route found "No floor at the start"; the course is now `laser_gap`. `big_map` stopped after 45.1 s (212,882 spots): the off-course ground under the whole obby was scanned and graphed; the course-first pass (25c0bfe) fixed it. That place had jump height 7.2 (real limit 11.25). Its Studio window later died (GPU device lost), and the reopened saved place uses JumpPower 50, so the later runs' numbers differ; the courses scale with them.
- Run 2 (11:10 UTC): 49 of 49, `big_map` 9,223 ms. Its `big_map` summary read "200 moves, 100 jumps", which were the counts of the move list after its cap of 200. The summary now counts every move (25c0bfe), as this run's 397 moves and 199 jumps show.

## Final verification (after 25c0bfe)

- `luau-compile --null plugin/RobloxMCP.lua plugin/pathfinder/*.luau`: compiled, exit 0.
- `node plugin/test/locals.mjs`: peak 193 of 200.
- `node plugin/test/run.mjs`: every chunk and pathfinder test file passed (25 files), exit 0.
- `selene RobloxMCP.lua pathfinder` (in `plugin/`): 0 errors, 0 warnings.
- `node plugin/test/typecheck.mjs --defs globalTypes.PluginSecurity.d.luau`: no new diagnostics (46 known); `plugin/pathfinder` clean (13 files).
- `node plugin/pathfinder/embed.mjs --check`: up to date.
- `cd server && npm test` (Windows): 1119 tests, 1089 pass, 0 fail, 30 skipped.
- `.\server\bench\install-dev-plugin.ps1 -Remove`: removed; `RobloxMCP_PFDev.lua` no longer exists.
- `git status`: only this commit's files (the bench tools, the courses and this note).
