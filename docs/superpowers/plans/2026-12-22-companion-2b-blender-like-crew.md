# Companion step 2b: what Gaxia Crew's Blender does better

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development.

**Goal:** Bring the parts of Gaxia Crew's Blender worker that beat ours into the Blender bridge: work that survives a crash, a runaway command that is stopped, several views in one call, and a stricter Roblox check.

**Architecture:** Crew starts a Blender per step, opens the saved scene, runs the step and saves only if it ends well. We keep one long-lived windowless Blender (faster per command) and take the property that matters: the last good scene is on disk, and every start and every failure goes back to it. A window Blender keeps its own file and is never saved, reloaded or stopped.

**Tech stack:** Node 22+, Blender Python (`bpy`), `node --test`, `blender/test/addon_headless.py`.

**Spec:** docs/superpowers/specs/2026-12-20-companion-design.md (owner, 2026-12-22: "what Gaxia Crew does better, do it that way"). Crew's code, for reference only: `git -C C:/dev/gaxia-crew-worktrees/gaxia-crew-allages show origin/main:server/blender.mjs`, `server/blender/view.py`, `server/blender/export.py`.

## Global Constraints

- The Global Constraints of docs/superpowers/plans/2026-12-21-companion-2-blender.md hold here too (loopback only, at most once, secrets, Gemini-safe schemas, free ports in tests, commit by path).
- Nothing here changes a Blender that has a window: no autosave, no reload, no kill.
- The recovery file's path is fixed by the server; no session can name it, and no result shows it to a cloud session.
- Existing calls and result fields keep working; an older add-on in a window keeps working with the new server.

## Not taken from Crew, and why

- A new Blender per command: 2-5 s more per call; the saved scene gives the same safety.
- The Linux sandbox (tmpfs, bwrap, no network): Crew runs strangers' Python on a shared server; here the owner's own PC runs named actions, and cloud sessions have no `blender_python`.
- The bundle export and its delivery to Studio: it belongs to step 3, when cloud sessions may export.

## Review Focus

- A crash or full disk while saving: the previous good scene must still open.
- A command that fails halfway: the scene goes back; one that only looked (render, list, check) never reloads.
- A stop at the time limit while a window opens, or while the idle end or a takeover is under way.
- A recovery file that no longer opens (corrupt, or written by a newer Blender): start empty, keep the bad file aside, say so.
- Two sessions sharing the windowless scene: one session's failure must not undo the other's finished command.

---

### Task 1: The windowless scene survives

**Files:** `blender/addon/headless_runner.py`, `blender/addon/GaxiaRbxTools_Blender.py` (a hook around `dispatch`), `blender/lib/headless.mjs`, `blender/lib/bridge.mjs`, `skills/blender-modeling/SKILL.md`, `server/cloud/README.md`; tests in `server/test/blender-headless.test.mjs` and `blender/test/addon_headless.py`.

- [ ] The runner gets `--scene <file>`: `%LOCALAPPDATA%\Roblox-MCP\blender\windowless.blend` (an option of `createHeadless`, so tests use a temp folder). A second bridge port gets its own file name (`windowless-<port>.blend` when the port isn't 8766).
- [ ] After every command that may change the scene and ended well (every action outside `READ_ONLY`, plus `blender_scene undo` and `blender_python`), save there: write a sibling temporary file with `save_as_mainfile(copy=True)`, then `os.replace`. The result is sent after the save; a failed save doesn't fail the command, it adds `warning` to its result.
- [ ] A command that may change the scene and fails: reopen the last good file (`open_mainfile(use_scripts=False)`; no file yet: an empty scene with the dummy) and end the error text with "The scene is as the last good command left it."
- [ ] At start: open the file when it exists (`use_scripts=False`), else an empty scene with the dummy. A file that doesn't open is renamed `windowless.bad.blend` and the scene starts empty. The first result after such a start that touches the scene carries `scene: "restored" | "empty" | "unreadable"`, and `blender_scene status` shows the same for the running one. `blender_scene clear` empties it and is saved like any command. The dummy's shown/hidden state survives.
- [ ] A command handed to the windowless Blender that passes its time limit: answer `OUTCOME_UNKNOWN` with "stopped after N s; the scene is as the last good command left it", end that process (the pid we started only), start a new one when commands wait. With this, a windowless Blender never owes a result.
- [ ] Docs: the "work is lost when it quits" limit goes; say what is kept, where, that it is one scene shared by every session, and that `clear` starts over.
- [ ] By hand with a real Blender: make a cube, kill the process, call `blender_scene list` -> the cube is there; make a boolean that fails -> the scene is unchanged; time a small command before and after (report both; saving should add well under 0.5 s on a small scene).
- [ ] Commit `feat(blender): the windowless scene survives a crash`

### Task 2: Several views in one call, and a posed frame

**Files:** `blender/tools.mjs` (`VIEW`), `blender/addon/GaxiaRbxTools_Blender.py` (`view_render`), `blender/lib/result.mjs`, `server/lib/companion-policy.mjs` only if needed, `skills/blender-modeling/SKILL.md`, `skills/orchestrator/references/tools.md`; tests beside the existing ones for each.

- [ ] `blender_view render` takes `views`: 1 to 4 of front, back, left, right, top, iso, instead of `view`; each is its own image, in order, at `resolution` (default 512 with `views`, else 768 as today). The camera, dummy placement and engine rules are shared. The result lists `views`.
- [ ] `frame`: a whole number; the scene is posed at that frame for the render and put back after.
- [ ] The add-on answers `images: [{view, image_base64, mime}]` for `views`; `result.mjs` turns each into an image block after one JSON block without bytes. `view` alone keeps today's shape. The reply stays under the bridge's and the relay's body limits at the largest allowed `resolution` (cap it for `views` at 1024 and refuse more with a clear text).
- [ ] An older add-on that ignores `views` still answers one image: the server adds a `hint` that the add-on is older (follow the existing version hint).
- [ ] Tests include a four-view render through the companion's end-to-end path or the relay's size check, and a posed frame that differs from the rest frame.
- [ ] Commit `feat(blender): several views and a posed frame in one render`

### Task 3: The Roblox check catches what Studio would reject

**Files:** `blender/addon/GaxiaRbxTools_Blender.py` (`_readiness`), `blender/tools.mjs` (`EXPORT` description), `skills/blender-modeling/SKILL.md`; tests in `blender/test/addon_headless.py`.

- [ ] `blender_export check` adds, per object, from Crew's gates:
  - vertices with more than 4 bone influences (issue), vertices with no bone weight on a skinned mesh (issue), more than 64 bones used by one mesh (issue)
  - UVs outside 0-1 on a textured mesh (note: tiling works in Roblox)
  - a texture that isn't square or a power of two (note), or has no pixels in memory or on disk (issue)
  - more than 60,000 vertices after splitting seams and hard edges (issue)
  - an armature with an uneven scale (issue)
- [ ] Verify each limit against Roblox's current docs before writing it as an issue; where the docs don't say so, make it a note and say why in the report.
- [ ] Existing fields and texts stay; `export` refuses only what it refuses today.
- [ ] One failing and one passing case per check. Commit `feat(blender): the export check covers skins, UVs and textures`
