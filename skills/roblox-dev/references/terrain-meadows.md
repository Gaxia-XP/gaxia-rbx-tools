# Terrain meadows: flat grass ground, wind grass, water in grass

Learned on Last Letter (2026-10-19): an endless Terrain-grass meadow, flat at y 0, with thin floor parts (0.1–0.4 studs) lying on it and a pond kept from the old map. Working code: `tools/blockout/meadow.luau` in the last-letter project.

## Where the surface really is
- A **full** top voxel (occupancy 1 in the cell -4..0, air above) renders and raycasts its surface at **y +2**, not 0. Floor parts 0.1–0.4 studs thick at y 0 were buried.
- Occupancy **0.5** in that top cell puts the surface at **y 0**.
- Partial occupancy elsewhere doesn't follow one simple rule you can trust: a lake (islands-and-hubs.md) got 98.8 from occupancy 0.7 in the 96–100 cell. **Always measure**: raycast down with the Terrain in an include filter (`IgnoreWater = false` for water) and seat props on the measured height.

## Flat ground
- Fill with `Terrain:FillRegion` on grid-aligned regions (whole 4-stud cells). Chunk big areas (512×512 tiles were fine).
- `FillBlock` and `FillCylinder` also part-fill the cell **above** the shape, so a flat top made with them sits at +2 or rises in bumps.
- After any `FillBlock`/`FillCylinder` painting (e.g. Ground patches under floors), clear the layer above with `FillRegion(…, Air)`, then set the top layer's occupancy to 0.5.

```lua
local terrain = workspace.Terrain
local EXTENT = 2048
local function eachTile(y0, y1, material)
	for x = -EXTENT, EXTENT - 1, 512 do
		for z = -EXTENT, EXTENT - 1, 512 do
			terrain:FillRegion(Region3.new(Vector3.new(x, y0, z), Vector3.new(x + 512, y1, z + 512)), 4, material)
		end
	end
end
eachTile(-16, 0, Enum.Material.Grass)
-- ... FillBlock / FillCylinder Ground patches here ...
eachTile(0, 8, Enum.Material.Air) -- the patches part-filled the cells over y 0

-- top cell (-4..0) at occupancy 0.5 -> surface at y 0
for x = -EXTENT, EXTENT - 1, 512 do
	for z = -EXTENT, EXTENT - 1, 512 do
		local region = Region3.new(Vector3.new(x, -4, z), Vector3.new(x + 512, 0, z + 512))
		local mats, occ = terrain:ReadVoxels(region, 4)
		for i = 1, #mats do
			for k = 1, #mats[i][1] do
				if mats[i][1][k] ~= Enum.Material.Air then occ[i][1][k] = 0.5 end
			end
		end
		terrain:WriteVoxels(region, 4, mats, occ)
	end
end
```

## Water in grass
- `WriteVoxels` with Water over a cell that holds part-filled solid (e.g. Grass 0.5) does **not** replace it: the cell reads back as Grass.
- Two passes: write those cells as Air with occupancy 0, then write the Water (and its Sand bed) with the saved occupancies.

```lua
-- pondMats/pondOcc were read from pondRegion before the meadow was filled
local mats, occ = terrain:ReadVoxels(pondRegion, 4)
for pass = 1, 2 do
	for x = 1, #mats do
		for y = 1, #mats[x] do
			for z = 1, #mats[x][y] do
				local m = pondMats[x][y][z]
				if m == Enum.Material.Water or m == Enum.Material.Sand then
					mats[x][y][z] = if pass == 1 then Enum.Material.Air else m
					occ[x][y][z] = if pass == 1 then 0 else pondOcc[x][y][z]
				end
			end
		end
	end
	terrain:WriteVoxels(pondRegion, 4, mats, occ)
end
```

## Wind grass
- `Terrain.Decoration` (the grass blades) can't be set from a script: an Edit-mode `script run` gets "not a valid member". Ask the owner to tick **Workspace → Terrain → Decoration** in Properties, and say so in the report.
- `workspace.GlobalWind` is scriptable and makes the blades sway, e.g. `Vector3.new(6, 0, 3)`.
- Blades poke through thin floor parts lying on Grass. Paint **Ground** under each floor (shrunk 1 stud so the edges stay grassy), then clear the layer above as shown earlier.
