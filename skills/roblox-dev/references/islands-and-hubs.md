# Floating islands and lobby hubs

These techniques come from Fable Runners Lobby V2 (2026-10-16). It is an archipelago of 9 floating islands, joined by rope bridges, inside a cloud ring that hides the race course.

## Organic island outlines (not octagons)
The owner rejected octagonal islands: "every island needs a random, irregular shape". Build each ground layer as a **fan of triangles** made from WedgeParts, using a seeded radius function.

```lua
-- r(θ) = Req * (1 + noise(θ)), with noise a seeded sum of sines, k = 1..6, about ±12–15 %
local rng = Random.new(seed)
local H, sum = {}, 0
for k = 1, 6 do
	local a = rng:NextNumber(0.5, 1) / k ^ 0.7
	if k == 1 then a *= 0.5 end
	table.insert(H, {k = k, a = a, p = rng:NextNumber(0, 2 * math.pi)})
	sum += a
end
local function noise(t)
	local s = 0
	for _, h in H do s += h.a * math.sin(h.k * t + h.p) end
	return math.clamp(amp * 1.4 * s / sum, -amp * 1.1, amp * 1.3)
end

-- One flat triangle as two WedgeParts (EgoMoose). The wedge's X size is the slab thickness.
-- Put a, b, c at y = ytop - t/2.
local function tri(parent, a, b, c, t)
	local ab, ac, bc = b - a, c - a, c - b
	local abd, acd, bcd = ab:Dot(ab), ac:Dot(ac), bc:Dot(bc)
	if abd > acd and abd > bcd then c, a = a, c elseif acd > bcd and acd > abd then a, b = b, a end
	ab, ac, bc = b - a, c - a, c - b
	local right = ac:Cross(ab).Unit
	local up = bc:Cross(right).Unit
	local back = bc.Unit
	local h = math.abs(ab:Dot(up))
	local w1, w2 = Instance.new("WedgePart"), Instance.new("WedgePart")
	w1.Size = Vector3.new(t, h, math.abs(ab:Dot(back)))
	w1.CFrame = CFrame.fromMatrix((a + b) / 2, right, up, back)
	w2.Size = Vector3.new(t, h, math.abs(ac:Dot(back)))
	w2.CFrame = CFrame.fromMatrix((a + c) / 2, -right, up, -back)
	-- set Anchored, Color, Material and Parent on w1 and w2
end
-- Layer: N points at θ_i = phase + i/N·2π, then tri(centre, P_i, P_i+1) for each i.
```

- **Point count:** N ≈ 2π·R/11, clamped to 24–64. The two top layers (grass + soil) share N and radii, so the soil never pokes out past the grass. Lower layers are scaled copies (`s = W_layer / W_top`) with about 0.55·N points and `CastShadow = false`.
- **Pin the edge at every bridge mouth.** Fade the noise to 0 within `gapHalf + 8` studs of arc of the bridge end, smoothstepped over 30 studs, so bridges and paths don't move.
- **Grow the edge to cover the props.** Take the 8 OBB corners of every ground-touching part, add 3 studs, keep the maximum per 1° bin, and use the maximum over each vertex's ±1-vertex span. The fence runs 1.5 studs inside the edge, so a 3-stud margin keeps it clear of the props.
  - Exclude the island's own ground, fences, bridges, cloud ring and undersides. `p:IsDescendantOf(e)` is **false when p == e**. Underside MeshParts sat directly in the excluded list, were counted as props, and inflated every island to the underside's bounding box. Test `p == e or p:IsDescendantOf(e)`.
- **Keep neighbours apart.** Shrink a vertex while it lies inside another island's outline + 8 studs (never below its prop requirement). Run 2 passes over all pairs.
- **Ground with a hole (a lake island).** Use an annulus: for each i, triangles (I_i, O_i, O_i+1) and (I_i, O_i+1, I_i+1), with inner and outer outlines on the same angles.
- **Undersides.** After reshaping, raycast for each island's smallest edge radius and scale the underside mesh in X/Z to fit inside it, minus 5. Otherwise its rim pokes out where the new outline is narrower.
- **Cost.** 9 islands came to about 3,350 wedges. That's acceptable for a lobby; set CastShadow off on everything below the top layers.
- **Archive, don't delete.** Move the old slab models to `ServerStorage.Assets.Unused.<Name>` before building, so a failed run can be restored. Keep a restore snippet ready.

