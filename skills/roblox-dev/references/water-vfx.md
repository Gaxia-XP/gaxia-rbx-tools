# Water that looks alive: Beams, flows and spouts

## What water is made of
- Humanoids swim only in **Terrain water**. Use Terrain water for swim sections and nothing else. All other water is visual: Parts, tinted meshes and Beams.
- A reference waterfall is a Model with:
  - two invisible parts, `Source` (top) and `Plunge` (bottom), each with Attachments;
  - Beams `Main`, `Sub`, `Line` and `Line2` with Wrap/Static textures, TextureSpeed 0.4–1, width 16, CurveSize0 7.5 / CurveSize1 −2.5, 11 segments, layered with ZOffset;
  - emitters: `Mist`, `Specs` and `Smoke`/`Flip` at the source.
  No script is needed.
- VFX hygiene:
  - one-shot templates are Attachments with emitters disabled, fired with `:Emit(n)`;
  - keep the scene under ~300 live particles;
  - pick sounds from verified creators and reject brand-name assets.

## Scrolling Beams, no scripts
- Moving water is a stack of `Beam`s with `TextureMode = Wrap` and `TextureSpeed > 0`.
- Beams animate on their own: no `RunService` loop and no `Texture.OffsetStudsV` script.
- The texture scrolls from `Attachment0` to `Attachment1`, so put A0 upstream.
- Reuse an existing, approved waterfall in the place as the texture and colour source:
  - clone its `Main`/`Line`/`Line2` beams;
  - skip the `Sub` beams on flat surfaces, because they are static shading for a vertical fall.

## Beam orientation
- With `FaceCamera = false`, the ribbon width runs along `tangent × Attachment.Axis` (the attachment's X axis). So the Axis is roughly the ribbon's normal.
- **Flat ribbon on a horizontal surface**: give both attachments Axis = up.
  - `att.WorldCFrame = CFrame.fromMatrix(pos, Vector3.yAxis, Vector3.zAxis)` (X axis up, Y axis = width side).
  - Set `CurveSize0/1 = 0`.
- **Vertical fall**: copy the source waterfall's attachment rotations, e.g. Axis (−0.707, 0.707, 0) at the top and Axis up at the plunge.
  - `CurveSize0` pushes the arc outward along A0's Axis; `CurveSize1` bends the end.
- **A hose or cable that hangs in a U** (horror-game 2026-10-31): the curve's control points are A0 + A0.Axis × CurveSize0 and A1 − A1.Axis × CurveSize1, so with both axes down the far end bends up and the hose reads as a stick. Use Attachment0.Axis (0, −1, 0) and Attachment1.Axis (0, 1, 0). The lowest point ≈ (y0 + 3(y0 − c0) + 3(y1 − c1) + y1) / 8; CurveSize 4.8 / 3.0 from a header ~6.6 studs up hung the loop ~0.5 studs above the ground. Width 0.14, FaceCamera, Segments 16–20.

## Scaling a waterfall to a smaller one
Factor `k = newWidth / oldWidth`:
- Beam `Width0/1 ×k`, `TextureLength ×k` (keeps the texture aspect), `ZOffset ×k`.
- Curves set by eye for the new drop, e.g. 1.4 / −0.4 for a 4.7-stud drop.
- ParticleEmitter `Size` keypoints and envelopes ×k, `Speed ×k`, `Acceleration ×k`, `Rate ×~0.45`. Emission-box part sizes ×k (min 0.2).
- Drop big ambient emitters (the source Mist cloud) at small scale.

## Placing the flow on a mesh channel
- Measure the real water surface with raycasts first. CanQuery-false parts are invisible to rays, so set `CanQuery = true` temporarily and use an `Include` filter on the part.
- Sample across Z to find the channel's inner width (water height vs bank height). Sample along X to find the surface heights.
- Run the beam line ~0.07–0.1 studs above the highest water sample and below the bank lip. Width = inner channel width.
- Where the flow leaves the channel, add a spout (a scaled waterfall) whose plunge sits on the receiving water surface.

## Keep linked effects consistent
- When a water surface moves, move its waterfall's `Plunge` part (mist/specs emitters and the beam end attachment) to the new surface. Otherwise the mist renders under the water.
- Move small decor (lily pads, reeds) out of a new plunge point instead of letting the fall hit them.
- Make every effect part Anchored, Transparency 1, with CanCollide, CanQuery, CanTouch and CastShadow all false. Group them in a named Model next to the feature (`TearStreamFlow`, `TearSpout`).

## Verifying
- Screenshots can't show scroll direction. Ask the owner to press Play and confirm the flow direction. If it runs backwards, negate `TextureSpeed` or swap A0/A1.

## Shallow wading water (clear, walk-through)
For ponds and streams players walk through (owner 2026-10-23, Free UGC Obby lobby + Spirit Lake):
- Three flat Soft Facet meshes cut from one outline polygon: **bed** (sand, opaque, Caustics Texture, floor + 0.15), **water** (light cyan `#38B6D6`, Transparency 0.5, Glint Texture, floor + 0.75), **foam** band (white, Transparency 0.25–0.5, water + 0.08). All `CanCollide/CanQuery/CanTouch/CastShadow = false`; players keep walking on the old floor collider.
- Flat plane meshes upload with `Size.Y = 0.001`; a `Texture` on the MeshPart's Top face works for them. Clear `TextureID` on the plain ones and colour in Studio.
- Lilies at water + 0.02 (bottom), koi fully under the surface (scale Y ~0.5, centre water − 0.3). Koi swim from a client script on anchored parts (circle attributes CX/CZ/R/Y/Phase/Speed; `CFrame.lookAt(pos, pos + tangent) * yaw180` for GLB uploads).
- Ripples: an invisible flat Part per open-water area with a ripple-ring ParticleEmitter (`VelocityPerpendicular`, `EmissionDirection = Top`, `Speed = 0.01`, Size 0.4→4.5); keep areas off islands and shores.
- Wading splash: see LESSONS 2026-10-23 (polygon test, never CanQuery on the water).
- Flat flow ribbons on a stream: chain Beams along the centre line (A0 upstream), attachments `CFrame.fromMatrix(pos, Vector3.yAxis, Vector3.zAxis)`, `TextureMode = Wrap`, Transparency ~0.8 so the stream doesn't turn milky.
- A waterfall off a floating island's edge: A0 Axis (−0.707, 0.707, 0) at the lip, `CurveSize0 = 8` so the arc clears the island's ledge (check the Bézier at t = 0.25 against the ledge height), A1 Axis up far below, `CurveSize1 = −3`, Transparency → 1 at the end plus a mist emitter so it dissolves into the clouds.

## Swimmable Part water (last-letter, 2026-10-19)
Part water has no swim physics: players fall through it as through air. A client script gives it:
- When the root is inside a `SwimWater` part, a World `VectorForce` (ApplyAtCenterOfMass) of `AssemblyMass × workspace.Gravity` cancels gravity, and `AssemblyLinearVelocity.Y` eases toward `clamp(depth × 4, −12, 12)`.
- Use a stronger drag (12/s) while sinking, or a 10-stud dive (entering at −74 studs/s) hits an 11-deep bed. Allow the jump kick only when v.Y > −6.
- Turn the force off when Health ≤ 0: after BreakJointsOnDeath the whole-body force acts on the HumanoidRootPart alone and launches it.
- The Humanoid stays in Freefall, so play the Animate script's swim tracks at Action priority.
