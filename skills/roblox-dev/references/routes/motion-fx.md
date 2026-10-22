# Lane: Motion and FX

Character and creature animation, emotes, rigs, moving machines, sounds and music, particles and VFX, game feel ("juice").

## Intake (ask only what is still unknown)
1. **What moves or plays, and when:** the trigger (spawn, catch, purchase, night) and how long it lasts.
2. **Tool:**
   - animation: Studio keyframes, or Blender (`blender-roblox-animation`), which publishes group-owned animations;
   - sound: existing verified ids, or new ones.
3. **Budget:** mobile particle and sound limits. Should it be client-only? Ask only for a large or always-on effect.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| Rig, keyframes, emote, NPC motion | `roblox-mcp:animation` | `production-flow.md` (which tool animates what) |
| Animation made in Blender | `blender-roblox-animation` | — |
| Sound, music, ambience | `roblox-mcp:audio-vfx` | — |
| Particles, beams, glow, VFX | `roblox-mcp:audio-vfx` | `quality-gates.md` |
| Water or waterfall effects | `roblox-mcp:audio-vfx` | `water-vfx.md` |
| A tween or physics mover in code | the systems lane | `systems.md` |

## Plan and verify
- **Plan line:** "Client VFX X on event Y (audio-vfx); preview in Edit; particle count N; publish animation only with the owner's OK."
- **Done when:**
  - previewed in Edit;
  - the plausibility check is done (faces the right way, right scale);
  - no lights are left on during the day unless intended (`DayNightIgnore`);
  - every publish was approved.
