# Feature and defect workflow (Steps 1–5)

Use this chain for a production-quality pass: a new feature or mechanic, a world or decor pass, UI
work, or a "this looks wrong / flickers / is rough / has gaps" complaint. It reuses the
orchestrator's design gate and brief format; its designer-first and tester steps are overridden by
the owner's rules in SKILL.md. "Done" requires the Step 5 gates, with evidence.

## Rules
1. **Satisfy each step through its declared capability.** Note which capability you used.
2. **Strict order.** A step starts only when the previous step's exit condition is met.
3. **Backward jumps are allowed; forward jumps are not**, except in the two declared modes below.
4. **No early completion claims.**
5. **Don't ask "continue?"** between steps. Pause only for owner decisions: a design pick, money,
   a publish, a destructive change, an ambiguous target.
6. **Declared modes.** Pick one in Step 1 and state it.
   - **Feature mode:** run Steps 1–5. The default.
   - **Defect mode** (a complaint): Step 1 locates the parts. Run the matching Step 5 gates on them
     as the diagnosis. Fix (Step 3 or 4). Run those gates again. Skip Step 2.
   - **Right-size mode** (one property or one small edit, with the value given): a minimal Step 1 to
     find the exact target, apply the edit, then only the gates that apply.
     - For a UI look change, list the StyleSheets first and change the rule with `ui style`. An
       instance property overrides every sheet state, `:Hover` and `:Press` included.
     - Use `instance set` only for classic UI that has no sheet.

## Robustness
- **Pre-flight:**
  - Call `studio status` and `studio list`. They give the connection, Edit/Play mode, and the studio id.
  - If your session is not paired, pass `studio_target` on every call. Studio ids change after a
    restart. If two studios share the place name, run a one-line `script run` returning
    `RunService:IsEdit()` on each, and target the one that answers `true`.
  - If the `roblox` MCP server is not connected, STOP and tell the user.
  - If Play is running, make no camera moves and no screenshots. Edits still land in Edit.
  - Confirm the subagent types you plan to use exist (`gaxia-rbx-tools:roblox-builder`, `-scripter`,
    `-ui`, `-fx`). If one is missing, do that work yourself.
  - If the roblox Blender bridge is down (often "Connection closed", because another session owns
    its port), use the Blender desktop MCP with Blender open, or run Blender headless. If
    both are down, give the owner the cause and the options before you use the `mesh` tool
    (orchestrator skill, "Tools: never skip one silently"); its output is a mock-up.
- **Baseline and scope:** before changing anything, run the Step 5 detection gates on the paths you
  will touch and save the output. A gate passes when it shows **no new hits in touched paths**.
  Report pre-existing defects; don't fix them unasked.
- **Loop bound:** at most 2 fix rounds per defect (one part path, one gate) and 3 full Step 5
  passes. Then STOP and report the defect with its evidence.
- **Artifact hand-off:** each delegated step gets a written brief with the studio id, exact paths
  and numbers, the contracts (tags, attributes, remotes, prompt and template names), "don't
  undo/redo, don't Play", its done-criteria and the return format. Results come back as path lists
  plus check output; feed those paths into Step 5.
- **Gate-not-met recovery:**
  - A subagent returns without its done-criteria: re-brief it once, then do the work yourself or
    report it. Never relay a self-report as verified.
  - The target is ambiguous: use `explore selection`, the owner's screenshot, or ask.
  - No approved look: ask the owner, or offer 2–3 options.
  - A screenshot gate is blocked by Play: skip it with a note.
  - A script returns `errors` (e.g. meshes owned by another creator): list them as unchecked.

## Step 1 — Scout and frame
**Capability:** read-only `explore` (`overview`, `tree`, `inspect`, `grep`, `find`, `selection`).
- Find what already exists. Grep scripts one term per call (`|` alternation is unreliable).
- Inspect what the owner pointed at.
- Map each item to an owner: world → builder, gameplay code → scripter, ScreenGuis → ui,
  sound and VFX → fx, rigs → animator.
- Read the project's patterns reference (e.g. `obby-ugc-patterns.md`).
- **Exit:** mode chosen, every item mapped, existing parts and code named, baseline saved.

