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
