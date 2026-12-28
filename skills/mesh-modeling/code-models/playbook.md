# Models sculpted in code: playbook

A model written as Luau (points, faces, colours), with soft shadows baked into its colours. **Sculpt it once in Edit mode, bake it, upload it as meshes, and ship only those.** The game then carries no modelling code and builds nothing when a player joins. What goes wrong is in [dos-and-donts.md](dos-and-donts.md), how each step works in [guide.md](guide.md).

| Part | Where |
|---|---|
| Ready code | the kit `code-models` (`../kit/CodeModels`): `Sculpt` (modelling helpers), `CodeMesh` (shape → mesh), `Workshop` (preview, upload, assemble) |
| Template to copy | `CodeModels/Cactus`: 137 lines, one helper of each kind, two colour versions |
| Worked examples | `CodeModels/FatCat` (soft body, face, two coats), `CodeModels/TukTuk` (bodywork, glass, chrome, wheels) |
| The bake | `bake.py` in this folder: one command for shapes, shadows and a preview picture |
| The look to reach | `review/studio.jpg`; the same toaster with and without this playbook: `review/without-with.jpg` |

There are no texture or svg files: colours and shadows are in the points.

## When to use it

| You need | Use |
|---|---|
| A soft body (a sitting animal, a cushion, a fruit), a curvy vehicle, colour versions of one model, a hero prop with a painted shadow on the floor | this playbook |
| A rock, tree, crate, hut, appliance or other prop of simple shapes | the `mesh` tool ([SKILL.md](../SKILL.md)): no installs, and as good for hard shapes (see the toaster in `review/without-with.jpg`) |
| A creature that walks or bends | [creatures.md](../creatures.md), or [roblox-creatures](../../roblox-creatures/SKILL.md) for a skinned one |
| UV textures, hand-made topology, a `.blend` to keep | [blender-modeling](../../blender-modeling/SKILL.md) |
| A finished Blender model with its light painted in | [model-baking](../../model-baking/SKILL.md) |
| Shapes that change while the game runs | this playbook, [part C](#c-shapes-that-change-during-play) |

The toaster took 11 minutes with this playbook and 9 with the `mesh` tool, one run each; the cat and the tuk-tuk took several rounds of looking and fixing. A sharp pattern on a soft body and thin parts that grow out of one are its weak spots.

**Ask the user before you install anything.** The bake needs [Lune](https://github.com/lune-org/lune) and the Python packages `bpy` (Blender, about 900 MB on disk) and `pillow`. Without them the model still builds, but with flat colours: say so before you go on that way.

## A. Make one (nothing uploaded)

1. **Reference.** Find pictures on the web, show the user the one you'll follow, and get the design agreed ([modeling](../../modeling/SKILL.md) §1). Use pictures for proportions and character; model everything from scratch.
2. **Your own copy.** Never build inside the skill. `SKILL` is the folder `mesh-modeling`:
   ```sh
   mkdir work
   cd work
   cp -r SKILL/kit/CodeModels CodeModels
   cp -r CodeModels/Cactus CodeModels/Toaster
   rm CodeModels/Toaster/Shade.luau
   ```
3. **Plan the parts.** One part per thing that moves, needs its own material or goes over 20,000 triangles. Everything else goes into one shape: every part is one upload later. If the brief doesn't say what moves, ask, or choose (a lever, a lid, wheels) and say so. Add `Ground`, the soft shadow on the floor.
4. **Model** in `Toaster/init.luau`, big masses first. Studs, z up, **+Y is the front**, the floor at z = 0. **+X is the model's own right**, so it is on your left when you look at its front. The [helper table](guide.md#which-helper-for-what) says which helper makes what. Keep the module's last table as in the template: `shapes`, `looks`, `places`, `dress`, `bake`.
5. **Bake and look:**
   ```sh
   python SKILL/code-models/bake.py CodeModels Toaster
   ```
   It writes `Toaster/Shade.luau` and a picture with four views (`code-models-out/Toaster/Toaster.png`, beside `CodeModels`), and prints the points, triangles and build time of each part and a checksum of both files. **Open the picture beside the reference**, fix the biggest difference, run it again. `--look <name>` draws without baking: another colour version, or the first look again with `--views "25,12" --zoom 2` to see a detail.
6. **Into Studio**, Edit mode. Install the kit: `script install kit="code-models"` (it goes to `ServerStorage.CodeModels`); in a cloud session, where `install` is missing, `script write` its files there. Then `script write` your two files: `ServerStorage.CodeModels.Toaster` and `ServerStorage.CodeModels.Toaster.Shade` (type ModuleScript). One wrong letter spoils a shadow or a number, so compare both with the checksums `bake.py` printed:
   ```luau
   const toaster, out = game.ServerStorage.CodeModels.Toaster, {}
   for _, module in { toaster, toaster.Shade } do
   	local h = 7
   	for i = 1, #module.Source do
   		h = (h * 31 + string.byte(module.Source, i)) % 2147483647
   	end
   	table.insert(out, `{module.Name}: {#module.Source} bytes, checksum {h}`)
   end
   return out
   ```
   After a change of colours only the model changes: a `script edit` is enough.
7. **Preview** with `script run`:
   ```luau
   return require(game.ServerStorage.CodeModels.Workshop).preview("Toaster", Vector3.new(0, 0, 0))
   ```
   It stands in `Workspace.CodeModelsPreview`, facing −Z, and replaces its last version. Take pictures with `view camera` and `view screenshot`: put the camera at a lower Z than the model, about one and a half times its size away. Metal comes out paler in Studio than in the bake's picture, and warm browns darker: judge colours here. Tell the user: this preview lives in this Studio session only. After a restart, and for players, its parts have no mesh.
8. **An independent look:** `roblox-visual-reviewer` with the reference and the Studio pictures, at most three rounds, then the user.

## B. Put it in a game

1. **Ask the user first**, as one list: how many meshes (one per part, `Ground` too, and again for each colour version), their names, and which account or group will own them. A group's game needs meshes the group owns. Say this too: an upload can't be taken back, and unless **Asset Privacy** is on for that owner (Creator Dashboard > Settings > Advanced), a new mesh is Open Use, which means that anyone with its id can use it and it can't be made private later.
2. **The user switches on** *File > Studio Settings > Advanced > Allow Local Plugins To Create Assets*. It is off by default and covers every local plugin, so it is theirs to decide; they can switch it off again afterwards. Don't switch it on for them.
3. **Upload** with `script run`. About 2 seconds a part; call it again while `left` is above 0. It skips what that owner already has, sends changed parts again, and stops at the first refusal.
   ```luau
   return require(game.ServerStorage.CodeModels.Workshop).upload("Toaster", { type = "User", id = 123456 })
   ```
   The ids stay as attributes on the module `Toaster` (`Mesh_Body`, …). Record them in `models/asset-ids.md` as well.
4. **Assemble the finished model:**
   ```luau
   return require(game.ServerStorage.CodeModels.Workshop).finished("Toaster")
   ```
   It refuses while a part is missing or was changed after its upload. Compare it with the preview, then move it where the game keeps its models.
5. **Collision:** the parts have none. Put one invisible, anchored box (or a few) in the model where players must stop.
6. **Check in Play** that every part shows: uploaded meshes do, previews don't.
7. **Clean up:** delete `Workspace.CodeModelsPreview`. `ServerStorage.CodeModels` never reaches players; keep it if the model will change, else delete it (the ids go with it, so record them first).

`mesh publish` can't take these parts (they aren't the mesh tool's). `mesh create from=…` turns one into a mesh-tool part and keeps the colours, but makes its own normals, which looks ragged on soft bodies. More about meshes that last: [persistent-meshes.md](../../roblox-dev/references/persistent-meshes.md).

## C. Shapes that change during play

Only for shapes that really change (a size the player sets, damage, a random plant) and for prototypes. Everything else is lighter as an upload: the client doesn't build it, and it needs no permission.

- Put `Sculpt`, `CodeMesh` and the model in `ReplicatedStorage.CodeModels` and build on the **client**, once, then clone:
  ```luau
  const kit = game:GetService("ReplicatedStorage"):WaitForChild("CodeModels")
  const CodeMesh = require(kit.CodeMesh)
  const cactus = CodeMesh.model(require(kit.Cactus), require(kit.Cactus.Shade), "Cactus")
  cactus:PivotTo(CFrame.new(0, 0, 0))
  cactus.Parent = workspace
  ```
- A published game needs *Allow Mesh / Image APIs* (Game Settings > Security): the owner's step. Without it nothing builds. Whether the account must be verified first was not checked.
- 20,000 triangles and 60,000 vertices per mesh, and the client's memory for editable meshes is limited.
- A changed **colour** keeps the baked shadows. A changed **shape** doesn't fit them any more: build it without (`shade` = nil) or bake each version.

## Numbers

| | Cactus | FatCat | TukTuk |
|---|---|---|---|
| Parts | 5 | 8 | 13 (11 shapes, the wheel three times) |
| Triangles drawn | 8,616 | 17,846 | 39,324 |
| Code / shadow text | 6 KB / 4 KB | 19 KB / 10 KB | 25 KB / 16 KB |
| Built in Studio on the owner's PC | 0.3 to 0.4 s | 0.4 to 0.6 s | 0.4 to 0.7 s |

`bake.py` takes under a minute for each on 4 cores. **Aim** for under 10,000 for one hero prop and 500 to 6,000 for something placed many times ([budgets](../../modeling/SKILL.md#4-budgets)). A turned or swept piece costs 2 × its sides × its bands, a `blob` four times as much for half the `cell`. Cut there first: nobody counts the sides of a rivet.

**Tested** (2026-12-27): all three models in Studio's Edit mode. An agent that had never seen this playbook made the toaster from it; the 18 gaps it reported are closed. The cat's 8 parts were uploaded to a user's account: colours, baked shadow, smooth light and the see-through floor shadow came back the same (mean difference 1.2 of 255 from the same camera), they load in Play, and `finished` puts them together.

**Not proven yet.** Tell the user, and check it the first time:
- Not on a phone, and not in a published game.
- `bake.py` ran on Linux only, not on Windows.
- The toaster is the only comparison with the `mesh` tool. A soft body, where this should do better, was not compared.
- Upload into a group: not tried with this kit (`CreateAssetAsync` did it for the `mesh` tool's parts, see persistent-meshes.md).
- `Workshop.upload` itself has run only against a stand-in for Roblox's service; the cat went up with the same call from a script.
- Whether the cat's meshes are Open Use could not be read back.

## Done when
- The picture from `bake.py` and the Studio picture both hold up beside the reference, from the front, the side and the back.
- No part passes 20,000 triangles, and the total fits the number of copies.
- `finished` built the model, every part shows in Play, and the ids are recorded.
- The user saw it. Report the triangles, what was uploaded and to whom, and what was not checked.
