# Routes: how a request finds its skill and its references

The owner wants one entry point that picks the right skill and context by itself (2026-10-22: "งาน ui ก็จะ route ไป ui skill", then "each lane should talk to me, plan, and route deeper").

Routing has three levels:
1. **Lane.** `SKILL.md` picks one lane from the request.
2. **Intake.** The lane file asks only what is still unknown, then states a short plan.
3. **Deeper route.** The lane file names the plugin skill to load and the roblox-dev references to read for the exact case.

## Rules for every lane
- **One owner per task.** Pick the lane whose result is the deliverable. Example: "a shop that sells coils" is the ui lane when the ask is the window, and the systems lane when the ask is the purchase logic. A task that needs 3 or more lanes at once goes to the game-design lane (it plans and runs `roblox-mcp:orchestrator`).
- **Recall before you ask.** Read project memory, the project's `CLAUDE.md`, MAP-Design.md and UI-Design.md first. Never ask what they already answer.
- **Ask until it is clear (hard rule).** Intake ends only when the clarity check in `SKILL.md` standing rule 15 passes: what, where, bounds and done are all known. If the answers leave a gap, or raise a new one, ask another round. Repeat as many rounds as it takes. **Never start building on a guess.**
- **Each round is short:**
  - At most 3 questions per AskUserQuestion call.
  - Each question has 2–4 concrete options, with the recommended one first and marked "(Recommended)".
  - Skip intake only when the request already passes the clarity check. Examples: a fix with a clear target, a number to change, a follow-up to the last task.
  - Ask in the owner's language.
- **Say the plan in 2–4 lines before building:**
  - what you will make
  - which skill and references you are using
  - how you will verify it
  - what needs the owner's OK
  
  Don't wait for a reply unless the plan includes money, publishing, deleting, or a design gate.
- **Tweak or new look?** A change inside an approved style (one colour, a size, a gloss on one more element) needs no gate. A new look, a new element style or a new visual area does.
- **Design gate is not intake.** A new visual look still needs references and 2–3 options shown to the owner (`working-rules.md`). Intake decides *what*; the gate decides *how it looks*.
- **Switch lanes when the work turns out to be something else.** Say so in one line, open the other lane file, and don't re-ask what you already know.
- **Loop bound.** If the owner rejects the same result twice, stop guessing. Ask one sharper question, or show 2–3 options side by side.
- **The owner's rules win.** `SKILL.md`'s standing rules beat anything in a plugin or rbx-* skill. `roblox-official-skills.md` lists the adaptations for rbx-* skills.

## Lanes
The one lane list is the table in `SKILL.md` ("Route first"). Each lane file here is named after its lane.
