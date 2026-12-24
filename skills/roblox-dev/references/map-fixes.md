# Map fix-ups: measuring, buried props, berms

## Measuring before moving anything
- Decor parts are often `CanQuery = false`, so `workspace:Raycast` and `GetPartBoundsInBox` silently miss them. Use one of these instead:
  - **AABB scan**: loop over `workspace:GetDescendants()` and compute each part's world half-extents from its CFrame axes:
    `hx = |R.X|*sx/2 + |U.X|*sy/2 + |L.X|*sz/2` (same for y and z). Then test the overlap with the target box.
  - **Temporary CanQuery**: set `CanQuery = true`, raycast with an `Include` filter, then restore it.
- To find a mesh's underside, raycast **upward** from below across a grid. To find its top or water surface, raycast downward.
- Report the numbers (ground top, mesh top/bottom, gaps) before you choose a fix.

## A prop buried in the ground
Don't just raise it if that breaks what it connects to, like a stream head leaving its pool. Change the slope instead:
- Rotate about the axis perpendicular to the length. `atan(drop/len)` gives the current slope; rotate by the difference to the target slope. Small angles barely skew the cross-section.
- To change one end only, rotate about a pivot at the other end:
  `cf = CFrame.new(0, lift, 0) * pivot * CFrame.Angles(0,0,θ) * pivot:Inverse() * cf`
- Never make water flow uphill. Keep a small downhill drop, e.g. 0.2 over 20 studs.
- If clearing an obstacle such as a wall cap forces the whole piece up, raise the connected surface too. For a pool, grow `Size.Y` with the bottom fixed. Tell the owner you changed it, since they didn't ask for that.

## A berm under a raised channel, so it looks buried
- Build it from plain Parts: a core `Part` (full channel width, top ~0.7 below the bank lip and below the inner floor/water) plus two `WedgePart` side slopes (run ~3 studs) down into the surrounding grass.
- `WedgePart` with identity rotation: high side at **+Z**, slope descending toward −Z. Rotate π about Y for the opposite side.
- Copy the surrounding ground's material, colour and flags exactly (e.g. SmoothPlastic, `0,1,0`, CanCollide/CanQuery/CanTouch false when the visible grass is decor over separate collision).
- Before reporting, list the props inside the berm footprint so nothing gets buried silently.

## Rolled pivots (obby-for-robux, 2026-11-09)
A yaw-only `PivotTo(CFrame.new(pos) * CFrame.Angles(0, yaw, 0))` keeps the pivot upright, so a model whose pivot carries a roll tips over. A Cylinder's axis is its local X, so a flat disc carries a 90° roll; as a PrimaryPart with identity `PivotOffset` that roll is the model pivot. A lobby cleanup's "face the spawn" move stood the Featured display's plinth on its edge and laid its R15 dummy on its side. Blockout PrimaryParts later swapped for meshes keep the rolled pivot: 14 more lobby models had (0, 0, 90) pivots while looking upright.
- **Audit before any bulk move:** list the Models whose `GetPivot().UpVector.Y < 0.99`, and for PrimaryPart models also the stored `WorldPivot`. Move tilted ones relative to their own pivot, or fix the pivot first.
- **Fix the pivot without moving a part**, all in ONE `script run`, so a failed assert rolls everything back:
  1. Grep the scripts for `GetPivot`, `GetBoundingBox` (it follows the pivot's rotation), `PivotTo` and the model names.
  2. Save the old values in attributes (`OrigPivot_<date>`, `OrigPivotOffset_<date>`).
  3. Set a yaw-only pivot at the same position (below), then assert that every part's CFrame is exactly the saved one.
- **Restore a tipped model** by turning it back about its own pivot (`PivotTo(pivot * CFrame.Angles(0, 0, math.rad(90)))` for a 90° roll), then re-check that the feet sit on top and every UpVector points up.
- **Client spinners** that do `PivotTo(base * CFrame.Angles(0, a, 0))` turn about the base's local Y. Prove it with one 45° step in a `script run` (every UpVector.Y = 1; the pivot and the head don't move), then `PivotTo(base)` back.

```lua
-- Make a model's pivot yaw-only without moving any part. With a PrimaryPart, the stored
-- WorldPivot is ignored and goes stale, so set PivotOffset AND WorldPivot.
local function flattenPivot(model: Model, tag: string)
	local pivot = model:GetPivot()
	local look = Vector3.new(pivot.LookVector.X, 0, pivot.LookVector.Z)
	if look.Magnitude < 1e-3 then
		look = Vector3.new(pivot.UpVector.X, 0, pivot.UpVector.Z)
	end
	local newPivot = CFrame.lookAt(pivot.Position, pivot.Position + look.Unit)
	local saved: { [BasePart]: CFrame } = {}
	for _, d in model:GetDescendants() do
		if d:IsA("BasePart") then
			saved[d] = d.CFrame
		end
	end
	model:SetAttribute("OrigPivot_" .. tag, pivot)
	local prim = model.PrimaryPart
	if prim then
		prim:SetAttribute("OrigPivotOffset_" .. tag, prim.PivotOffset)
		prim.PivotOffset = prim.CFrame:ToObjectSpace(newPivot)
	end
	model.WorldPivot = newPivot
	for part, cf in saved do
		assert(part.CFrame == cf, part:GetFullName() .. " moved")
	end
end
```
