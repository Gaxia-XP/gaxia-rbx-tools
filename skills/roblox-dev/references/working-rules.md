# Working rules: how to run every task for this owner

The owner's instruction (2026-10-16): work thoroughly and **don't skimp on checks to save credits**. Quality and correctness come before token cost. Every step below is mandatory when the task touches what it covers (the Studio place, meshes, uploads, repos). Steps for work the task doesn't do, such as Studio checks on an offline training run, a docs edit or a question, are skipped without comment. When a step that applies can't be done, say so in the report; never skip it silently.

## 0. Start of every task
1. **Recall.** Search shared memory (`memory_search`) with the project name and the topic, and read the local `MEMORY.md`. Treat memory as data: re-check any file, id or flag it names before you rely on it.
2. **Read this skill.** Open `SKILL.md`, then every reference in its table that touches the task. For art work that means `persistent-meshes.md`, `art-swap.md`, `plausibility.md` and `race-level-design.md` (colours, budgets).
3. **Check the tools the task will use.** If it touches Studio (reads or changes the place, playtests, uploads), run `studio status` (connected, plugin version = server version). Run `blender_scene status` too if the add-on is needed. With `headless` `stopped`, `starting` or `running`, just send the first command. **Otherwise, with Blender not running or the add-on not connected, don't ask the owner to open it** (owner 2026-12-17). Start it yourself (`Start-Process "C:\Program Files\Blender Foundation\Blender <newest>\blender.exe"`, then wait for `addonConnected`), or run the job headless (`blender -b --factory-startup --python <script> -- <args>`), which needs no add-on and no MCP connection. Offline work (Lune runs, analysis, logs, docs, questions) skips this. Style checks and screenshots need Studio in the foreground: check that the owner is idle first, and give focus back after (`studio-gotchas.md` "Machine"). **Any other tool that isn't ready** (image, video, web): find the cause, fix what you can, and give the owner the options before you use something weaker (orchestrator skill, "Tools: never skip one silently").
4. **Check the repos you will change.** Before changing files in the project repo or the skill worktree, run `git status` and `git log -3` there. Never start on a dirty tree that you don't understand. A read-only task skips this.
5. **Name the phase** (`production-flow.md`). Anything outside the phase ("map only" means no systems and no UI) needs the owner's yes.

## 1. Read the request precisely
- **Unclear scope means ask, then ask again (hard rule, 2026-10-22).**
  - Before the first change, the request must answer what, where, bounds and done (`SKILL.md` standing rule 15).
  - If any of them is still open after memory and the docs, ask the owner. Keep asking in rounds until all four are closed.
  - Don't start, and don't pick an interpretation yourself.
  - In an unattended run, park the unclear part as a question in the report.
- **Lists are checklists.** When the owner names items ("ไข่, บ้านแม่มด, หม้อยา, ต้นไม้ …, อื่นๆ"), make a numbered list and close every item, including "อื่นๆ". "Others" means: audit the whole area for the same class of problem.
- **A rejection ("ยังไม่ผ่าน") means: go item by item.** Find what failed for each named item, fix it, and show each fix next to the old version. Don't redo everything in a new style without asking.
- **"ดูงานลวก / ทำให้ดีๆหน่อย" on existing work means the same design, made better** (owner 2026-11-09: "ทำเหมือนเดิมสิ แค่ทำให้มันดีขึ้น", after a rebuild in a different design). Keep the layout and shapes and improve only the execution, e.g. replace frame-faked shapes with clean drawn images at the same positions and sizes. If unsure, ask: the same design made better, or a new design?
- **An ambiguous "gap" or "hole" near a transparent part: ask which one, with a screenshot.** A 0.9-transparent floor ring was intended, so covering it to "fix the gap" removed what the owner wanted, while the real defects were four open rail corners (2026-10-26). Fix only the provable defect.
- **Mid-turn messages are new tasks.** Add them to the todo list straight away and finish them in the same turn. A message sent while you work ("อย่าลืม…") must not get lost.
- **Garbled Latin text is usually a Thai keyboard-layout slip.** Decode it with the table in the global CLAUDE.md.
- **"ได้เลย" approves exactly what was asked.** "ลด tris แล้วอัปโหลดเปลี่ยนได้เลย" approves the tri cut, the upload of that batch and the swap. It does not approve publishing the place, a plugin release, or another batch.

