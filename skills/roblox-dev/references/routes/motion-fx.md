# Lane: Motion and FX

Character and creature animation, emotes, rigs, moving machines, sounds and music, particles and VFX, game feel ("juice").

## Intake (ask only what is still unknown)
1. **What moves or plays, and when:** the trigger (spawn, catch, purchase, night) and how long it lasts.
2. **Tool:**
   - animation: Studio keyframes, or Blender (`blender-modeling/references/blender-to-roblox-animation.md`, then `animation create` and `animation publish`; group-owned when a group owns the open place);
   - sound: existing verified ids, or new ones.
3. **Budget:** mobile particle and sound limits. Should it be client-only? Ask only for a large or always-on effect.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| Rig, keyframes, emote, NPC motion | `gaxia-rbx-tools:animation` | `production-flow.md` (which tool animates what) |
| A creature's walk, flight, breath, claw or tail clips with their effects and sounds | `gaxia-rbx-tools:roblox-creatures` | `roblox-creatures/ice-dragon/playbook.md`, `dos-and-donts.md` |
| Animation made in Blender | `blender-modeling/references/blender-to-roblox-animation.md` | — |
| R6 clips from scratch in a Rojo project | `animation/references/scripted-r6-clips.md` | — |
| Sound, music, ambience | `gaxia-rbx-tools:audio-vfx` | — |
| Particles, beams, glow, VFX | `gaxia-rbx-tools:audio-vfx` | `quality-gates.md` |
| A pixelfx library effect, or one written in pixelfx's style (sprite sheet, particle flipbook) | `gaxia-rbx-tools:pixel-fx` (run by the main session: it needs Node and writes into the repo) | `references/carriers.md` |
| A 2D character, creature or mascot that moves inside a GUI | `gaxia-rbx-tools:animation-2d` (run by the main session: it needs Python and rojo) | its `playbook.md`, `pitfalls.md` |
| Pro-grade effect (measured card, lint, 3D preview) or a hand-drawn VFX texture of its own | `gaxia-rbx-tools:roblox-vfx-compose`, `gaxia-rbx-tools:roblox-vfx-art` (run by the main session: they need Python) | — |
| Shots, spells, thrown items and melee swings: when their damage counts, and where the hit effect plays | `audio-vfx/references/projectile-hits.md` | — |
| Water or waterfall effects | `gaxia-rbx-tools:audio-vfx` | `water-vfx.md` |
| A tween or physics mover in code | the systems lane | `systems.md` |

## Plan and verify
- **Plan line:** "Client VFX X on event Y (audio-vfx); preview in Edit; particle count N; publish animation only with the owner's OK."
- **Done when:**
  - previewed in Edit;
  - the plausibility check is done (faces the right way, right scale);
  - damage, death and rewards come when the shot or the weapon reaches the target, not when the attack starts;
  - hit effects were seen on a target walking at its real speed, and play on its body;
  - no lights are left on during the day unless intended (`DayNightIgnore`);
  - every publish was approved.
