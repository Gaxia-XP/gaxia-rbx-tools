# Finding assets and importing models from other programs

Load when a search needs more than the asset-vetting defaults, when the user wants their own or their group's assets, or when a model made in another 3D program (an FBX or glTF/GLB file) must come into Studio through `asset upload` and `asset insert`.

Store assets still pass every gate in the asset-vetting skill. Models built with the Blender bridge follow the blender-modeling skill (`asset import`) instead.

## 1. What `asset search` covers

- **The Creator Store only.** There is no search of the user's inventory, a group's assets or the experience's own assets. For those, ask for the ids (Creator Dashboard → Creations, or the group's page). `asset insert` takes the user's own assets as well as free store ones.
- **Categories:** `Model`, `MeshPart`, `Decal`, `Audio`, `Video`, `FontFamily`. Most 2D art uploaded today is stored as an Image, not a Decal; a Decal insert returns its `image` id for `ImageLabel.Image`.
- **Packages** are Models with a package subtype. Don't search for the word "package"; `asset insert` removes PackageLinks anyway (Gate E).
- **Audio length:** `duration: [min, max]` in seconds; `audio_type: Music | SoundEffect`.
- **Look before inserting:** each result's `thumbnail` opens with `design fetch` (Gate B).
- **Another owner's asset.** When an asset belongs to someone other than the place's owner (a personal asset going into a group game, another group's asset), name the source owner and the destination and ask before inserting it. A group place often can't load meshes its group doesn't own ("not authorized"): upload under the group instead (`roblox-dev` `references/persistent-meshes.md`).

## 2. Importing a model from another program

Four steps: record what the file holds, upload, insert, then check and repair. The importer often changes scale, rotation, colours and textures, so the repair step is not optional.

### 2.1 Settle first (one message to the user)

1. **Consent.** An upload creates a permanent asset: owned by the group in a group's open place, else by the account in `ROBLOX_OPEN_CLOUD_CREATOR_ID` (a group when `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group`). Open Cloud has no delete for Model or Image assets; archiving one is a Creator Dashboard job. Say whose account and how many uploads.
2. **The key.** `asset upload` needs `ROBLOX_OPEN_CLOUD_API_KEY` with Assets read and write. The owner must match the place's owner, so keep a group's place open while you upload for it. Without a key, stop and say so.
3. **The user's file is theirs.** Never edit, move or re-save it. Changes for export (applied transforms, decimation, packed images) happen on copies or through exporter options, and the copies are removed afterwards. If the user's 3D program has unsaved work, warn them before anything heavy (decimating, a big export) that could crash it.

### 2.2 Write down the targets before uploading

Read them from the source scene or the file itself:

- **Meshes:** how many, and the triangle count of each after modifiers.
- **Materials:** for each, its image maps (colour, normal, roughness, metalness), or its plain base colour when it has no colour map.
- **Size:** the overall world-space size in metres (measure vertex extents; per-object boxes overstate rotated objects). Expected studs ≈ metres ÷ 0.28.
- **Two asymmetric features**, e.g. "the door faces −Y" and "the chimney is on +X". The first checks rotation, the second catches a mirror.
- In a glTF/GLB the JSON chunk lists nodes, meshes, accessor counts, materials (`baseColorFactor`) and images; an FBX header holds `UnitScaleFactor` and the axes.

Then check, before any upload (an import that goes wrong still costs a permanent asset):

1. **Triangle limit per mesh.** WebFetch `https://create.roblox.com/docs/art/modeling/specifications.md` for today's number. Over it: ask the user to split (keeps detail; pieces named `<Name>_Part<N>`) or decimate (loses detail), and do it on a copy.
2. **Textures that won't travel:** generated or never-saved images exist only in memory. Pack or embed them.
3. **Blank textures:** a map that is one flat colour, all black or empty. Tell the user: the data is all there, but the result won't look right.
4. **Format:** GLB (one file, textures inside) first; FBX with embedded textures second. A `.gltf` with separate `.bin` and image files doesn't work here, since `asset upload` sends one file. Export meshes only (no cameras, lights or helpers unless wanted), with unique, meaningful mesh and material names: the repairs match parts by name.

### 2.3 Upload

`asset upload file=<absolute path> name=<Name> description=<…>` (.fbx/.glb/.gltf/.obj/.rbxm → Model). It waits for the upload to finish and returns `asset_id`.

- An error saying the operation is not done after its polls: the asset may exist anyway. Ask the user to look in Creator Dashboard before trying again.
- Never upload the same file again to get past a pending or rejected moderation result. Each try is one more permanent asset.

### 2.4 Insert

`asset insert asset_id=<id> parent=Workspace` (with `retry: true` while a new upload is still in moderation). It is the user's own asset, so it arrives as is. Expect it at an arbitrary position, often spun to some random heading about Y.

## 3. Check and repair (pass/fail, in this order)

Walk all descendants: meshes may sit inside `<Name>_Node` models and carry names like `<Name>_mesh`, so match loosely.

1. **Mesh count** equals the source's. Missing ones: check them against the triangle limit, fix the source copy, export again.
2. **Textures.** A part is textured when its `SurfaceAppearance.ColorMap` or its `MeshPart.TextureID` is set (colour-only materials often arrive as `TextureID` with no SurfaceAppearance). A source map that didn't arrive:
   - copy the SurfaceAppearance or `TextureID` from another part with the same source material, if one got it;
   - otherwise upload that map as an image (`asset upload` of the .png gives `image`) and set it on a SurfaceAppearance. Don't upload a map that is one flat colour: it adds nothing and is often refused by moderation. An image still pending or refused doesn't block the import: note it and go on.
   - Several materials sharing one image id is fine: the importer merges identical images.
3. **Plain colours.** A source colour that arrived as default grey (about 0.64, 0.64, 0.65) gets set on `Color`. glTF `baseColorFactor` and Blender's Base Color are linear: convert to sRGB first (below). FBX colours may already be sRGB: compare a screenshot with the source and keep whichever matches. Never invent transparency or materials the source doesn't have. A part you can't match to a source material goes on the report; don't guess.
4. **Scale.** Expect it to be wrong. A GLB in metres often arrives at 1 m = 1 stud (3.57× too small); an FBX often at 1 cm = 1 stud (28× too big), whatever unit it was authored in. Measure the world-space height (below), then set the Model's `Scale` (`instance set`) to current × expected ÷ measured. Stand a model that lies on its side upright first; a turn around the vertical axis doesn't change the height.
5. **Anchoring.** Imported parts arrive unanchored. Anchor every part unless the user wants physics.
6. **Rotation.** Judge it by the asymmetric feature, not by the pivot: the importer's pivot frame doesn't always follow the source axes. A Z-up program's glTF often maps (x, y, z) → (x, z, −y), and our Blender exports arrive turned 180° about the vertical axis (persistent-meshes.md). Confirm with the feature, then check the second feature for a mirror.
7. **Placement.** Where the user said; "next to X" means just outside X's real geometry. `build drop` rests it on the ground under it (don't assume Y = 0), and `build lint paths=[<model>]` reports overlaps and hover gaps against real parts, not bounding boxes. Keep a few studs clear of any SpawnLocation. More than about 50 studs from where the user would expect it: say so, or ask.
8. **Look.** `view camera preset=isometric target=<model>`, `view screenshot`, compared with the source for geometry, textures, colours and facing.
9. **Package copies.** If the insert came in as a package, the repairs live only on this copy; inserting it again, or a package update, undoes them. Tell the user, and offer to publish the repaired copy or keep it as an unlinked copy. Do neither without their OK.