## Fences on a curved outline
1. Sample the inset outline every 1 stud.
2. Flag a sample as a gap when it is within `gapHalf` (8) studs sideways and 14 studs along of a bridge line.
3. Split the outline into runs between gaps. Start iterating at a gap index so wrap-around is handled.
4. Re-sample each run by arc length, placing posts every ≤ 5.5 studs, with straight rails between posts.
5. Check: the number of runs equals the number of bridges.
6. A probe confirms the gap: no rail within 6.4 studs sideways of a bridge end.

## Terrain water that sits below the bank
`FillBlock` and `FillCylinder` round water up to whole 4-stud voxels. A lake meant to top out at 99.6 rendered at **100.0**, flush with the grass, so there was no bank and the lily pads and boat were under water. Use `Terrain:WriteVoxels` on a 4-aligned region with partial occupancy in the top voxel layer. Occupancy 0.7 in the y 96–100 voxel gave a surface of 98.8. Always measure the surface: raycast with `IgnoreWater = false` and the Terrain include-filter, then seat floating props on the measured height. Water written over cells that already hold part-filled solid doesn't replace it; clear them to Air first (`terrain-meadows.md`).

## Hiding a race course from a lobby
- Put the lobby far away (about 6,000 studs) and surround it with a cloud ring. Rings are cheap: 106 clouds at R 450 in 5 rows.
- **Verify with rays.** Set the cloud parts' `CanQuery = true` temporarily and use an include filter.
  - From every island's centre and rim at eye height (106) and jump height (125), and from y 150 to 200, aim at ~40 course parts. Expect 0 leaks.
  - Also cast a 360° fan at pitch −5..+5°. Rays at −12° and +10° pass under or over the ring into empty sky, which is fine.
- Wrap the ray loop in `pcall` and restore `CanQuery` after it. A script error mid-test left the clouds queryable once.
- An Edit camera at y 330 sees the course over the ring. Clamp the lobby camera's zoom in the game (M2).

## Mangroves and boardwalks (low-poly recipes)
- **Mangrove.** Put the hub at `max(ground + 3, waterTop + 1.4)`. Add 7 prop roots, each with 2 cylinder segments: hub → knee (2 out, +1.1 up) → foot (4.5–6.5 out, at the lake bed or the ground). Add a trunk of about 7.5, 3 branches, and 4 canopy balls. In-water trees root to the bed, so the roots show through the water.
- **Boardwalk.**
  - Planks 6 × 0.35 × 1.15 every 1.3 studs, with the deck about 1.5 above the water.
  - Two stringers, and piles every 6 studs down to the bed.
  - Rope rails stop at a centre platform. The platform has one side open for a moored boat, with a mooring rope from the bow to a pile.
- **Rowboat.** Build it from slabs (`CFrame.lookAt` between two points): sides, a two-slab pointed bow, gunwales, seats and oars. Avoid WedgePart bows; it's easy to get the orientation wrong.
- **Benches** face the view: the sitter looks out over the water, with the back toward the platform centre.

## Layered island ground from measured rings
- **Measure the old layers** (radius every 7.5° around the centre, with the top and bottom y of each layer) into a profile JSON. Then upsample each ring to 3× with a *periodic* Catmull-Rom spline. It passes through every sample, so fences and bridges still meet the edge (≤ 0.2 sagitta between samples). A 48-point ring stays visibly faceted.
- **Orient band faces by the profile edge**, not by the face centre. The outward normal is `rad·(−dy) + up·dr` for the edge (dr, dy). On flat ledges the centre test flips faces.
- **No radial jitter on visible bands.** It creases the soil band. Jitter only the hidden strata.
- **Taper strata inward** (R → L1 → L2), each darker than the one above, with a soft lip (+0.35) and cosine scallops (~9 studs apart) placed by arc length.
- **Stacked layers** (a cake): build each layer only from the rings below the one above, or zero-height duplicates show as dark lines. A ledge takes the colour of the layer above it.
- **One generic underside for every zone breaks plausibility.** A green grass band and bushes sat under the Snow and Volcano islands. Tint it per zone, or build the strata per zone.


