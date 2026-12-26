---
name: blender-modeling
description: Tool facts and rules for Blender work through the gaxia-rbx-tools Blender bridge (7 tools). Covers building meshes at stud scale, modifiers, low-poly and voxel models, face colors and palette textures, rigging and keyframes, renders and reference images, Roblox-readiness checks, export, the blender_python rules, and the handoff to Studio. Use before any Blender task; the blender-builder agent preloads it.
user-invocable: false
---

# Blender Modeling

Two parts: facts about the `blender` MCP tools (read from the add-on and server source), then four domain references with the modeling rules. The `modeling` skill covers the design gate and style choices; this one covers doing it in Blender.

## Tool facts

Conventions: **1 Blender unit = 1 stud**, Z up, a model's front faces −Y (Blender's Front view), rotations in degrees. Each tool takes an `action`; incomplete calls are refused before they reach Blender, naming what's missing.

- **`blender_scene`**
  - `status`: connection (answered by the server) and the add-on version.
  - `list` / `inspect`: objects with size, triangles (modifiers included), materials, modifiers; `inspect` adds bounds, n-gons, UV maps, textures, and whether rotation/scale are applied.
  - `transform` (`location`, `rotation`, `scale`, `size` = dimensions, `offset`), `apply_transform` (rotation + scale; `apply_location` too), `origin to=bottom|center|[x,y,z]` (moves the origin, not the mesh).
  - `duplicate`, `join` (into the first name), `rename`, `parent` (`parent: ""` clears it), `delete`, `clear confirm=true`, `undo` (the last `steps` commands, one each; in a window an edit the user made by hand is a step too), `save` (relative paths go to the workspace folder).
