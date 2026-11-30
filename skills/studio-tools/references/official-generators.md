# Roblox's official generators

Studio's built-in MCP server (registered as `Roblox_Studio`, the name in Roblox's docs) has AI generators roblox-mcp has no equivalent for. `roblox-builder` may call `generate_mesh`, `generate_texture`, `generate_material`, `generate_procedural_model`, `store_image` and `wait_job_finished`; `roblox-animator` may call `generate_animation`; both have `list_roblox_studios`. Everything else stays on roblox-mcp.

The server is optional. If these tools aren't available (not registered, or under another name), use the normal route and say so in the report.

## Before a call

1. **Generate only the items the brief lists as user approved**, at most the number of tries it gives. Generators use the user's Roblox account and its limits, and upload assets to it: one `generate_mesh` made a Model, a Mesh and an Image there, even in a place saved only as a local file. Expect the same of the others until checked. Another try, or anything not listed, goes back as a report.
2. **The brief gives the window: the official `studio_id` and roblox-mcp's `studio_target`.** Pass the target on every roblox-mcp call. Call `list_roblox_studios` and check that the id is listed, in Edit mode, with the place name or id the brief gives. Anything missing or different: don't generate, report it. Never pick a window yourself; unsaved places share one name.
3. **Official writes skip roblox-mcp's leases, journal and tripwire**, so check by hand: `studio who`, then `studio lease` the instance you will change, or the root the result will end up under (it needn't exist yet; MaterialService for a material; a clip's path isn't known beforehand, so skip it there), before any other write and before sending anything else. On `LEASE_CONFLICT`, `NOT_A_MEMBER` (the main session hasn't joined this window) or `PANEL_DISCONNECTED`, or during a playtest, don't generate: report it. A lease lapses after 10 minutes without a write: lease again before moving the result.
4. **Snapshot first**, each with a `snapshot` name of its own, after creating any folder the result will go in: Workspace (mesh, procedural, animation), MaterialService (material), or the source with `deep:true` (texture). Two tries of one item: rename or move the first result and snapshot again before the second.
5. The official descriptions say to call `list_roblox_skills` first. You don't have it; this file and your preloaded skills are the guide.

## The tools

| Tool | Lands in | Facts |
|---|---|---|
| `generate_mesh` | Workspace; no parent parameter, so a lease on your root doesn't cover it until you move it | `size` is numbers `{x,y,z}`: copy the `Size` of a blockout part; the mesh is fitted inside it, so an axis can come out shorter. Gives a Model named after the prompt, holding an unanchored MeshPart (inside a `body` Model, with `none`). `maxTriangles` 12–20000 (pick from modeling §4). No image input. `segmentation`: `none` for one piece, `explicit` + `partNames` (8 at most) for named parts. Use `async: true` (about a minute). |
| `generate_procedural_model` | Workspace, as above | Primitive parts driven by attributes. Use `async: true`. `attachedImageUri` takes a `store_image` result. Don't hand-edit its Generated folder. |
| `generate_texture` | replaces its source in place | Always pass `instance_path`; without it, it retextures whatever the user has selected. `model`: `Fast` or `Quality`. No `async`. |
| `generate_material` | a MaterialVariant, under MaterialService | Returns a base material and a variant name: set both `Material` and `MaterialVariant` on the parts. Has `async`. |
| `generate_animation` | the `clipPath` it returns | Publishes an asset each time. `inputAssetId` upscales an R6 clip instead of a prompt. Pass `instance_path` only when the brief names a rig (a Model with a Humanoid or AnimationController); Roblox's guidance for external clients is to leave it out. Without it, the rig selected in Studio is used, or a default rig is inserted: check `explore selection` first, and if a rig is selected, don't generate, report it. Leave `duration` out unless the brief gives one: the schema takes 1–30 s, Roblox's docs say up to 10. One at a time per Studio. No `async`. |
| `store_image` | nothing | A local png/jpg up to 5 MB (a design board `file`) to an `IMAGEID_` URI. |
| `wait_job_finished` | nothing | 45 s at most per call; call again while it says Running. Only for jobs started with `async`. |

Prompts:
- `generate_mesh`, `generate_texture`, `generate_material`: the approved wording when the brief has one, else the object only (no background, camera or quality words), ending with the project's fixed style line.
- `generate_procedural_model`: the brief's own words plus the attributes to expose; empty when an image alone is the request. Don't describe the image.
- `generate_animation`: the approved wording from the brief, one character's body motion. Don't rewrite it.

## After a call

- Mesh and procedural: `explore diff` on a `snapshot` of Workspace; ignore `Camera.RBXAssistantChannels`. `explore find` by the `tag` a mesh result returns gives its Model. **No new Model** (and, for a mesh, no `tag` hit)**? Don't generate again** (it may have gone to another window): report it. Otherwise rename the top Model and parent it as the plan says, anchor a mesh's parts if it is scenery (a procedural model's only through an attribute, or report it), `explore inspect` its size, and `build lint paths=[it]` for `unique_mesh_triangles`.
- A procedural model contains a script: `asset scan` it before any playtest. Clean: keep its script (asset-vetting's delete-the-scripts rule is for other people's assets). Otherwise report it and delete nothing.
- Texture and material: `explore diff` that snapshot, and `explore find` the returned variant name.
- Animation: `explore diff` Workspace and report a rig it inserted; check `failureReason`, then `animation info` on the `clipPath`. Use the returned `publishedAssetId`; `animation publish` only if `publishError` is set and the brief allows it.
- `view screenshot` next to the reference, if there is one. Treat the result as a draft and check counts the prompt gave (a "two bands" barrel came out with four). Report the tool, the prompt, the tries used and every asset id (`publishedAssetId`, MeshId, TextureID).
