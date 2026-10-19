# Swapping part-built zone art for uploaded meshes

This is the procedure from the Fable Runners toy pass (2026-10-16). 25 meshes went into 5 lobby zones in one session. It assumes the meshes were modelled in Roblox local coordinates and uploaded as group-owned Model assets (`persistent-meshes.md`).

## 1. Prepare
1. **Snapshot**: `explore snapshot deep:true name="before-<pass>"` on the zones' root. It lives until the plugin reloads.
2. **Stage**: `asset insert` each id into `ServerStorage.Assets` and name it `FR_<Name>`. Check that each one has one MeshPart, a TextureID (except glow meshes), and the expected size. Write the staged names into `asset-ids.md`. Two traps: the MeshPart's `MeshId` is a new mesh asset, not the uploaded Model id, so find placed copies by the staged `MeshId` (and record both ids); and every upload gets an auto texture, the palette PNG as it was at upload. If the palette file is append-only, keep that auto texture rather than pointing the meshes at an older shared palette id, which may lack the newer swatches.
3. **Archive folders**: create `ServerStorage.Assets.Unused.Old<Zone>` in a separate call before any move.
4. **Measure each target first**: the old model's pivot, its world-bounds bottom, its height, and which way its door or face points. Write them into a table or `layout.json`; don't guess.

## 2. Place an inserted mesh
An inserted glTF Model has its pivot at the glTF origin and is turned 180° about Y. Keep the old Model (so tags, attributes, scripts and references stay), archive its parts, and put the new MeshPart inside it:
```lua
local A = game.ServerStorage.Assets
local function placeMesh(asset, target, scale, parent, name, opts)
	local src = A[asset]
	local mp = src:FindFirstChildWhichIsA("MeshPart", true)
	local rel = src:GetPivot():ToObjectSpace(mp.CFrame)
	local m = mp:Clone()
	m.Size = mp.Size * scale
	m.CFrame = target * CFrame.Angles(0, math.pi, 0) * CFrame.new(rel.Position * scale) * rel.Rotation
	m.Name = name
	m.Anchored = true
	m.CanCollide, m.CanQuery, m.CanTouch = opts.collide, opts.collide, opts.collide
	m.CastShadow = not opts.glow
	if opts.glow then
		m.TextureID = ""; m.Color = opts.color; m.Material = Enum.Material.Neon
	else
		m.Color = Color3.new(1, 1, 1)
	end
	m.Parent = parent
	return m
end
```
- **`target`** is a CFrame at the base centre with the model's yaw. The model front (local −Z) ends up along `target.LookVector`, which is **`-mesh.CFrame.LookVector`**. Facing checks must use the target or the negated mesh look; using the mesh LookVector turned four clowns the wrong way.
- **Yaw to face a world direction `d`**: `CFrame.Angles(0, math.atan2(-d.X, -d.Z), 0)`.
- **Scale** uniformly by old height ÷ new height, clamped to a sane range (trees 0.8–1.5), unless the old part was stretched on purpose.
- **Vary repeats**: alternate variants (A/B by index), random yaw, and small scale jitter. A grid of identical trees fails the natural-look gate.

