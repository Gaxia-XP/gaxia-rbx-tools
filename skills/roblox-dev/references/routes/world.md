# Lane: World

Maps, levels, obby stages and courses, islands and lobby hubs, terrain, lighting and atmosphere, water, placing and fixing props in the world.

## Intake (ask only what is still unknown)
1. **Phase:** blockout (greybox, `Placeholder = true`), vertical slice, or production art? "Map only" means no systems and no UI.
2. **Where and how big:** an existing zone to extend or a new area? Size, number of stages, or a reference picture.
3. **Theme and references:** the art direction, if MAP-Design.md doesn't already fix it. A new visual area needs the design gate (2–3 options).

Don't ask, just follow: approved physics, gap tables and platform tops are fixed. Changing them needs the owner's OK, so flag it and don't change it silently.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| New map, level or zone | `roblox-mcp:building` | `production-flow.md`, `race-level-design.md`, `templates/MAP-Design.md` |
| Obby stages, gaps, pads, water stages | `roblox-mcp:building` | `obby-ugc-patterns.md` (gap table), `race-level-design.md` |
| Islands, lobby hubs, cloud rings, boardwalks | `roblox-mcp:building` | `islands-and-hubs.md` |
| Two-team or side-view layouts | `roblox-mcp:building` | `two-team-arena.md`, `side-view-games.md` |
| Waterfalls, streams, splash | `roblox-mcp:audio-vfx` | `water-vfx.md` |
| A prop buried, floating, overlapping or tilted | — | `map-fixes.md`, `plausibility.md` |
| Lighting or day/night | `roblox-mcp:building` | `race-level-design.md` (lighting, mobile budget) |
| Realistic outdoor map: floor, scatter, mist, wind | `roblox-mcp:realistic-environment` | `terrain-meadows.md` |
| Realistic or moody lighting, day/night, clouds | `roblox-mcp:realistic-lighting` | — |
| Props that must be real meshes | the models lane | `models.md` |
| Moving hazards or mechanics with code | the systems lane | `systems.md` |

## Plan and verify
- **Plan line:** "Greybox zone X at (pos), N stages, Placeholder-tagged; overlap sweep, plausibility check, screenshots from spawn and above."
- **Done when:**
  - the overlap sweep is clean (`GetPartsInPart`);
  - collidable decor has CanQuery on (anti-cheat standables);
  - there is no z-fighting;
  - numbers are reported (ground y, sizes, gaps);
  - a screenshot was taken, with Play not running.
