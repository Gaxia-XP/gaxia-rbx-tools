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
