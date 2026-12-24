# Routes: how a request finds its skill and its references

The owner wants one entry point that picks the right skill and context by itself (2026-10-22: "งาน ui ก็จะ route ไป ui skill", then "each lane should talk to me, plan, and route deeper").

Routing has three levels:
1. **Lane.** `SKILL.md` picks one lane from the request.
2. **Intake.** The lane file asks only what is still unknown, then states a short plan.
3. **Deeper route.** The lane file names the plugin skill to load and the roblox-dev references to read for the exact case.

## Rules for every lane
- **One owner per task.** Pick the lane whose result is the deliverable. Example: "a shop that sells coils" is the ui lane when the ask is the window, and the systems lane when the ask is the purchase logic. A task that needs 3 or more lanes at once goes to the game-design lane (it plans and runs `gaxia-rbx-tools:orchestrator`).
- **Recall before you ask.** Read project memory, the project's `CLAUDE.md`, MAP-Design.md and UI-Design.md first. Never ask what they already answer.
- **Ask until it is clear (hard rule).** Intake ends only when the clarity check in `SKILL.md` standing rule 15 passes: what, where, bounds and done are all known. If the answers leave a gap, or raise a new one, ask another round. Repeat as many rounds as it takes. **Never start building on a guess.**
- **Each round is short:**
  - At most 3 questions per AskUserQuestion call.
  - Each question has 2–4 concrete options, with the recommended one first and marked "(Recommended)".
  - Skip intake only when the request already passes the clarity check. Examples: a fix with a clear target, a number to change, a follow-up to the last task.
  - Ask in the owner's language.
- **A big design is grilled in rounds** (next section).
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

## Grilling a design: intake in rounds (owner, 2026-10-26)
The owner asked to keep this technique ("เอาเทคนิคซักไซ้รายละเอียดแบบนี้เข้า skills หน่อย"). In base-battle, 7 rounds turned a one-paragraph pivot into about 25 recorded decisions. The pivot was a Roblox lobby of plots, bots, raids on offline bases and live PvP. Use it for any redesign, new mode or new economy, where a one-line answer can hide a whole system.
1. **Research, then an options doc, then questions.**
   - Each option comes from references (genre games, shipped-game data), with pros, cons, the reference games and a recommendation.
   - The doc opens with the owner's decisions so far. Never re-ask or re-argue them. Offer options only inside them.
2. **Order the questions by impact.**
   - First what a mode *is* (does "play with bots" mean bot bases to attack, or a bot opponent?).
   - Then the economy rules, then the layout and feel, then testing logistics (test universe, alt accounts, Studio API access).
3. **Make each option concrete.**
   - Give numbers and the consequence in the owner's terms: "needs a new attacker AI, today only defenders have AI".
   - Name every passed rule the option would change.
4. **Record every answer at once.**
   - Write it into a numbered decisions list at the top of the doc, tagged with its round.
   - Quote a free-text ("Other") answer word for word, then write your reading of it in one line.
   - Say in the doc that this list wins over the option tables below it.
5. **Follow the chain that a new concept opens.** Ask its implied questions in the next round, until the chain closes.
   - Example: "the Vault protects a % of max capacity, rising with the Vault's level".
   - That answer implied a storage cap, then a way to level the Vault, then levels for other buildings.
   - The owner then chose levels for every building, which led to upgrade timers, then to how many builders work at once, then to what a building does while it upgrades.
6. **Read an ambiguous rule back as two worked examples, using the owner's own numbers.**
   - Example: "protected = ((current − safe capacity) ÷ 100) × X%".
   - Ask with both readings worked through: a safe of 2,000 at 60%, holding 5,000, protects 3,800 or 1,800.
   - Add the edge case: holding 1,500 protects all 1,500, or nothing.
   - The owner picks. Never pick for them.
7. **A later answer replaces an earlier one.**
   - Example: "bank can be raided too" replaced "only uncollected production can be raided".
   - Mark the old line as replaced, so the list never holds two rules for the same thing.
8. **When an answer changes a locked or passed rule, say so.**
   - Write in the record which rule it replaces.
   - Ask whether the change reaches the other modes. Here, "loot only on a win" for offline raids came back as "every mode".
9. **Mid-turn messages are decisions too.** Record them word for word in the same list. Example: "HQ ใช้เวลาอัปเกรดนานสุด…".
10. **Stop asking when the gaps are only numbers or small details.**
    - Write first-pass numbers yourself, labelled.
    - Mark every detail you proposed with `[เสนอ]` in the GDD, and collect them in one list for the owner to confirm.
    - Don't stop while what, where, bounds or done is still open (standing rule 15).

## Lanes
The one lane list is the table in `SKILL.md` ("Route first"). Each lane file here is named after its lane.