## Spreading a cramped lobby (obby-for-robux, 2026-10-21)
Owner: "lobby แอร์อัด". A top view showed the centre packed (benches, lamps, a row of
leaderboards across the plaza) while half the floor was empty. What worked, in one Edit pass:
- Deep-snapshot `Workspace.Map` first (`explore snapshot deep:true`) so `instance restore` can undo it.
- Scale the ground in X/Z only by S (1.4: 160 → 224): the invisible floor Part, the plaza mesh, the
  island underside, ground mist, firefly emitter boxes (these also get their position × S).
- Every other top-level item: pivot X/Z × S, same rotation, same size. Composed groups (a shrine,
  a graveyard, a board row) move rigidly by their bbox-centre delta, or they pull apart.
- Stamp `PreSpreadCFrame` (and `PreSpreadSize`) on what you move, only when not already set.
- Then fix the real crowding by hand: the board row that walled off the plaza went to an arc on
  the empty side, each board yawed so its `Screen` looks at the plaza centre.
- Before scaling, grep for code that hardcodes lobby coordinates (here `GhostCatController`
  LOBBY_MIN/MAX and avoid circles) and anything that reads the floor's size (the AC lobby zone
  is built from `LobbyFloor`, so it grows by itself: no AntiCheat.Config edit).
- Check: an XZ bbox overlap pass between top-level items (ignore flowers under tree canopies),
  a down-raycast under each pivot to the floor, and `build lint` with spawn → portals/shop goals.

## Zones you can read at a glance (obby-for-robux, 2026-10-21)
Owner: "จัดโซนให้ชัดเจน มองปุ๊บคือรู้เลยว่าโซนอะไร". Each zone gets the same three cues, in its own colour:
- **Group first.** Move every item of one job into one nook (UGC: shop kiosk, stock board, claims
  feed, featured mannequin) and archive the benches and lamps that sat in the way. Move a board and
  its frame as a pair (keep their relative CFrame). Check which face a runtime screen uses
  (WorldSigns puts StockBoardGui on `Front`) before you yaw it.
- **A gate at the entrance:** a published arch mesh you already have (CheckpointArch × 1.3,
  CanCollide/CanQuery/CanTouch off) facing the plaza, with a title plate (the kiosk SignBoard mesh)
  and transparent text parts in front and behind: a big Creepster title in the zone colour plus a
  small subtitle saying what is inside ("Shop - Try on - Claims"). A PointLight in the zone colour.
  If the zone already has big arches (course portals), skip the gate and hang one long plate on
  top of them instead, clear of each portal's own runtime name sign.
- **A ground ring:** an invisible part (all collisions off) a little above the floor top, with a
  `Top` SurfaceGui: one round Frame (UICorner 0.5, BackgroundTransparency ~0.86) plus a UIStroke
  ring. Size the rings so they don't overlap each other or run off the floor.
- No uploads needed. Keep it all in one folder (`Decor.Lobby.Zones/Zone_<Name>`) so it's easy to
  tune. Add each gate and moved item to any client code that avoids lobby props (ghost cats).
- Edit-mode screenshots can freeze (viewport shows a stale frame while the camera CFrame changes).
  Don't click Studio to wake it: skip the screenshot gate with a note and verify by numbers.

## A closed lobby room (cooking-battle, 2026-11-08)
Owner rule for a hub room: "Lobby ต้องมีฉากบังล้อมรอบ ให้มองหรือเดินออกไปข้างนอกไม่ได้ตาม roblox style" (a closed room: no seeing or walking outside).
- No Metal or Glass inside: they reflect the outdoor skybox, which reads as sky or a hole in a closed room. A window pane works as SmoothPlastic at Transparency 0.15 over a painted backdrop.
- Prove it with rays, not screenshots: take a grid of eye points over the walkable area at three heights (5 = eye, 12 = the top of a jump, 45 = the fully zoomed-out camera) and cast ~288 rays from each, with `RaycastParams` Include = {the room model}. A ray that hits nothing escapes: a leak. Turn CanQuery on for the shell's CanQuery-false parts during the run and restore them in a `pcall` (cooking-battle `tools/lobby/check_enclosure.luau`: 72 eyes, 20,736 rays, 0 leaks).
- Cap `StarterPlayer.CameraMaxZoomDistance` (45 there), so the camera never has to leave the room.
