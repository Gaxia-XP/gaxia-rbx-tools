# Plausibility check: does the world make sense?

The owner's rule (2026-10-16): if something doesn't make sense, it looks wrong and can't be shipped. Stylized and fairy-tale worlds still need cause and effect.

Examples the owner rejected:
- Tea chairs turned backwards to the table (the Blender import turns models 180°).
- A waterfall pouring off the edge of an empty mesa, "as if conjured".
- A stream buried in the grass.
- A stream that would have to flow uphill over a wall.

Run this check before reporting any visible build or fix. Then run it again on the area around the change: neighbours often depend on what you moved.

## The six questions
Ask these for every object you add or move.

1. **Where does it come from?**
   - Water needs a source above it: a pond, spring, pipe, higher stream, or a fountain with a basin.
   - Light needs a lamp, window or crystal.
   - Smoke needs a chimney or fire.
   - A zipline needs an anchor at both ends.
2. **Where does it go?**
   - Water needs a destination: a pool, basin, river or drain, with a splash where it lands.
   - Paths, bridges, stairs and ladders must connect two reachable places.
3. **What holds it up?**
   - Nothing floats unless the float is the point. Floating islands need an underside, and magic can be shown with a glow or particles.
   - Stilts, legs and posts must reach the ground. Bunting and cables need a pole at each end.
   - Props sit on the ground: aim for a gap of 0.2 studs or less, and no burying beyond a deliberate base.
4. **Which way does it face?**
   - Chairs face their table, and doors face the path.
   - Signs and cards face the approaching runner.
   - Characters and animals face where they look or move.
   - Spouts point downhill.
5. **Is it the right size for what it is?**
   - A character is about 5 studs tall. Doors must be taller than the character, and seats sit at knee height.
   - Cups are smaller than teapots, and teapots smaller than tables, unless oversizing is the deliberate Wonderland joke. If it is, make it obviously huge, not slightly off.
   - Flowing water fills its channel from wall to wall.
6. **Does it obey the physics it shows?**
   - Water flows downhill and never climbs a wall.
   - A waterfall is no wider than the lip it pours from.
   - Two joined effects crossfade rather than butting together.
   - Shadows and reflections don't contradict the light.

If any answer is "nothing" or "no", fix it before reporting. Tell the owner what you added to make it plausible, for example "added a pond on the mesa as the waterfall's source".

## Fix patterns
- **No source** (done twice on tales-runner: Waterfall1 and HeroWaterfall):
  - add the smallest believable origin, in the same style as the destination; for example, a pond on the mesa top with grass berms on three sides, open toward the lip;
  - add a themed marker (tear crystals for the Pool of Tears) and flow beams across it into the fall.
  - Move the effect's start to the source's surface and crossfade the join.
- **No destination:** add a pool or basin at the bottom. Re-seat the Plunge/splash at the new water height.
- **Facing wrong:** rotate about Y around the object's own pivot. For Blender assets, fix the source (model fronts at Blender −Y) so future clones are right.
- **Floating or buried:** measure first (`map-fixes.md`). Prefer re-sloping or adding a berm or base over just lifting, so connections hold.
- **Wrong scale:** scale about the base point, so the object keeps its ground contact.
- **Opens but is solid inside** (Cooking Battle rice cooker, 2026-10-18): a lid that opens needs a real cavity sized to what goes in (pot 2.52 studs, cavity 2.62), with the station's drop point lowered to the cavity floor. Hinge the lid Model at the back (PrimaryPart as the hinge, swung client-side with `PivotTo(hinge * CFrame.Angles(math.rad(105), 0, 0))`) and set the whole model's `ModelStreamingMode = Atomic` so the lid streams in with the body. Server-side geometry tests ignore the lid, which is closed in the place data.
- **Stored means hidden** (Cooking Battle owner rule, 2026-10-17): an item stored inside an appliance (the rice cooker's inner pot and its rice) is out of sight until a player lifts it out; nothing sits on or sticks out of the appliance. Hide the stored parts (Transparency 1, old value in an attribute), hide them again after every model swap, show them on pickup, and let a progress bar carry the state.

## Checks you can script
Run these after a build. Report anything flagged, then confirm it with a screenshot before fixing: a uniform result (every chair "wrong") usually means the calibration is wrong, not the map. Don't auto-fix decor the owner placed by hand.

```lua
-- Chairs that don't face their nearest table (dot < 0.5 means more than 60° off).
-- FRONT: which way the mesh's front points. Calibrate it on one chair you have SEEN
-- facing its table: uploaded/rotated assets often have their front at -LookVector
-- (the tales-runner tea chairs do), so FRONT = -1 there.
local FRONT = -1
local function nearest(list, pos)
  local best, bd = nil, math.huge
  for _, t in list do local d = (t.Position - pos).Magnitude if d < bd then best, bd = t, d end end
  return best, bd
end
local tables, chairs = {}, {}
for _, p in workspace:GetDescendants() do
  if p:IsA("BasePart") then
    if p.Name:match("Table") then table.insert(tables, p) elseif p.Name:match("Chair") then table.insert(chairs, p) end
  end
end
for _, c in chairs do
  local t, d = nearest(tables, c.Position)
  if t and d < 20 then
    local to = (t.Position - c.Position) * Vector3.new(1, 0, 1)
    if to.Magnitude > 0 and (c.CFrame.LookVector * FRONT):Dot(to.Unit) < 0.5 then print("faces away:", c:GetFullName()) end
  end
end
```

- **Water source check:** for every waterfall or stream, take its start point and look for a water part within about 3 studs at or above that height, using an AABB scan because water decor is `CanQuery = false`. No hit means no source.
- **Ground contact:** raycast down from each prop's base with temporary CanQuery (see `map-fixes.md`). Use an **Include** filter with only the ground sets (terrain models, plateaus, course floors); an Exclude filter hits neighbouring canopies and leaves and gives false "floating" results. Flag gaps over 0.3 studs and burial deeper than 1 stud past its base.
- **Every end of a strung or spanning prop:** for bunting, cables, ziplines, bridges and banners, raycast down at **each end post**, not just the middle. A bunting across a mesa can have both posts hanging past the edge over the valley. Shorten it (scale the long axis), or move it, so each post lands on ground. Every zipline pad needs a pillar to the ground, and every cable end needs a post or anchor.
- **Clipping into sloped meshes:** an AABB overlap with a terrace or cliff mesh is only a hint, because their boxes are much bigger than their slopes. Confirm it with horizontal raycasts at several heights against that mesh (Include filter) to get the real face line. Then move the prop out along the face normal, by its radius plus about 1 stud. If the gap is too narrow (between a terrace and a cliff, for example), scale the prop down about its base.
- **Facing at the camera:** for cards and signs, take the dot of the LookVector with the direction to the nearest track point. It should be negative when the front is −Z and faces the runner; check one known-good example first.
