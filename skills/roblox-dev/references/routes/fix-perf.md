# Lane: Fix and performance

Something broken, errors in the output, flicker, lag or low FPS, memory growth, tests, reviewing a change, anti-cheat false positives.

## Intake (ask only what is still unknown)
1. **Symptom and repro:** what the owner saw, where (stage, zone, device), and since when. A screenshot or console line beats a description.
2. **Device:** phone or PC, and Play in Studio or the live game. The live game may run an older Publish.
3. **Urgency:** a hotfix now (smallest change), or a root-cause pass?

Debugging order (`9arm-skills:debug-mantra`):
1. reproduce;
2. trace the failing path;
3. falsify the hypothesis;
4. check every breadcrumb.

Then fix.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| Runtime errors, logpoints, breakpoints | `scripting/references/debugging.md` | `studio-gotchas.md` |
| Flicker, untidy joints, faceted shapes | — | `quality-gates.md` (scripts in `references/scripts/`) |
| Lag, draw calls, part and triangle budget | `building/references/scene-health.md`, `scripting/references/profiling.md` | `race-level-design.md` (mobile performance) |
| Memory growth | `scripting/references/debugging.md` (memory) | `roblox-official-skills.md` (memory hygiene) |
| Unit tests in Edit | `scripting/references/unit-tests.md` | `roblox-official-skills.md` |
| Review a plan or diff | `9arm-skills:scrutinize` | `workflow.md` |
| Lag on a real phone or the live game | ask the owner for a Developer Console (F9) / MicroProfiler capture; `building/references/scene-health.md` in Edit meanwhile | `race-level-design.md` (mobile performance); rbx profilers need Play, and only when the owner isn't playing |
| Anti-cheat flags a real player wrongly | the systems lane | `obby-ugc-patterns.md` (report AC loosening; don't apply it) |
| API questions | `scripting/references/engine-docs.md` | — |

## Plan and verify
- **Plan line:** "Repro at X; cause Y (evidence); fix Z (n lines); verify by A; side effects B."
- **Done when:**
  - the repro passes after the fix, with output quoted;
  - nothing else regressed (`script check` / lint);
  - a LESSONS.md entry is added if a gate should have caught it.
