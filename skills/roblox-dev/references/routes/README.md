# Routes: how a request finds its skill and its references

The owner wants one entry point that picks the right skill and context by itself (2026-10-22: "งาน ui ก็จะ route ไป ui skill", then "each lane should talk to me, plan, and route deeper").

Routing has three levels:
1. **Lane.** `SKILL.md` picks one lane from the request.
2. **Intake.** The lane file asks only what is still unknown, then states a short plan.
3. **Deeper route.** The lane file names the plugin skill to load and the roblox-dev references to read for the exact case.

## Rules for every lane
- **One owner per task.** Pick the lane whose result is the deliverable. Example: "a shop that sells coils" is the ui lane when the ask is the window, and the systems lane when the ask is the purchase logic. A task that needs 3 or more lanes at once goes to the game-design lane (it plans and runs `roblox-mcp:orchestrator`).
- **Recall before you ask.** Read project memory, the project's `CLAUDE.md`, MAP-Design.md and UI-Design.md first. Never ask what they already answer.
- **Intake is short:**
  - At most 3 questions, in one AskUserQuestion call.
  - Each question has 2–4 concrete options, with the recommended one first and marked "(Recommended)".
  - Skip intake when the request is already specific: a fix with a clear target, a number to change, a follow-up to the last task.
  - Ask in the owner's language.
- **Say the plan in 2–4 lines before building:**
  - what you will make
  - which skill and references you are using
  - how you will verify it
  - what needs the owner's OK
  
  Don't wait for a reply unless the plan includes money, publishing, deleting, or a design gate.
- **Design gate is not intake.** A new visual look still needs references and 2–3 options shown to the owner (`working-rules.md`). Intake decides *what*; the gate decides *how it looks*.
- **Switch lanes when the work turns out to be something else.** Say so in one line, open the other lane file, and don't re-ask what you already know.
- **Loop bound.** If the owner rejects the same result twice, stop guessing. Ask one sharper question, or show 2–3 options side by side.
- **The owner's rules win.** `SKILL.md`'s standing rules beat anything in a plugin or rbx-* skill. `roblox-official-skills.md` lists the adaptations for rbx-* skills.

## Lanes
| Lane | File | Typical requests |
|---|---|---|
| Game design and big features | `game-design.md` | new game, new zone or mode, "add an event", GDD, retention ideas, multi-part features |
| World | `world.md` | map, level, obby stages, island, lobby, terrain, lighting, water, prop placement fixes |
| Models | `models.md` | props, creatures, decor, Blender, meshes, Soft Facet, replacing blockout art, free models |
| UI | `ui.md` | HUD, buttons, menus, shop window, popups, in-world signs and boards, phone layout, restyles |
| Systems | `systems.md` | gameplay code, data saving, economy and currency, anti-cheat, purchases code, analytics |
| Motion and FX | `motion-fx.md` | animation, emotes, rigs, sound, music, particles, VFX, game feel |
| UGC and store | `ugc-store.md` | UGC items, game passes, developer products, prices, badges, icons, thumbnails |
| Fix and performance | `fix-perf.md` | "it's broken", errors, flicker, lag, tests, review a change, AC false positives |