Height and colour helpers for a `script run`:

```luau
--- World-space height of every BasePart under `root`, rotation included.
local function worldHeight(root: Instance): number
	local low, high = math.huge, -math.huge
	for _, part in root:GetDescendants() do
		if part:IsA("BasePart") then
			local cf, size = part.CFrame, part.Size
			-- half the part's extent along world Y, from its three local axes
			local halfY = (math.abs(cf.RightVector.Y) * size.X + math.abs(cf.UpVector.Y) * size.Y + math.abs(cf.LookVector.Y) * size.Z) / 2
			low = math.min(low, cf.Position.Y - halfY)
			high = math.max(high, cf.Position.Y + halfY)
		end
	end
	assert(high > low, "no parts to measure")
	return high - low
end

--- One linear colour channel (glTF baseColorFactor, Blender Base Color) to sRGB, both 0-1.
local function linearToSrgb(c: number): number
	if c <= 0.0031308 then
		return 12.92 * c
	end
	return 1.055 * c ^ (1 / 2.4) - 0.055
end

local model = workspace:FindFirstChild("Lantern") :: Model -- the inserted model's unique name
local EXPECTED_STUDS = 1.6 / 0.28 -- source height in metres / 0.28
local measured = worldHeight(model)
return {
	measured = measured,
	scale = model:GetScale() * EXPECTED_STUDS / measured,
	color = Color3.new(linearToSrgb(0.8), linearToSrgb(0.35), linearToSrgb(0.1)),
}
```

## 4. Report

- Asset ids created and the number of uploads, plus any image ids the importer made by itself (seen in `TextureID` or `ColorMap`).
- Where the model is and its size in studs.
- What section 3 found and fixed: textures, colours, scale, rotation, anchoring, placement.
- What couldn't be fixed: rejected images, unmatched parts, blank source textures.
- The package caveat, when it applies.
