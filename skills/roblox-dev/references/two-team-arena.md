# Two-team arenas: same view from both sides

From Cooking Battle (2026-10-17). Two kitchens face each other across a shared belt. Each team's camera looks from its own side. The owner's rule: **every player sees the same layout**, with both judges on the left, both sinks on the right and the opponent across the table.

## 1. The layout must be point-symmetric
- Each team's camera is turned 180° from the other team's. A **reflected** (mirror) kitchen therefore shows its judge on the right for the second team. The second half must be the first one **rotated 180° about the arena centre**.
- To move each model onto its twin's spot, using `cx, cz` = the arena centre (the floor part's position):

```lua
local T = CFrame.new(cx, 0, cz) * CFrame.Angles(0, math.pi, 0) * CFrame.new(-cx, 0, -cz)
-- twin = the matching model on the first team's side
local newPivot = T * twin:GetBoundingBox() * own:GetBoundingBox():Inverse() * own:GetPivot()
own:PivotTo(newPivot)
```

- **Check the facing of each model afterwards.** PrimaryPart conventions differ between models: Customer-Blue's PrimaryPart faced the opposite way from the Red Judge's, so it needed an extra 180° spin. Compare the look vectors, not just the positions.
- Turn the edge walls too, rename the ones whose side changed, and log the old and new positions in the project's studio-changes doc so the change can be undone.
- Unit-test the turn: `want = Vector3.new(2*cx - p.X, p.Y, 2*cz - p.Z)` for every station pair.

## 2. The camera rig follows the team
- Each team has its own rig (`workspace.Cameras.<Team>.SoulCam`). Re-pick it on `player:GetPropertyChangedSignal("Team")`, not just once at start. A test that switched to Blue was otherwise run with Red's camera, and the owner caught it.
- Any axis sign that depends on the side (Red looks −z, Blue +z) is set in the same function.

## 3. The opponent's half is mirrored on each client
Even with a point-symmetric map, the **opponent's** kitchen still has its judge on your right. A shared world can't fix that, so each client draws the opponent's half mirrored left to right. This is visual only: the server, physics and prompts keep the real places.

- **Hide the originals** with `LocalTransparencyModifier = 1` on their BaseParts and Decals. This is client-local and doesn't fight server writes to Transparency.
- **Draw client-only clones** in `Workspace.OpponentMirror`, anchored, with CanCollide, CanQuery and CanTouch off. Strip scripts, joints, constraints, prompts, ClickDetectors, LayerCollectors and Sounds. On a copied Humanoid, set EvaluateStateMachine, RequiresNeck and BreakJointsOnDeath to false.
- **The mirror transform** across the plane x = cx keeps a proper rotation, so text stays readable:

```lua
local function Mirror(cf, cx)
	local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = cf:GetComponents()
	return CFrame.new(2 * cx - x, y, z, r00, -r01, -r02, -r10, r11, r12, -r20, r21, r22)
end
```

- **Pair each original with its copy** by setting a temporary attribute (an index) on every original BasePart and Decal before `Clone()`, then reading it back on the copy and clearing it on both.
- **Sync every RenderStepped**: the CFrame (only when it changed), Transparency, and decal Transparency.
- **GUIs follow the copy**: re-point each original SurfaceGui or BillboardGui `Adornee` at the copy of its part, so progress rings and screens show at the mirror image. Restore the Adornee when the entry goes away.
- **Rebuild a copy** on `DescendantAdded`/`DescendantRemoving` of shape-affecting instances (BasePart, Model, Decal, SpecialMesh, Clothing, Accessory, SurfaceAppearance, BodyColors). Items placed on or taken off a station land in the copy this way. Unhide originals that left the root.
- **Reconcile** what should be mirrored (opponent stations plus opponent characters) every 0.25 s and on Team change.
- **Opponent characters** are mirrored too. Set the original Humanoid's `DisplayDistanceType` to None so the name shows only over the copy.
- **Caveat**: anything shared between the halves (the belt) isn't mirrored, so an opponent grabbing from the belt appears at the mirrored spot. The owner accepted this.
- Every map using this needs the point symmetry from section 1.

## 4. Testing it
- A server test plus a client probe (`RemoteEvent`) reporting the copies, hidden/visible counts per station, an item's copy and its ring Adornee, the camera look vector, and `WorldToViewportPoint` screen x for the own and copied judge and sink.
- **Screen-side checks**: put the player in the middle of its own kitchen (anchor the HumanoidRootPart), then check both judges are at x < 0.5 and both sinks at x > 0.5. Use `v.Z > 0` (in front of the camera) instead of the on-screen flag: the far kitchen can sit above the top edge of the frame.
- Repeat after switching teams, and check the camera's look sign changed.
