# Persistent custom meshes: Blender → Open Cloud → Studio

Use this whenever a map needs smooth/organic props that must survive a Studio restart and work in live servers.

## Why not the `mesh` tool / `asset import`
- `mesh`-tool parts and `asset import` without an Open Cloud key are **EditableMesh, session-only**. After a Studio restart they become grey boxes, and live servers show boxes too. `mesh restore` only rebakes them for the current session.
- `mesh publish` failed on 2026-10-14 with "CreateAssetAsync and CreateAssetVersionAsync are not available yet". By 2026-10-16 `AssetService:CreateAssetAsync` worked from `script run` for Mesh and Image assets, owned by a group (see "A mesh-tool part to a group asset" below). If it fails again, fall back to the Open Cloud pipeline.
- `CreateAssetAsync` from `script run` needs *Studio Settings > Advanced > Allow Local Plugins To Create Assets*: off by default, covers every local plugin, so the user switches it on, not you. A Studio window that was open for hours answered `HTTP 401 … User is not authenticated` although `GetUserId` still worked; a new window uploaded at once (2026-12-27).
- A new Mesh is Open Use (anyone with the id can use it, for good) unless **Asset Privacy** was on for the owner before the upload (Creator Dashboard > Settings > Advanced). Tell the user before you ask for their OK.
- Roblox drops points that no face uses, so the uploaded mesh's box can differ from the one you measured: measure only used points.
- The Open Cloud fallback uploads real Model assets through the Assets API. Make them **group-owned**: this Studio account gets "not authorized" on user-owned assets in a group place.

- You can't reuse another creator's private pack meshes by id. `CreateMeshPartAsync` fails with "Failed to load mesh asset", and `AssetImportService` isn't available to plugins. Build your own mesh, or insert the pack's Model as-is.

## One-time Open Cloud setup
- **The user sets the env vars** with `setx`; the agent never sees the values. Variables:
  - `ROBLOX_OPEN_CLOUD_API_KEY`
  - `ROBLOX_OPEN_CLOUD_CREATOR_ID`
  - `ROBLOX_OPEN_CLOUD_CREATOR_TYPE`: the literal `User` or `Group`
- **Restart the Claude app fully** afterwards: the MCP server reads the env only at startup. Then check that each var is present (length only).
- **A 403 "User not authenticated" usually means the key has empty scopes.** Add the Assets API (Read + Write) and an accepted IP to the key, then introspect it to confirm.
- **The asset owner must match the place owner.** For a group-owned place, upload with `creationContext.creator.groupId`.
- **Install Blender** with `winget install BlenderFoundation.Blender`, enable the Gaxia RBX Tools bridge add-on, then confirm `blender_scene status` reports `addonConnected`.

## Pipeline
1. **Build in Blender** (`blender_python`; if the Blender MCP is not connected, run one script headless: `blender -b --factory-startup --python gen.py -- args`).
   - Use smooth shading with 24–48 segments, plus `EDGE_SPLIT` at ~50–60° applied, so rims stay crisp.
   - Use metaballs plus decimate for clouds and blobs.
   - Keep each prop under ~6k tris (decimate if needed: FlowerBed went from 16.8k to 5.9k with ratio 0.35).
   - `__import__` is blocked. Import modules normally, e.g. `from mathutils import Matrix`.
   - Helpers must be redefined in every call. Useful ones: `revolve` (lathe with optional radius wobble), `sweep` (profile along a path), `tube`/`catmull`, `blob` (metaballs → mesh), `fit` (normalize to target dims), `join`, `crisp` (edge split).
   - The bridge sandbox also blocks `open_mainfile` and `driver_namespace`. Use `bpy.data.libraries.load` to link data.
   - **Metaball recipe**: threshold 0.6, stiffness 2–3.5, resolution ~0.07. The visible radius is about half the element radius, so oversize the elements.
     - Bake with `new_from_object`, flatten the underside, then DECIMATE 0.4–0.5.
   - **Before export**:
     - `fit()` the model to the target dimensions;
     - make sure small details aren't hidden inside the parent mesh (the teardrop shine was);
     - check `use_smooth` survived the palette bake;
     - run `blender_export check` (origin bottom-centre, one material);
     - render iso and front views.
2. **Save the .blend**. Use `bpy.ops.wm.save_as_mainfile(filepath=...)`: `save_mainfile` fails on a never-saved scene. in `models/<group>.blend`. It is the source of truth for later edits.
3. **Palette bake**: `blender_material {"action":"palette","name":X}`. This turns flat colours into a small palette texture.
4. **Export**: `blender_export {"action":"export","names":[X],"path":".../models/X.glb"}`.
5. **Upload**: `bash upload.sh X Y ...`, which prints `<Name> <assetId> Approved`.
   - The script POSTs to `https://apis.roblox.com/assets/v1/assets` with `assetType: Model` and `creationContext.creator.groupId`, then polls `operations/<id>` until `done`.
   - The key comes only from the env var `ROBLOX_OPEN_CLOUD_API_KEY`. Never print it or put it in files.