## 3. Carry the model over
For every swapped Model:
- [ ] Archive the old parts with `archive(model, keep)`: move each BasePart, Model or Folder child into a folder named after the model, except the ones in `keep`.
- [ ] Keep FX parts (emitters, lava surfaces, attachments for beams) in the model, set Transparency 1, CanCollide/CanQuery/CanTouch off, and move them to the new mesh's feature (the volcano's crater moved to `y + 42 × scale`).
- [ ] Name the new part `Mesh` (or the role it replaces: `Roof`, `Canopy`) and set `model.PrimaryPart` to it.
- [ ] Set `Placeholder = false`. Leave every other attribute and every tag alone.
- [ ] Glow meshes: clear TextureID, set the tint, Material Neon, CastShadow off, collision off. **Neon brightens colours**: pick a deeper tint than the target (lava #FF9A3C read as yellow; #FF6A1F read as lava).
- [ ] Moving rides: put the new mesh **inside the part or model that moves** (`Carousel.Spinner`, `SwingRide.Spinner`). Otherwise it stays still while the ride spins. Hanging parts get `FloatsOnPurpose = true`.
- [ ] Doors and characters: keep the old facing (rows of houses face each other; a clown faces the path).
- [ ] Inserted MeshParts collide by themselves with CollisionFidelity Default. Don't add box colliders unless walk tests show a problem. Exception: cabinets, counters and anything with door panels, knobs or an inset plinth on a side players walk against. The Default hulls slope there and characters climb on top, so set `CollisionFidelity = Box` (with the `instance set` tool; see persistent-meshes.md). For arches and rings, raycast through the opening at walking heights to prove the hull didn't fill it.
- [ ] Walkable or solid structures (bridges, gazebos, gates, rails) whose mesh is visual only: keep **every** old walk and blocking part as an invisible collider (Transparency 1, CastShadow off, attribute `Collider = true`), posts and pillars included, and archive a visible copy. Archiving the posts lets players walk through the visual posts.
- [ ] Signed gates: take the yaw from the sign (`Sign.CFrame.LookVector`), so the new beam lands under the sign you keep.
- [ ] Clumps of old parts (bush balls, gumdrop piles): replace one-for-one with each part's colour and size, so the clump and its colour mix survive.
- [ ] Ride parts with rotational symmetry: turn the new part so its arms or bars match the old angles (a point at angle a lands at a − yaw), and keep the old seat or horse angles and headings.

## 4. Check overlaps
New meshes are bigger or rounder than the boxes they replace. Sweep each new mesh against its zone, skipping the zone's ground layers:
```lua
local params = OverlapParams.new()
params.RespectCanCollide = false
params.FilterType = Enum.RaycastFilterType.Exclude
local function overlaps(mesh: BasePart, skip: { [string]: boolean }): { string }
	params.FilterDescendantsInstances = { mesh.Parent }
	local out = {}
	for _, h in workspace:GetPartsInPart(mesh, params) do
		if not skip[h.Name] then table.insert(out, h:GetFullName()) end
	end
	return out
end
```
- `GetPartsInPart` uses the mesh's collision (convex hull pieces for Default fidelity), so it reports contacts that look clear on screen. Screenshot each hit, then fix the real ones: push the neighbour out (pool 43 studs and nest 40 studs from the volcano centre), scale the hero down a little (volcano 0.92 → 0.85), or nudge by 0.1–0.5 studs (pines away from fences and snowmen). Write the visual-only ones in the report.
- CanQuery-off parts are skipped by spatial queries. Turn CanQuery on for the candidates first, and restore it in pcall.
- **Walk surfaces** over kept colliders: for each walk part, raycast down with an Include filter once onto the collider and once onto the visual mesh (CanQuery on in pcall) and compare the hit heights. Compare only the top-most part: a body under a cap reads as a false 0.6–0.8 gap. Aim for ≤ 0.25 studs.
- **Colliders inside visuals**: cast side rays at each kept post or pillar from outside, onto the collider and onto the mesh; the collider face should not lead the visual face. A ray that **starts inside** a Default-fidelity hull piece hits nothing, so a "miss" from the inward side is an artefact, not a gap.
- Run the sweep again after every fix until only meant contacts remain. Then run `build lint paths=[zone]`.

## 5. Finish
- Screenshots: overview and eye height per zone, tiled into `inplace.jpg`. Judge every Neon tint in these shots: Neon shifts hue (violet → pink/magenta, cyan → white), so deepen and re-shoot until it reads, and keep it off the locked gameplay colours. Restore the owner's camera.
- List what in the zone is still part-built (in this pass: carousel horses, charred trees, obsidian cubes, torches, snowmen, the ferris wheel, kiosks, a popcorn cart). Those are the next batch, not forgotten work.
- Commit the layout, ids, previews and doc update in the project repo; log the lessons here; remind the owner to save.

## Re-skinning a mesh with the same geometry (texture or shading bake)
When the new upload has the same bounds and origin as the mesh in place (a re-bake, a recolour), skip the placement maths: `target:ApplyMesh(stagedMeshPart)` swaps MeshId and TextureID and keeps name, CFrame, size, colour, collision flags, tags, attributes and children. Compare `MeshSize` of old and new first.
- **ApplyMesh copies CollisionFidelity from the source.** Assigning `CollisionFidelity` from a script silently does nothing, so build the source with the fidelity you need: `AssetService:CreateMeshPartAsync(meshId, {CollisionFidelity = Enum.CollisionFidelity.Hull})`, then `ApplyMesh` from it.
- Archive a copy of each old part before the swap; strip its tags (keep them in an `ArchivedTags` attribute) so tag-driven scripts don't pick up the archive.
- Prove it with a deep snapshot diff: only TextureID should change.