## Step 2 — Design gate and briefs   [Feature mode]
**Capability:** the "Design gate" and "Writing a brief" sections of `gaxia-rbx-tools:orchestrator`.
- Visual work needs an approved look: the owner's screenshots or praise, the existing palette, or
  `design fetch/show` references. Skip the gate only when the owner supplied the design or said
  "your call", and say which applies.
- **New mechanics:** reuse an existing tag contract, place the piece inside its stage model, make it
  the island itself or a flush inset, and propose physics values from the project's gap table for
  the owner's OK (an anti-cheat may read them).
- **Exit:** one brief per owner, each with checkable done-criteria.

## Step 3 — Build the world   [when the world or decor changes]
**Capability:** a `gaxia-rbx-tools:roblox-builder` subagent; do small fixes yourself.
- Publish sculpted meshes after the owner's OK (ask once per turn, batching every mesh). An
  unpublished or edited mesh shows as a **box** in Play.
- For a mesh shared by copies: edit and publish one, then run `scripts/apply_mesh_copies.luau`.
- `mesh create` with `span` refuses `position`. For a multi-piece prop (a bone: shaft, flares, 4 knob
  spheres) create a tiny sphere at the pivot, buried inside the first piece, and `add` every piece with
  `span` / `position` in local studs. Keep the old part's size so re-pointed copies don't stretch.
- Never move tuned gameplay parts (platform tops, gaps, launch values) to fix looks. Adjust decor.
- **Exit:** paths and published asset ids returned, bounds re-inspected, a screenshot if Edit is free.

## Step 4 — Code, UI, effects   [when behaviour, UI or VFX change]
**Capability:** `gaxia-rbx-tools:roblox-scripter`, `-ui` and `-fx` subagents, in parallel only when they
write to separate trees.
- Cosmetics run client-side and are driven by tags. Never change values the server or an
  anti-cheat reads.
- Hook client events through a Signal or BindableEvent. Reuse the place's libraries.
- Pure logic changed (economy math, anti-cheat zones, schedules): add or run Edit-mode unit tests
  written from the contract (`roblox-official-skills.md`). A failing case is a suspected bug to
  report, not a test to loosen.
- **Exit:**
  - `script check` passes on every touched script;
  - `ui lint screens=["all"]` is clean if a GUI was touched;
  - the unit tests pass, or each failure is reported as a suspected bug.

## Step 5 — Quality gates (each that applies to the touched paths)
**Capability:** `quality-gates.md` and `scripts/`. To run a script, read the file and pass its text
as `script run code=<text>`, or for the run op, `mesh edit ops=[{"op":"run","code":<text>}]`.
1. `build lint` on the touched zones.
2. `scripts/zfight_parts.luau` with `ROOTS` = the touched folders (cylinders, wedges and mesh
   boxes, which lint skips).
3. `scripts/mesh_overlap_check.luau` with `PATHS` = every new or edited mesh. Fix with `mesh edit`
   plus `scripts/mesh_recess_runop.luau`, re-check, publish, propagate.
4. `scripts/joint_check.luau` with `ROOTS` = the touched folders. Fix every `steps` and `edgeOnly`
   hit; look at `partialInfo` before acting (big overhangs are usually intentional).
5. Meshes: every shown copy is on the published asset (`mesh info` → `published.current: true`),
   or is reported as "unpublished, box in Play".
6. GUIs: full-screen ones set IgnoreGuiInset, and their buttons sit clear of the top bar.
7. The plausibility check (`plausibility.md`) and one Edit-mode screenshot per milestone.
8. After a big world pass: `scripts/scene_health.luau` (quality gate 8).
9. If product or pass code was touched: the receipt gate (quality gate 9).
10. If `StreamingEnabled` is on and LocalScripts or teleports were touched: the streaming checklist
    (quality gate 10).
- **Exit:** each gate's output captured, no new hits. A failure goes back to Step 3 or 4 within the
  loop bound.

## Completion
Report in the owner's language: what changed by area, what you verified and how, what to try in a
fresh Play, approvals used and still needed, pre-existing defects noticed, and anything you
couldn't do. Then fold the lessons into this skill (SKILL.md, "Keep this skill growing").
