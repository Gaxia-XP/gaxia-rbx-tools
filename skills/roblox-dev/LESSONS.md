# Lessons log (newest at the bottom)

Format: `YYYY-MM-DD [project] rule → why → how`. Fold stable techniques into `references/`.

## Fable Runners (tales-runner), 2026-10-12 → 10-15

- 2026-10-12 [tales-runner] **Check the name before locking it** → "Tales Runner", "Star Runner" and "Fable" each had a trademark or existing-title conflict → search Roblox titles and trademarks first.
- 2026-10-12 [tales-runner] **Design gate first** → the owner picked style B with accent colours from A from three options → never build a new area before a style is chosen, then follow it.
- 2026-10-13 [tales-runner] **Prototype = go/no-go only** → the owner: the prototype is test-and-throw-away → put effort into the fun-gate checklist, not polish.
- 2026-10-13 [tales-runner] **Courses must be hard** → the first course was rejected as "for babies" → give every segment a real skill test.
- 2026-10-13 [tales-runner] **No roblox-tester** → the owner plays it personally → smoke-test only.
- 2026-10-13 [tales-runner] **Wave/blink phase follows the runner** → CP5→CP6 was impossible because platforms vanished on the wrong side → phase_i = −(i−1)·0.4.
- 2026-10-13 [tales-runner] **No Touched for CFrame movers** → Pusher hits were missed → query a box every frame.
- 2026-10-13 [tales-runner] **Pad zones from the world AABB** → a rotated cylinder's zone was 0.4 studs tall → use world bounds with a generous height.
- 2026-10-13 [tales-runner] **Force default animations** → a custom swim pack broke the underwater section → zero the HumanoidDescription animation ids on CharacterAppearanceLoaded.
- 2026-10-13 [tales-runner] **McpMesh is session-only** → after a restart, 558 parts were boxes and `mesh publish` is blocked by the platform → ship only real uploaded mesh assets (see persistent-meshes).
- 2026-10-14 [tales-runner] **Race ≠ obby** → the real course was rejected as an obby → wide tracks, pads, forks, shortcuts, knockback instead of death.
- 2026-10-14 [tales-runner] **Map first, no systems or UI** → the owner's phase rule → anchored movers plus the tag contract only.
- 2026-10-14 [tales-runner] **No Terrain decor, and don't fake terrain with Models** → the owner's rule → bold low-poly shapes following the ref; Terrain only for swim water.
- 2026-10-14 [tales-runner] **Open Cloud: group owner + scoped key + app restart** → user-owned assets got "not authorized", the first key had empty scopes, and the env was invisible until a restart → upload with a groupId, give the key Assets R/W, restart Claude.
- 2026-10-14 [tales-runner] **Blender export is turned 180°** → chairs and the teapot faced backwards → model fronts at Blender −Y.
- 2026-10-14 [tales-runner] **Smooth, not faceted** → clouds, caterpillar and mushrooms looked jagged → 24–48 segments, smooth shading, EDGE_SPLIT 50–60°, metaballs plus decimate.
- 2026-10-14 [tales-runner] **MeshPart.Color must be white, and it can't tint a texture** → grey darkened everything and chairs couldn't be recoloured → white for textured parts; clear TextureID to tint.
- 2026-10-14 [tales-runner] **ApplyMesh/clone resets CollisionFidelity** → track parts lost Box collision → `CreateMeshPartAsync(meshId, {CollisionFidelity = old})`.
- 2026-10-14 [tales-runner] **Stuck black or grey texture** → CastleGate, LilyPad and GiantStump → nudge palette blue +2/255, re-upload, set the new TextureID.
- 2026-10-14 [tales-runner] **Write batches ≤ 60, `script run` < 30 s** → a big batch disconnected the plugin for 13 min, and `task.wait(30)` timed out → chunk the work.
- 2026-10-15 [tales-runner] **TearStream texture failed on first upload too** → it rendered grey → same nudge fix; expect it for about 1 in 10 uploads.
- 2026-10-15 [tales-runner] **A flat water sheet doesn't need a mesh** → PoolSurface was 38×0.2×88 → use a plain Part. One white mesh tinted per instance (SplashPool) covers several basins.
- 2026-10-15 [tales-runner] **Water must show above the ground** → TearStream was buried in grass → measure ground vs mesh first; flatten the slope (rotate) rather than just lifting it, so the stream head stays in its pool.
- 2026-10-15 [tales-runner] **Water never flows uphill** → lifting only the end over a wall would reverse the flow → keep a small downhill slope; raise the connected pool (grow Size.Y, bottom fixed) and tell the owner.
- 2026-10-15 [tales-runner] **Berms make raised channels look embedded** → the owner asked for grass under the trough → core Part plus two WedgeParts (identity wedge is high at +Z), copying the grass colour and flags.
- 2026-10-15 [tales-runner] **Flowing water = flat scrolling Beams** → the owner wanted the stream to flow "like the waterfall" → clone the waterfall beams, attachments with Axis up, CurveSize 0, TextureLength scaled by width/16; add a scaled waterfall as a spout at the end.
- 2026-10-15 [tales-runner] **Move linked effects with their surface** → raising a pool left the waterfall mist underwater → re-seat the Plunge part at the new water height.
- 2026-10-15 [tales-runner] **Every lesson goes into this skill** → the owner's instruction → follow the "Keep this skill growing" section in SKILL.md.
- 2026-10-15 [roblox-mcp] **Quote skill frontmatter descriptions** → a colon in an unquoted `description:` broke YAML parsing → wrap it in double quotes and run `claude plugin validate`.
- 2026-10-15 [roblox-mcp] **Skill code fences are `lua`, not `luau`** → CI compiles every code fence tagged luau under skills/ → tag snippets as lua when they aren't standalone code.
- 2026-10-15 [roblox-mcp] **A release bumps 14 version spots** → v7.14.0 had to touch marketplace.json (×2), plugin.json, README badge and line, SETUP.md, the blender add-on README, ADDON_VERSION and the `bl_info` tuple, blender package.json/server.mjs/test, plugin/RobloxMCP.lua, server package.json, lock (×2) and server.mjs → grep the old version (and the tuple form) before tagging; Thai notes go in README.th.md.
- 2026-10-15 [roblox-mcp] **No auto-merge in this repo** → `gh pr merge --auto` is refused → wait for green CI, then squash-merge by hand; tag the merge commit with an annotated tag.
- 2026-10-15 [roblox-mcp] **After a release, update this machine** → `claude plugin marketplace update roblox-mcp`, `claude plugin update roblox-mcp@roblox-mcp`, run sync-plugin.ps1 with an absolute path (a `.\` path silently did nothing), then restart Claude and Reload the Studio plugin.
- 2026-10-15 [tales-runner] **Flow beams must fill the channel wall to wall** → 4.6-stud beams in a ~5.5-stud trough read as "not full" → raycast across the channel for the bank toes and make the beam ~0.3 wider than the gap so its edges tuck under the banks (scale TextureLength and ZOffset with it).
- 2026-10-15 [tales-runner] **Join two beam effects with a crossfade, not a butt joint** → the stream ending where the spout began showed a flat cyan band at the lip → extend the stream ~0.2 past the lip and fade its opacity over the last ~7%, start the spout ~0.8 upstream and fade it in over the first ~18% (multiply the existing Transparency sequence, ≤ 20 keypoints).
- 2026-10-16 [tales-runner] **Everything needs a cause** → Waterfall1 poured off an empty mesa and looked "conjured" → added a source pond on the mesa (grass berms on three sides, open to the lip), tear crystals as the spring, flow beams across it, and moved the fall's Source to the pond surface; run the plausibility check (references/plausibility.md) on every visible change.
- 2026-10-16 [tales-runner] **Plausibility is a gate, not polish** → the owner: "if it doesn't make sense it looks weird and can't be used" (backwards chairs, sourceless waterfall) → SKILL.md rule 9.
- 2026-10-16 [tales-runner] **Calibrate facing checks on a known-good example** → the chair script flagged all 8 tea chairs, but a screenshot showed them correct (their mesh front is −LookVector) → set FRONT from one chair you've seen, and treat a uniform "all wrong" result as a calibration bug.
- 2026-10-16 [tales-runner] **Audit the whole map when the owner names a class of bug** → the "waterfall with no source" remark also applied to HeroWaterfall → fixed both with the same pond + berm + crystal pattern.
- 2026-10-16 [tales-runner] **Supports and anchors are part of plausibility** → the map audit found a zipline start pad with no pillar and a cable that ended in mid-air → added a pillar from the valley floor to the pad and a post on the basin wall for the cable end; check what holds up *every* end of a span.
- 2026-10-16 [tales-runner] **Check each end post of strung decor** → a bunting on the hat-house mesa was 45 studs long, but the mesa top is only ~41, so both posts hung in the air → raycast at each post; shorten the long axis to fit and sink the base ~0.2.
- 2026-10-16 [tales-runner] **Confirm mesh clipping with face raycasts, not AABBs** → a teacup stack's box overlapped the terrace box, and the screenshot showed the top cup buried in the grass → horizontal raycasts at 5 heights gave the real diagonal face; moved the stack along the face normal and scaled it 0.8 about its base to fit between the terrace and the cliff, keeping clear of the bunting.
- 2026-10-16 [tales-runner] **Ground-contact audits need an Include filter** → an Exclude filter hit nearby canopies and flagged grounded props as floating → include only the ground sets.
- 2026-10-16 [roblox-mcp] **Test the skill's own snippets** → the chair-facing snippet in plausibility.md declared FRONT but never used it → fixed it to `(LookVector * FRONT)`; run a snippet once in Studio before shipping it.
- 2026-10-16 [any] **On Windows, `python` can be the Store stub** → a heredoc edit via `python -` exited silently with no changes → use `py`, or the Edit tool, and check `git diff --stat` before committing.
- 2026-10-16 [tales-runner] **Measure triangles, not parts, for mobile** → 2,254 parts looked light, but the map carried ~2.3M triangles (40 rose bushes at 13k each = 532k) → see the "Mobile performance pass" section in race-level-design.md.
- 2026-10-16 [tales-runner] **Precise RenderFidelity kills LOD** → 321 Creator Store grass and rock MeshParts were Precise → set decor to Automatic, and heavy repeated decor to Performance.
- 2026-10-16 [roblox-mcp] **An un-reloaded Studio plugin can't stop a playtest** → with server 7.14 and plugin 7.13, `playtest run` timed out, and `playtest stop` returned ok but play kept running → reload the plugin before any playtest; if play is stuck, ask the owner to press Stop. Don't click it with `playtest input`: on a 125%-scaled screen the coordinates didn't land.
- 2026-10-16 [roblox-mcp] **Plugin edits during a stuck play session land in the Edit DataModel** → `script run` reported `IsRunning()` false and the changes survived Stop → still verify them after Stop.
