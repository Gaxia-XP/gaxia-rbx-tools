---
name: roblox-game-builder
description: Use when a Roblox game concept has already been chosen and the user wants it built out for a small/solo studio. Triggers on /roblox-game-builder and asks like "turn this concept into a GDD / build package", "flesh out this Roblox idea into a full design", "make the balancing model and pitch deck for my game". To find or score a concept first, that is the roblox-trends skill.
---

# /roblox-game-builder — chosen concept → buildable + pitchable package

You orchestrate the build-out of ONE already-chosen Roblox game concept for a **small / new / solo studio** (low budget, mobile-first) into four deliverables, grounded in `PLUGIN_ROOT/knowledge/`. The user invokes only this skill; you drive every step yourself.

- **Outputs in English by default** (converse in Thai if the user writes Thai); if the user asks for the deliverables in another language, produce them in that language and **suffix the filenames** (e.g. `GDD-th.md`, `pitch-th.pptx`). You advise on design — you do **not** write Luau game code.
- **Deliverables, one folder `games/<game-slug>/`:** `GDD.md` (one consolidated 7-section design doc) · `balancing.xlsx` (a formula-linked tuning MODEL) · `fun-gate-checklist.md` (a grey-box Milestone-1 go/no-go) · `pitch.pptx` (a ~10-slide collaborator deck).


## Paths and requirements

`PLUGIN_ROOT` is the directory two levels above this skill's base directory. The knowledge base is `PLUGIN_ROOT/knowledge/`; `references/` and `templates/` are in this skill's base directory. `games/<slug>/` is in the user's current project, never the plugin folder. The balancing and pitch steps need Python 3 (`py` on Windows) with `openpyxl` and `python-pptx`; if either is missing, tell the user the `pip install` command instead of skipping the check.

## Rules
1. Drive each step yourself. A step that needs a spreadsheet/deck counts only when the **artifact file is actually produced**.
2. Strict order, one at a time; a step starts only when the previous step's exit condition is met.
3. **Backward jumps allowed, forward jumps never.** If a later step proves an earlier number wrong, fix it there (in the model), then go forward again.
4. **Full-package run:** no "done" until the pitch-deck file exists (`pitch.pptx`, or the suffixed `pitch-<lang>.pptx`) and every number reconciles to the model. **Right-sized single-artifact run** (see rails): done = that one artifact, verified.
5. Don't ask "continue?" between steps — auto-progress. Pause only for genuine user input (concept underspecified, or the fun-gate needs their real playtest).

## The five non-negotiables — WHY this skill exists (un-guided agents miss exactly these)
1. **The balancing artifact is a real MODEL — never prose, never a task list.** Separate INPUT cells (drain/regen rates, prices, coin/XP values, DAU, conversion %) from COMPUTED cells (session length, earn/session, faucet−sink net, ARPDAU, $/mo) with **cross-sheet links** across four sheets: core-mechanic · economy (faucets vs sinks) · progression · revenue. A prose "revenue check" paragraph, or a Week/Owner "spreadsheet" checklist, is a **FAIL — redo it**. Spec: `references/balancing-model.md`.
2. **Every economy/revenue number is a FIRST-PASS assumption and lives IN the model.** Never state "$215/month" or "1.4% conversion" as a derived fact in prose. Label it first-pass, put it in an input cell, let the sheet compute downstream.
3. **The fun-gate is a STANDALONE go/no-go with an explicit KILL branch** — and it tests *"is the grey-box loop FUN,"* NOT *"is the mechanic technically clean."* A single "did they laugh? if yes proceed" line is a FAIL. Template: `templates/fun-gate-checklist.md`.
4. **The pitch is SLIDES with a real contact slide** — not a prose recruitment letter, not "[fill in your handle]". Template: `templates/pitch-outline.md`.
5. **Ground or hedge every borrowed number, and make progression first-class.** A hit's CCU or a "+X% qPTR" lift is an estimate (`knowledge/08` / web) — cite & hedge it; never assert precise case-study figures as fact in collaborator-facing slides. Progression/retention (D1/D7 re-entry + a daily reason to return + a progression ladder, `knowledge/04`) is a **required GDD section**, not an afterthought.