6. **Load in Studio**: `InsertService:LoadAsset(id)`. Take the MeshPart, name it `FR_<Name>`, set it Anchored with Color white, and stage it in `ServerStorage.Assets`.
7. **Swap** each old part (below). Back up the originals to `ServerStorage.Assets.Unused.Old<Group>`.
8. **Record** the id, the users, and any superseded ids in `models/asset-ids.md`.

## Orientation
- The Roblox import turns the model 180° about the vertical axis.
- So Blender **−Y = Roblox front (−Z)**, and Blender **+X = Roblox −X**. Build fronts and doors facing Blender −Y.
- The front is the MeshPart's **LookVector**, so place it with `CFrame.lookAt(pos, pos + front)`, not with `-front`. Prove it once on a probe clone in Workspace, raycasting from both sides (`Workspace:Raycast` doesn't see parts in ServerStorage). Assuming +Z turned 25 kitchen cabinets' doors away from the cooks (2026-10-19).

## Textures
- `ContentProvider:PreloadAsync` right after upload usually reports `Failure`. That's normal: the texture renders after ~20–30 s.
- If a part still renders **black or grey** after ~30 s, the texture asset is bad. This happened to LilyPad, GiantStump, CastleGate and TearStream. Fix:
  1. Nudge the palette pixels (blue channel +2/255), then `img.update(); img.pack()`.
  2. Save, re-export and re-upload.
  3. Set the new `TextureID` on the placed parts. The MeshId can stay.
- `MeshPart.Color` does NOT tint a textured mesh, and grey darkens it. Keep it white.
  - For per-instance tints (water, chairs), clear `TextureID` and set `Color`.

## Triangle budget per model
- Give the mesh builder a `detail` factor and a `seg(n, lo)` helper (`max(lo, round(n * detail))`) used by every lathe, blob, tube and torus, and keep the factors in one per-model dict. Fable Runners toy pass: witch hut 0.55 → 9.1k, ice palace 0.6 → 15.2k, spooky trees 0.5 → 2.0–2.4k (×34), pines 0.55 → 2.2–2.8k (×20). Segment scaling keeps the rings even and the palette UVs intact, which Decimate doesn't promise.
- Keep repeated stripes whole: `segs = n_stripes * max(2, round(48 * detail / n_stripes))`, or the last stripe comes out thin.
- Prove the silhouette survived with an old/new render pair, and print tris × copies per zone.

## Swap rules
For whole zones of decor, follow `art-swap.md`. The rules below cover single parts.
- Keep **world-bounds bottom, XZ centre and yaw**. Scale uniformly by height unless the old part was stretched (walls, pillars, islands), in which case use the exact old `Size`.
- Copy `CanCollide/CanTouch/CanQuery/CastShadow`, every tag except `McpMesh`, and every attribute not starting with `McpMesh`.
- **CollisionFidelity**: cloning the staged part or `ApplyMesh` resets fidelity. To keep `Box`/`Hull`/`Default`, create the part with `AssetService:CreateMeshPartAsync(meshId, {CollisionFidelity = old.CollisionFidelity})`, then set `TextureID`, `Size`, `CFrame` and `Material`.
- **Setting CollisionFidelity on a part that already exists**: a script's assignment is silently ignored (it reads back `Default`), but the gaxia-rbx-tools `instance set` tool sets it: `{"path": "...Station.Body", "properties": {"CollisionFidelity": "Box"}}`. The path must be unique, so give same-named siblings temporary names first (store the old name in an attribute) and restore them afterwards. Check with a read-back (2026-10-19, 25 kitchen stations).
- Gameplay hazards keep their function colours. Decor gets no function colours.
- After a group, scan Workspace for `CollectionService:HasTag(d,"McpMesh") or d:GetAttribute("McpMeshId")`. The goal is 0.

```lua
local new = AS:CreateMeshPartAsync(s.MeshId, {CollisionFidelity = old.CollisionFidelity})
new.TextureID = s.TextureID; new.Size = old.Size; new.CFrame = old.CFrame
new.Material = old.Material; new.Color = Color3.new(1,1,1); new.Anchored = true
new.CanCollide, new.CanTouch, new.CanQuery, new.CastShadow = old.CanCollide, old.CanTouch, old.CanQuery, old.CastShadow
for _, t in CS:GetTags(old) do if t ~= "McpMesh" then CS:AddTag(new, t) end end
for k, v in old:GetAttributes() do if k:sub(1,7) ~= "McpMesh" then new:SetAttribute(k, v) end end
new.Name = old.Name; new.Parent = old.Parent; old.Parent = backup
```