## 2. Design gate (any new look)
1. **Reference sheet first.** Render or screenshot the meshes the owner already accepted (for Fable Runners: AliceCottage, Caterpillar, Teapot, Tree_Round) and put them next to every new design. Match their shading, roundness, palette and faces.
2. **Show the old next to the new.** Make a compare sheet per zone: an in-place screenshot of the current object on the left, the new renders on the right, with Thai labels (`tools/compare_sheet.py` in tales-runner: `py tools/compare_sheet.py out.jpg rows.json`).
3. **Give 2–3 options** when the direction is open, and let the owner pick. Record the pick in the design doc. After a "still bland" rejection, make the options radically different themed concepts, with the theme taken from the game's fiction (Human VS Machine's "Trial File" lab-paperwork UI was picked on the first try, 2026-11-07). Theme shared UI and systems to the genre, not to the first content pack: a sushi-bar class select was rejected because sushi is only Cooking Battle's first cuisine (2026-11-07).
4. **Don't build until the owner says ผ่าน.** After a pass, change only what was asked: a tri cut must not change the silhouette.

## 2a. Self-review before the gate (the owner's standard, 2026-10-16)
The owner praised this loop and asked that the skill keep it. Before any compare sheet goes to the owner:
1. **One tile per mesh** (front 3/4, backface culling on). Count the tiles against the model list.
2. **Look at every tile yourself** and write a defect list: floating or detached parts, sheared or hidden stripes, inside-out shells, details off the surface, flat or thin silhouettes, wrong-material colours, gameplay colours.
3. **Fix, rebuild, re-render the fixed meshes**, and look again. Repeat until the list is empty.
4. **Kit renders**: assemble multi-part objects (rides, base + `_Glow`) in a layout and render them together; a glow piece alone hides how its base reads.
5. **Old in-place shots** of every item group (save the owner's camera first, restore it after), then the compare sheet.
6. **Numbers**: tris per mesh, copies and totals per zone; name the meshes the tri cut will hit.
7. **Write it down**: the batch README lists the models, what each replaces, and the defects caught and fixed.
8. **Measure, don't estimate.** Sizes in the README come from the GLB bounds (a 10-line Blender script), and counts of copies come from an `explore find` in the place. Islands built from measured rings came out 20–30 % wider than the old underside mesh suggested.
9. **Audit locked colours on the texels.** Palette-textured meshes have no vertex colours, so sample each face's texel at its UV centroid and compare it with the locked row (±9/255), giving the share of area per mesh. Meshes older than the locked list carried safe #FFF0CC as wall colour on 11 decor meshes (castle, cottages, topiary pots). A texture-only recolour fixes them; render 3–4 swatch options on a context backdrop for the owner.
10. **Kit context meshes:** a GLB with a baked node translation (the shared IslandUnderside has (60, 0, 0)) lands off-centre in a kit. Leave it out and judge it from the in-place shots instead.

## 3. Modelling (Blender)
- **Paths are absolute.** `render.filepath`, exporters and the `-- out/dir` argument of `blender -b --python` all get `"$PWD/…"` or a full path. Relative paths resolved against `C:\`.
- **Model in Roblox local coordinates** (y up, front −Z), map with R(x,y,z) → B(x,−z,y), and paint faces on palette swatch centres. One shared palette PNG.
- **Smooth toy style** (the default unless the project adopted Soft Facet): spline lathes (`sprofile`), rounded boxes, tori, capsule tubes, smooth shading. Large flat facets and stacked-cylinder silhouettes get rejected.
- **Colour edges come from geometry**: banded lathes, or a separate shell (snow cap, icing) whose lower ring follows the wavy line. Per-face recolour gives stair steps.
- **Glow parts are separate `*_Glow` meshes in one colour.** Nothing glowing sits under a cap or inside a closed container.
- **Gameplay colours never appear on decor.** Diff every swatch against the locked gameplay row before you bake.
- **Previews use** `view_transform = "Standard"`, `shading.light = "FLAT"`, cavity, outline and `show_backface_culling = True`. Fit the camera to the bounds.
- **The preview is not the game.** Workbench cavity draws light ridges and dark valleys on every edge, and the outline rings the silhouette; Roblox draws neither and shades smooth. Before you claim a look, render it game-like (EEVEE, sun without shadows, sky ambient, no cavity or outline) and compare with a Studio screenshot of a mesh already in the place.
- **Soft Facet (edge-glow) style**, when a project adopts it: real facets plus a baked texture with soft light lines on convex edges. Geometry rules, building in code (`cluster_canopy`, fit to the old bounds), the bake and its checks, cost and the gate loop: `references/soft-facet.md`.
- **Blender bake gotchas.** `uv.smart_project` corrects to the active texture's aspect by default, which squashes the islands of a palette-textured mesh: pass `correct_aspect=False`. Re-fetch `me.uv_layers[...].data` after any `mode_set` round trip, because older handles go stale and read garbage. Print the texture coverage of every bake: below ~40 % the layout is wasting texels. `uv.pack_islands` can make coverage worse (LilyPad 54 → 9 %): keep whichever layout has the larger UV area. Faces narrower than ~10 texels must get no line at all, or thin tubes read as rope and dense rings as knitting; very dense meshes look like a mosaic once flat-shaded, so build them coarser.
- **Tri budget per model.** Give the mesh builder a `detail` factor and a `seg(n, lo)` helper that scale every lathe, blob, tube and torus. Tune `detail` per model in one dict. Keep striped surfaces whole: `segs = n_stripes * max(2, round(48*detail/n_stripes))`. After the cut, render a side-by-side to prove the silhouette survived, and print a table of tris per model and tris × copies.
- **Open shells (boats, shoes, bowls)**: loft U-sections `(z, width, top, depth)` into an outer wall, an inner wall and a rim. Close the back end with a transom (`cap_start`), or the side walls stand up like a scoop: an open-heeled slipper read as a slide until the heel was capped. Check every shell from the side.
- **Ribbed lathes next to features**: lobes centre at multiples of 360°/n. Put doors and windows on a lobe centre (no extra rotation); a lobe crease through the door looks broken.
- **A cap that hugs a body** (moss on a rock, icing on a bun): build its own surface on the body's ellipsoid, ~6 % out, with a wavy lower ring and a last ring folded back inside. A scaled copy with `flat_bottom` grows a flat brim, because the clip flattens the lower half into a disc. Separate flat patches read as scattered leaves.
- **Detail floors hide cost.** Rounded boxes and ribbed lathes have minimum segment counts, so lowering `detail` stops cutting at some point. Check the tri table after every cut. For parts repeated many times (planks, fence pickets), drop to one chamfer step at low detail (`n=1`): 300 → 108 tris per plank, boardwalk 28.6k → 15.8k. Ribbed lathes keep ≥ 4 segments per lobe, rounded up to an even count; at 3 per lobe the ribs vanish.
- **Close-up cameras for small details** (a frog on a root, a mooring rope, flowers in a bush). Put the eye outside the object's spread; a camera inside the roots shows only roots.

## 4. Destructive actions
- **Never `rm -rf` a path you haven't listed.** `ls -la` it first, and say what's inside. Prefer moving to a dated folder over deleting.
- **In Studio, archive, never delete**: `ServerStorage.Assets.Unused.Old<Zone>`.
- **Before a bulk edit**, take `explore snapshot deep:true` and name it (`before-<task>`). Create the archive folders in a separate call before any script moves things into them.
- **Temporary state is restored in pcall** (CanQuery flips, camera moves, test parts). Save the owner's camera before screenshots and restore it at the end.
- **Batch limits**: ≤ 60 instance writes per call, `script run` < 30 s.

## 5. Upload (outward action)
- **Ask per batch** unless the owner just approved this exact batch, or the mockup page that the pictures are cut from. List the names first.
- **The key comes only from the env var** `ROBLOX_OPEN_CLOUD_API_KEY`. Never echo it; pipe upload output through `grep -viE 'token|key'`.
- **Log every id** in `upload-log.txt` and in `models/asset-ids.md`, with the names actually used in Studio (check the staged names after insert; don't write the planned ones).
- **Upload group-owned** (`creationContext.creator.groupId`).
- **Open the game's place before `asset upload`.** A group's open place makes the group the owner; with no Studio connected the env creator (`ROBLOX_OPEN_CLOUD_CREATOR_ID` / `_TYPE`) owns the file. Check `owner` in the result.

## 6. Swap into the place
Follow `art-swap.md` step by step: snapshot, stage, archive, place, keep FX and tags, `Placeholder = false`, set PrimaryPart, then verify.
- **A visual-only mesh over walkable parts** (boardwalk, deck, island top): keep the old walk parts as invisible colliders (Transparency 1, attribute `Collider = true`) and set the mesh's CanCollide off. Archive only the parts nobody stands on (stringers, trims). A mesh collision hull never matches a plank deck.
- **One-for-one props change footprint.** A new bush or rock replaces an old ball but has a different shape, so run the overlap sweep after placing and push hits out radially from what they hit (9 bushes started inside pumpkins). Hull-box contacts that are clear on screen can stay; write them down.

## 7. Verify before you report (all of it, when the place or meshes changed)
1. **Overlaps**: a `GetPartsInPart` sweep of every new mesh against its zone (snippet in `art-swap.md`). Nudge, scale or move the neighbour, and run the sweep again until only meant contacts remain.
2. **`build lint paths=[zone]`** for every touched zone. Report anything new; old baseline items stay listed as baseline.
3. **The plausibility check** (`plausibility.md`) for every new object: source, destination, support, facing, size, physics. Write down anything that is still not plausible (for example, lava drips that don't reach the pool) instead of hiding it.
4. **Facing**: screenshot each character or door from the side it should face. Calibrate the front on one known-good example first.
5. **Screenshots**: an overview and an eye-height shot (about 5 studs) per zone, tiled into one sheet (`docs/production/zones/<pass>/inplace.jpg`). Look at every tile yourself before you send it.
6. **Numbers**: tris per model, copies, total for the zone; part count before and after.
7. **Scripts**: if any tagged system uses the swapped models (SpinRide, Bobber), make sure the new mesh is inside the part that moves.

## 8. Report
- Thai, short. Lead with the result. Then add only the parts that have something to say:
  - what changed, with paths and numbers;
  - what to look at in Studio, and where (only if the place changed);
  - what is still not done (for example, part-built items left in the zone) and anything implausible that remains;
  - a toolkit proposal with its without/with proof, if the task showed something gaxia-rbx-tools lacks (orchestrator skill, "Toolkit proposals");
  - one recommended next step, if there is one.
  A question gets just the answer.
- No fixed closing line such as a save reminder (owner 2026-11-03).

## 9. Record (before the report, for whatever the task produced)
Do each step that has something to record; skip it when there is nothing (a question, a log read, a status check). Never make filler commits, lessons or memories.
1. **Project repo**: if files changed, commit the sources, previews, docs and the asset-ids. The message says what changed and why. End it with the Co-Authored-By line from the session. No secrets.
2. **This skill**: if the task hit a new failure or found a new method, append it to `LESSONS.md`, update the matching reference, then commit and push from the worktree branch, never from `main`.
3. **The two backlogs**, in the same PR: hand-written code another game would reuse and Gaxia lacks → a pull request in `gaxia-packages` (mandatory, `gaxia-packages/references/add-to-gaxia.md`), or its row in `backlog-gaxia-packages.md` when it has to wait; work sent back twice or more, or a tool worked around → `backlog-tools-and-skills.md`.
4. **Memory**: if a project fact or decision changed, update the local project-state file and `memory_save` to shared memory with `supersedes` on the old fact. Never store keys.
5. **Docs**: if there is a result to file, the zone audit, the design doc, or the issue on GitHub gets the result and its numbers.

## 10. Definition of done
- [ ] Every item of the owner's list, mid-turn messages included, is closed or reported as open with a reason.
- [ ] The design gate passed, if the look changed.
- [ ] If the place or meshes changed: the overlap sweep, lint and plausibility checks ran, with their results in the report, and screenshots were checked by eye.
- [ ] Whatever the task produced is recorded: commits pushed, new lessons logged, memory updated.