## Robustness rails
- **Pre-flight the sub-skills.** This skill leans on `anthropic-skills:xlsx` (the model) and `anthropic-skills:pptx` (the deck). Confirm each is available before its step. **If unavailable, use the project's proven local path:** build the files directly with the `py` interpreter (`openpyxl` for .xlsx, `python-pptx` for .pptx). Never silently skip the artifact or downgrade it to prose.
- **Env reality (this machine):** no LibreOffice → you cannot visually render. **Verify the `.xlsx` by recomputing its formulas in Python** and the `.pptx` by extracting text; the files compute/render on open. `py` has openpyxl + python-pptx; plain `python` does not. Use **Tahoma** font for Thai decks. The npm path on the `G:\` Google-Drive mount corrupts — don't install node deps there.
- **Artifact hand-off is real, via files.** Write `GDD.md` first; the model's INPUT cells come from the GDD's numbers; the fun-gate cites the GDD's core loop; the deck pulls the GDD's hook + the model's headline numbers. Everything under `games/<game-slug>/`.
- **Gate-not-met recovery.** If the xlsx step returns a sheet with no formulas / no input-vs-computed split, that's non-compliance → re-invoke with `references/balancing-model.md`; do not accept it. Same for a prose "deck."
- **Loop bound.** If the fun-gate (or a re-scored concept) fails twice, STOP and tell the user the concept likely needs re-cutting — don't ping-pong.
- **Right-size.** If the user wants only ONE artifact ("just the balancing model"), short-circuit to that step, carrying the others' context.

## Step 0 — Frame the concept  [CONDITIONAL: if not already evaluated]
Lock the ONE differentiator axis and **stress-test its durability** ("still a moat weeks after launch, or cloned in days?"). If the concept hasn't been scored, run the **roblox-trends** Concept Evaluator first; if it would fail two gates, surface that before building anything. Set the first-pass assumptions you will model.
- Carry forward: a one-paragraph frame (genre/niche, audience, the one axis, MVP scope) → into the GDD.
- **Exit:** axis named + durability-checked; scope is kit-buildable in weeks, mobile-first.

## Step 1 — GDD
Write ONE consolidated `games/<slug>/GDD.md` from `templates/GDD.md` (7 sections). Progression/retention is its own section; include the first-60s mobile FTUE and a pre-committed **3-tier kill / pivot / SCALE** gate with numeric thresholds. Label every number first-pass.
- Carry forward: the GDD path; its numbers become the model's inputs.
- **Exit:** all 7 sections present; one axis consistent throughout; every number labeled first-pass; every system names its Gaxia package or says that Gaxia lacks it (load `gaxia-packages`).

## Step 2 — Balancing MODEL   **PREFERRED SUB-SKILL:** `anthropic-skills:xlsx` (or `py` + openpyxl) — **required = the real `.xlsx` by either path**
Build `games/<slug>/balancing.xlsx` exactly per `references/balancing-model.md`: 4 cross-linked sheets, input vs computed cells, color-coded. Pull inputs from the GDD.
- **Exit gate (two mechanical checks, not self-attested):** (1) `py "<skill base>/references/check_model.py" games/<slug>/balancing.xlsx` → must print **PASS** (rejects prose, task-checklists, `=B1`-trivial fakes; requires ≥4 sheets, ≥12 formulas, ≥2 cross-sheet links incl. a progression link, an IF verdict, <50% trivial). (2) `py "<skill base>/references/eval_model.py" games/<slug>/balancing.xlsx --show-all` → an independent formula oracle (no LibreOffice); confirm the verdict cells read as intended and there are **no `WARN`s**. Paste both outputs. (Hand-recompute is circular — don't rely on it.)

## Step 3 — Fun-gate
Write `games/<slug>/fun-gate-checklist.md` from `templates/fun-gate-checklist.md`: a standalone Milestone-1 go/no-go with PASS / FAIL / **KILL** branches, with "is the loop FUN" kept separate from "is the mechanic technically clean."
- **Exit:** explicit KILL branch present; gate is a separate artifact from the build schedule.

## Step 4 — Pitch deck   **PREFERRED SUB-SKILL:** `anthropic-skills:pptx` (or `py` + python-pptx) — **required = the real `.pptx` by either path**
Build `games/<slug>/pitch.pptx` from `templates/pitch-outline.md`: ~10 slides including a **real contact slide**. Hedge borrowed figures. Verify by text-extract.
- **Exit:** a slide deck (not prose) with a filled contact slide; headline numbers reconcile to the model.

## Completion
Only after `pitch.pptx` exists: summarize the four artifacts (with paths), confirm numbers reconcile to the model, and flag the first-pass numbers most needing playtest tuning. Offer to re-run the **roblox-trends** Trend Scan before the studio commits real time/money — genre heat is time-sensitive.