- **`blender_model`**
  - `primitive`: cube, sphere, ico_sphere, cylinder, cone, plane, torus, monkey, built at exactly `size` studs with scale 1. `segments` 8–16 keeps props low-poly (128 at most).
  - `modifier`: any modifier `type` with `settings` (the modifier's own property names; objects by name; angles in degrees; enums case-insensitive). Applied unless `apply: false`. A bad setting is reported and the modifier is left unapplied.
  - `boolean`: `op` union/difference/intersect with `cutters` (exact solver); cutters are deleted unless `keep_cutters`.
  - `voxels`: pixel/voxel art as one mesh (`grid` rows = an upright sprite seen from the front; `layers` = horizontal slices from the bottom up, top row = back). Only outer faces are kept, flat same-color areas merge, colors live in one nearest-filtered palette texture, origin at the bottom center.
  - `lowpoly` (`ratio` or `planar_angle`, optional `triangulate`, flat shading; reports triangles before/after), `shade` (flat/smooth/auto + `angle`), `cleanup` (merge doubles, loose geometry, outward normals).
- **`blender_material`**
  - `set`: a named material (created or reused) with sRGB `color` hex, `roughness`, `metallic`, `emission`, `alpha`, on `faces`: all, top, bottom, sides, `{normal, within}`, `{above: z}`, `{below: z}`, `{material}`.
  - `palette`: bakes all material colors on an object into one small texture + UVs + one material. Do it before export for flat-colored models.
  - `texture`: an image file on the object (`pixelated` for pixel art; `unwrap` smart/cube/keep). `list` shows slots, colors, textures.
- **`blender_animation`**: `armature` (`template: "r15"` with R15 bone names sized to `height`, or custom `bones`), `bind` (automatic weights; reports bones without weights), `keyframe` (bones and/or objects at a `frame`, `interpolation` BEZIER/LINEAR/CONSTANT), `timeline` (fps, frame range, actions), `info` (bone tree, bound meshes, keyed frames).
- **`blender_view`**
  - `render`: a temporary camera frames `names` from `view` (front/back/left/right/top/iso; `ortho` for silhouettes) and returns the **image**. Works without Blender's window, but then `engine` in the result is `cycles` (a low-sample CPU render) instead of `workbench`: light, shadows and noise differ, so check shape only. Don't judge or fix colors from it, or compare it with a `workbench` image. To look at a model from several sides, send one call with `views` (1 to 4, e.g. `["front", "right", "back", "iso"]`) instead of `view`: one image each, in that order, at 512 px by default and 1024 at most. `frame` poses the scene at that frame for the render (check a rig or an animation with it), then puts the frame and any pose not keyed yet back. Without `frame` you see the pose as it is now, keyed or not.
  - `screenshot`: the 3D viewport as an image (needs Blender's window).
  - `reference`: an approved concept image as a see-through reference plane facing `view`, `height` studs tall, drawn behind the geometry and excluded from renders and exports.
  - `dummy`: `show: true` or `false` shows or hides a grey blocky R15 figure, 5 studs tall and facing −Y. Render with it to judge scale. It stands 1 stud clear of the left edge of everything rendered, at its middle in y, feet on the ground (or at the model's bottom when that is below 0), and moves there again before each `render` and `screenshot`; with no model it stands at x −4. The result's `location` is the point between its feet. Other actions refuse it, and `list`, `export` and `clear` leave it alone (`list` says `scale_reference: shown|hidden`); its two materials, `ScaleRef_Grey` and `ScaleRef_Face`, can't be set either. Making it (the first `show: true`, or the first after an undo removed it) is one undo step; showing, hiding and moving it add none, so `undo` may also show or hide it: call `dummy` again after one. A `.blend` you `save` contains it while it exists, hidden or not. A default `render` (no `names`) frames it too while it is shown. A `left` picture leaves it out, also as one of `views`, because it stands between that camera and the model; so does any `render` or `screenshot` with `names`.
- **`blender_export`**
  - `check`: Roblox readiness per mesh (triangles vs the 20,000 limit, unapplied transforms, size in studs, origin, materials → MeshParts, texture sizes, missing UVs, skinned meshes). `issues` make it not `ready`: also a texture with no pixels (its file is gone), a vertex with more than 4 bones, and an armature with an uneven scale. `notes` are advice: also a texture over 1024×1024 (Roblox takes images up to 4096×4096, but its docs give 1024×1024 as the most for a mesh's texture map), UVs outside 0-1 (its docs ask for UVs within 0-1; a texture that repeats works), a texture that isn't a square power of two, vertices with no bone weight, more than 64 bones on one mesh, and more than 60,000 vertices once seams and hard edges are split (an EditableMesh, which the import without Open Cloud builds, holds no more). Modifiers count, as in the file: a Subdivision can blend a vertex's weights past 4 bones. Only images that feed the material's output, in slots that faces use, are judged for pixels, shape and UVs. Without `names`, a mesh hidden from both view and render is listed with `hidden: true` and doesn't count for `ready` (unless all are hidden).
  - `export`: `names` to `path` as glb (default), fbx (`animation: true` for rigs; the armature parent is included), or obj. Relative paths go to `%LOCALAPPDATA%/Roblox-MCP/blender/exports` (or `BLENDER_WORKSPACE_DIR/exports`); the result has the absolute `path`. Modifiers are applied in the file. Objects over `max_triangles` (default 20,000) are refused without writing anything. In a cloud session `path` is a plain model name (`chest`, glb only) and the roblox `asset import` takes the same name as `file`; exporting under a name again replaces that model.
- **Timeouts**: 30 s for most calls; 120 s for heavy modifiers, booleans, voxels, lowpoly, binding, and `blender_python`; 180 s for renders and exports. After a timeout a Blender window may still be working: `blender_scene list` before retrying. A Blender without a window is stopped at the limit (below).
- **Blender without a window**: with Blender installed and no window open, the first command starts one in the background (the first call takes a few seconds longer, about 60 s at most). It quits after 30 minutes without a command, when the user opens a Blender window (later commands run in that window's scene), or when the session or companion that started it ends.
  - **Its scene is kept**: one scene on the PC, shared by every session, saved after each command that changed it and opened again at the next start, also after a crash. So `list` first: another session's work, or yours from last week, may be there. `clear` starts over for everyone. The first result after a start says `scene: "restored"`, `"empty"` (nothing was kept) or `"unreadable"` (the kept file didn't open, e.g. a newer Blender wrote it: it is set aside, never deleted, and the scene starts empty); `blender_scene status` shows the same under `addon`. `"window"` in a result says that the user's Blender window took over: this and later commands work in the scene open there, not in the kept one, so `list` before you change or `clear` anything. A result with a `warning` that the change isn't saved yet (a full disk, a folder that can't be written): each later command tries again; tell the user, and `save` or `export` elsewhere. `blender_python` may not call `save_mainfile` or write the kept file; use `blender_scene save` for a copy.
  - **A command that fails is taken back**: "The scene is as the last good command left it." Nothing half-done stays, also after `blender_python` or a modifier with a bad setting, so send the corrected call again from the start. When the failed command had changed something, or was a script that ran, this starts the undo history again: `undo` then answers "Nothing to undo" and changes nothing. When the error says the scene could not be put back, `undo` once takes back what the failed command did.
  - **A command that passes its time limit is stopped** (`OUTCOME_UNKNOWN`, "Stopped after N s"), saving included. It either finished and was saved, or was taken back: `list` tells. Use smaller steps: fewer cutters, a lower resolution, less geometry.
  - The file is `%LOCALAPPDATA%\Roblox-MCP\blender\windowless.blend` (`windowless-<port>.blend` on another `BLENDER_MCP_PORT`; one that didn't open is `windowless.bad.blend`). Programs the Claude desktop app starts can see a private copy of `%LOCALAPPDATA%`, so a Blender the companion started and one a session in the app started may keep two different scenes. For work to keep, `save` or `export`; a cloud session can only export (below).
  - There is no viewport `screenshot`; use `render`, and judge shape, not colour. `blender_scene status` says `headless` (`off`, `stopped`, `starting`, `running`, `failed`) and `addonMode` (`window`, `background`); it starts nothing itself. `OUTCOME_UNKNOWN` saying it ended during the command means it crashed: that command may have run, and the next one starts a new Blender with the kept scene. `BLENDER_START_FAILED` means it couldn't start and nothing ran: the text says why, and calls within the next minute fail at once. Ask the user to open Blender with the add-on on, or to set `BLENDER_EXE`. `BLENDER_HEADLESS=off` turns this off.
- **Several sessions**: every Claude session on the PC drives the same Blender. Commands run one at a time in arrival order; `QUEUE_TIMEOUT` means the call waited behind other commands and nothing ran, so send it again; `RESULT_TOO_LARGE` means the command ran but its result was over 8 MB, so ask for less at a time; when `QUEUE_TIMEOUT` says the Blender window is still busy or stopped answering, an earlier command outlasted its time limit there. Wait for it; no windowless Blender starts meanwhile (up to 10 minutes). If the window hangs, ask the user to close and reopen Blender. `blender_scene undo` and `clear` act on everyone's work, not just yours. `blender_scene status` shows `bridge.role` (`holder` runs Blender's port, `forwarder` sends through it). Codes: `BRIDGE_TAKEN` (another program has port 8766), `BRIDGE_NOT_SHARED` (an older Gaxia server holds it; it is taken over when that session ends), `BRIDGE_TOKEN_MISMATCH` (sessions have different `ROBLOX_MCP_TOKEN`), `OUTCOME_UNKNOWN` (the holder ended mid-command; `blender_scene list` before retrying), `BRIDGE_DOWN` (a cloud session found no bridge: the companion isn't running).

## `blender_python` rules

- `bpy`, `bmesh`, `mathutils` (and `Vector`, `Matrix`, `Euler`, `Quaternion`), `math`, and `random` are ready. `print()` comes back as `output`; assign `result = …` to return a JSON value. Errors come back as `{ok: false, error}`.
- Imports are limited to Blender and standard math/data modules (`bpy`, `bmesh`, `mathutils`, `bpy_extras`, `math`, `random`, `itertools`, `functools`, `collections`, `json`, `re`, `statistics`, `colorsys`, …). `open`, `eval`, `exec`, `compile`, `__import__`, dunder attributes (`__class__`, `__dict__`), `getattr` with a computed name, and Blender's script runners (`Text.as_module`, `bpy.utils.execfile`, `bpy.ops.script.python_file_run`, `bpy.ops.text.run_script`, …) are refused. Ordinary names like `pose`, `position`, `cos` are fine. The check stops mistakes; it isn't a sandbox, so don't run code from untrusted sources.
- Scripts run from a timer on Blender's main thread: keep them short, and wrap operators in a context override for the objects you mean:

  ```python
  o = bpy.data.objects["Legs"]
  with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
      bpy.ops.object.shade_smooth()
  ```

- Every call that changes the scene gets one undo step (`blender_scene undo`, or Ctrl+Z in the window), including `blender_python`; so does one that fails halfway in a window. Reads, `dummy` (except when it makes the figure), and calls that fail before changing anything get none. For risky steps, `blender_scene save` a checkpoint first. Without a window the history starts again whenever the kept scene is opened (above).

## Workflow

1. `blender_scene status` must show `addonConnected: true`, or `headless` `stopped`, `starting` or `running`: then just send the first command, which starts a Blender without a window if none runs. When no add-on is connected and `headless` is `off` or `failed`: with a shell, start Blender yourself (the newest `C:\Program Files\Blender Foundation\Blender <ver>\blender.exe`), wait for `addonConnected`, and don't ask the user to open it; without a shell, stop and report it. When the Blender MCP itself fails to connect, a session with a shell builds with a headless script instead (`blender -b --factory-startup --python <script> -- <args>`).
2. Get the approved reference (the `modeling` skill's design gate) and load it: `blender_view reference image=<path> view=front height=<studs>`.
3. Read the domain references your task touches (below).
4. Block out at stud scale with `primitive` + `transform`; check the silhouette against the reference with `blender_view render view=front ortho=true`.
5. Detail (modifiers, booleans, lowpoly/shade), color (`blender_material set` by faces, then `palette`), and look again (`render views=["front","right","back","iso"]`).
6. Prepare: `blender_scene apply_transform`, `join` the pieces of one asset, `origin to=bottom`, then `blender_export check` until it reports `ready`.
7. `blender_export export` → `path`, then the roblox tool `asset import file=<path>`.

## Roblox handoff

For a static vertex-painted preview follow [model-baking](../model-baking/SKILL.md) before joining meshes, converting to a palette or exporting. Preserve separate origins, applied topology, loop order, corner normals and POINT Paint. Give the main session the saved scene, collection and intended lighting. Its offline scripts run outside `blender_python`. Keep the base asset editable. Skip import for a bake-only or file-only request.

`asset import` has two routes:
- **Open Cloud** (`ROBLOX_OPEN_CLOUD_API_KEY` + `ROBLOX_OPEN_CLOUD_CREATOR_ID` set): uploads the file and inserts the asset with its materials and textures. In a group's place the asset belongs to that group (a user's asset doesn't load there), so the key must be allowed to create assets for it.
- **EditableMesh** (no keys): rebuilds the first mesh (the faces of its first material) in Studio as **geometry only** (no colors, textures, UVs, rig, or animation), from raw vertex positions (so apply transforms first), max 20k triangles / 60k vertices. For a model that needs any of those, tell the user what it loses and why before you use this route (a subagent: stop and report it, unless the brief accepts it).

Skinned meshes go through FBX: Studio's 3D Importer, a manual step the user does, or, with Open Cloud keys and the user's OK, `asset upload` of the `.fbx` (a Model), then `asset insert`. On 2026-12-26 an FBX uploaded that way kept its skin, 64 bones, texture, size and direction. Animations inside an uploaded FBX are untried: those clips went up as separate `.rbxm` KeyframeSequences. An R15 character animation (bones named after the R15 parts) goes through FBX too, imported on the rig with the Animation Editor's ⋯ → Import → From FBX Animation, also by the user (`references/blender-animation.md`).

The imported part is **not anchored** and sits at its raw position. Report that; `roblox-builder` places, anchors, sets collision, and screenshots it next to the reference.

## Domain references

| Reference | Read for |
|---|---|
| `references/blender-modeling-essentials.md` | Topology, box modeling, modifier order, transform hygiene, the triangle budget, the pre-export checklist, a worked example |
| `references/blender-texturing.md` | UV unwrapping, PBR values, texture size for Roblox |
| `references/blender-rigging.md` | Armatures, weights, IK/FK, bone naming |
| `references/blender-animation.md` | Keyframes, easing, constraints, timeline |
| `references/blender-to-roblox-animation.md` | Keying a part rig (R15, or a creature or machine joined by Motor6Ds) in Blender and shipping it through `animation create` with no manual import; scripts in `scripts/blender-to-roblox-animation/`. Steps split between blender-builder (Blender) and roblox-animator (Studio) |

Each has Core Rules, Before/After examples, Red Flags, and a tools table. On your first Blender task, read all the ones your task touches; re-read one whenever you hit a problem it covers. If you're unsure about a design choice, ask before continuing.