- Two ways to keep tags, attributes and welds:
  - **Same bounds**: swap in place with `part:ApplyMesh(src)`, where `src` was made by `CreateMeshPartAsync` with the wanted fidelity. Then set `TextureID`, `Size` and `CFrame`.
  - **Bounds change**: clone-swap as in the snippet above.
- McpMesh colour attributes are `Color3`, not hex strings. Check with `typeof(v) == "Color3"` and convert with `:ToHex()`.
- Move welded decor with `PivotTo` on the Model, never by setting `Position`.
- **Cut an uploaded mesh at its source, not with CSG.** `GeometryService:SubtractAsync` refuses Blender meshes that aren't closed ("CSG: Non-manifold mesh part (error -33)") and once returned a 0.08-stud scrap (2026-10-19, removing a pot's handles). Change the Blender source script, rebuild headless (`blender -b --factory-startup --python <script>`), upload, and swap in with the place's builder script, which archives the old models. Keep unused palette names in the palette so the texture cells don't shift.

## Shortcuts
- A flat sheet (water plane, slab) doesn't need a mesh: use a plain `Part`.
- One white mesh can serve many tinted instances. SplashPool did this for two water basins.
- When a new mesh overlaps a neighbouring prop (stump vs pine tree), fix the neighbour, e.g. shrink the tree into a sapling on top. Don't distort the hero mesh.

## Previewing an unuploaded mesh (obby-for-robux, 2026-11-07)
To show a Blender mesh in Studio with its colours before any upload (a style sample for the owner):
1. In headless Blender, pack the GLB: int16 positions × 100, int8 normals × 127, uint16 triangles,
   and one RGB byte triplet per face, sampled from the texture at the face's UV centroid. bpy
   `image.pixels` of an 8-bit sRGB PNG are already sRGB: a linear → sRGB step washes them out.
2. Compress it with zstd (Python `zstandard`), base64-encode it, and serve the folder with
   `py -m http.server 8799 --bind 127.0.0.1`.
3. In `script run`: `HttpService:GetAsync("http://127.0.0.1:8799/x.b64")` (it works in Edit; the
   guard only warns), then `EncodingService:Base64Decode` and
   `DecompressBuffer(..., Enum.CompressionAlgorithm.Zstd)`.
4. Build an EditableMesh (`AddVertex`, `AddNormal`, `AddTriangle`, `SetFaceNormals`, plus `AddColor`
   and `SetFaceColors` per face) and `AssetService:CreateMeshPartAsync(Content.fromObject(em))`.
- This beats pasting ~70 KB of mesh data into a tool call.
- Limits: baked edge-line textures don't show (face colours only), and the part becomes a box after
  a Studio restart, so mark it preview-only.

## A mesh-tool part to a group asset (no Open Cloud)
`mesh publish` uploads as the place's owner. In a user-owned place (an "Assets" showcase place) whose
meshes must also load in a group game, upload to the group yourself (2026-10-16, a 3,924-triangle
wing mesh):
1. `mesh restore` the part so it shows, and note `McpMeshId` on it.
2. Read the source from `ServerStorage.McpMeshes[<McpMeshId>]`: its StringValues, joined in numeric
   order, hold base64 of zstd JSON when the folder's `Format` attribute is `z1`
   (`EncodingService:Base64Decode` → `DecompressBuffer(..., Enum.CompressionAlgorithm.Zstd)` →
   `JSONDecode`). The JSON is `{v = flat xyz, f = [n, i1..in, ...] with 1-based quads and triangles,
   c = hex colour per face corner, uv = per corner, smooth = degrees}`.
3. Build an EditableMesh centred on the bounds: fan each face into triangles, skip zero-area ones,
   add a colour per corner (`AddColor`/`SetFaceColors`) and normals averaged over the neighbouring
   faces within the `smooth` angle (`AddNormal`/`SetFaceNormals`).
4. `CreateAssetAsync(em, Enum.AssetType.Mesh, {Name, Description, CreatorId = groupId, CreatorType = Enum.AssetCreatorType.Group})`.
5. `CreateMeshPartAsync(Content.fromAssetId(id), {CollisionFidelity = old.CollisionFidelity})`,
   copy Size, Color, Material and flags, and swap it in. For a worn accessory Handle, follow
   "Accessory handles" in `ugc-items.md` (unparent the Accessory first).
- The shown mesh's `MeshContent` is `Opaque`, so you can't read its EditableMesh back; use the source.

```lua
local holder = ServerStorage.McpMeshes[part:GetAttribute("McpMeshId")]
local chunks = holder:GetChildren()
table.sort(chunks, function(a, b) return tonumber(a.Name) < tonumber(b.Name) end)
local text = {}
for i, sv in chunks do text[i] = sv.Value end
local raw = EncodingService:Base64Decode(buffer.fromstring(table.concat(text)))
local src = HttpService:JSONDecode(buffer.tostring(EncodingService:DecompressBuffer(raw, Enum.CompressionAlgorithm.Zstd)))
```
