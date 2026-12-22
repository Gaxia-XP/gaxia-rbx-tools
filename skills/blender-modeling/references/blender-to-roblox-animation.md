# Blender to Roblox animation (jointed rigs)

Load when a rig made of parts and joints (an R15 character, or a creature or machine joined by Motor6Ds) should be keyed in Blender, for its splines, Graph Editor and Cycles loops, and then played in Roblox as a KeyframeSequence. It runs end to end through the tools, with no manual import.

## Pick the route

| Rig | Route |
|---|---|
| Parts joined by `Motor6D` or `AnimationConstraint` (R15, custom part rigs) | this file: joint Empties in Blender → sampled poses → `animation create` |
| One skinned mesh with bones | `blender_animation armature` + FBX (`blender-animation.md`); the user imports it by hand |
| Quick poses, a simple emote, a door | `animation create` straight away (the `animation` skill) |

## What the tools do now

This pipeline came from our older `blender-roblox-animation` skill (proven 2026-10-22: 3 creature clips on a 7-part custom rig and 18 R15 clips, all published and checked on rigs). Several of its scripts are replaced by gaxia-rbx-tools tools:

| Old step | Now |
|---|---|
| A local HTTP bridge plus `HttpService` to move files | Text through the tools: `script run` returns the rig JSON, `blender_python` returns the keyframes as `result` |
| Loading the helper file with a file read inside Blender | Not allowed by `blender_python` (no `open`, no `exec`): paste the script's text into each call |
| A Luau script that built the KeyframeSequence | `animation create` (pose tree from the rig's joints, per-key easing, loop check, saved under `ServerStorage.RBX_ANIMSAVES`) |
| Publishing with `AssetService:CreateAssetAsync` | `animation publish` (Open Cloud; Studio's publish dialog without keys) |

## Files

All in `scripts/blender-to-roblox-animation/` under this skill's base directory.

- `rig_export.luau`: code for `script run`. Returns the rig as a JSON string: each part's Size and CFrame relative to the root part, and each joint's Part0, Part1, C0, C1. Handles Motor6D and AnimationConstraint joints.
- `rig_build.py`: one `blender_python` call. Builds an Empty per joint (`<prefix>J_<Part1>`) in the collection `<prefix>Rig`, and hangs your meshes or stand-in boxes on them.
- `rig_keys.py`: the keying and sampling helpers (`key`, `loop_keys`, `clear`, `finish`, `sample`). One `blender_python` call per clip, with the clip's code after the CALL line.

Both Python files pass `blender_python`'s check. Names don't survive between calls, so each call sends the whole file.

## Steps

1. **Connections.** `blender_scene status` shows `addonConnected: true`, or `headless` `stopped`, `starting` or `running` (then just send the first command; stop only when no add-on is connected and `headless` is `off` or `failed`); `studio list` shows the right place.
2. **Rig in Studio.** Use the game's rig, or make one: `animation rig kind=R15 position=[0, 200, 0]` (a free spot), or `kind=custom` with pivots on the hinges. A rig from `CreateHumanoidModelFromDescription` in Edit mode has no joints, so don't use one. `animation joints rig=<path>` lists the pose names.
3. **Export.** Set `RIG_NAME` and `ROOT_NAME` in `rig_export.luau` (the root is `HumanoidRootPart` on R15), with the rig at rest, and `script run` it. Pass: the JSON lists one motor per joint that `animation joints` shows.
4. **Build in Blender.** In `rig_build.py`'s CALL section, paste the JSON into `RIG_JSON` and set `prefix`, `base` (the Blender position of the root part's center) and either `meshes={PartName: object name}` or `boxes=True`. Keep the rig in its own collection and leave other objects in the file alone. Pass: a `blender_view render` shows each `J_` Empty on its mesh's joint.
5. **Key.** In a `rig_keys.py` call: `clear(prefix)`, then `key(...)` and `loop_keys(...)`, then `finish(prefix, cyclic=<looped>)` (Bezier, auto-clamped handles, Cycles on every curve for loops). One clip per call; `clear` wipes the last one.
6. **Look in Blender first.** Set a frame (`bpy.context.scene.frame_set(n)`), then `blender_view render view=left ortho=true names=[...]`. 4–6 frames per clip catch a wrong sign long before Studio does.
7. **Sample.** End the clip's call with `result = sample(prefix, name, start, end, loop=..., priority=...)`. A fractional end works: 0.45 s at 30 fps ends at frame 13.5. Pass: the result has one keyframe per frame plus the end.
8. **Build in Studio.** `animation create rig=<rig path> name=<name> keyframes=<result.keyframes> looped=<result.looped> priority=<result.priority>`. Every key is Linear, so Blender's curves arrive as they were. Warnings about rotations above 170° are normal for sampled turns (the angles are an exact decomposition); a loop warning is not, it means the clip's ends differ.
9. **Preview.** `animation preview rig=<rig> animation=<path> time=<t>`, `view camera preset=left|right|front target=<rig>`, `view screenshot` at a few times; `animation stop` restores the rest pose.
10. **Publish, after the user's OK.** `animation publish animation=<path>`. For a group's game set `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group` with the group's id as `ROBLOX_OPEN_CLOUD_CREATOR_ID`, then `asset info` the new id: the creator must be the group, since a user-owned animation won't play in a group's game. Without Open Cloud keys, Studio's dialog opens and the user finishes it. Our 2026-10-22 run published group-owned clips from `script run` with `AssetService:CreateAssetAsync(sequence, Enum.AssetType.Animation, {Name, Description, CreatorId = <group id>, CreatorType = Enum.AssetCreatorType.Group})`, which returned success and the id; use that only when the user asks, probe once, and report a permission error as it is.
11. **Clean up.** Remove the stand-in rig if you made one, save the Blender work where the user wants it (`blender_scene save`), and leave `RBX_ANIMSAVES` in place.

## Axes (exact)

A Roblox mesh import turns a model 180° about the vertical: Blender −Y is the Roblox front (−Z), Blender +X is Roblox −X, Blender Z is Roblox Y.

```
M = [[-1,0,0],[0,0,1],[0,1,0]]        M = M^T = M^-1, det +1
v_blender = M v_roblox                R_blender = M R_roblox M        (4x4: C = M padded)
Transform_roblox = C (L_rest^-1 L_now) C      L = the joint Empty's matrix_local (parent inverse = I)
CFrame.Angles(a, b, c) = Rx(a) Ry(b) Rz(c) = Blender Euler 'YZX' with rotation_euler = (-a, c, b)
CFrame.fromOrientation(x, y, z) = Ry(y) Rx(x) Rz(z) = mathutils to_euler('ZXY')
```

- The joint frame is F = Part0.CFrame · C0; the part sits at F · C1⁻¹. Motor6D and AnimationConstraint both place Part1 = Part0 · C0 · Transform · C1⁻¹, and a `Pose.CFrame` is that Transform.
- `key()` takes `r` the CFrame.Angles way; `animation create` reads `rotation` the fromOrientation way. They match only when one axis is non-zero, so key with `key()` and let `sample()` convert.
- When a joint's rest rotation is the identity (the default R15 and simple part rigs), `key()` writes the Euler values directly, so turns past 180° keep their direction; otherwise it keys `matrix_basis = rest · T`.

## Joint signs (checked in renders)

- **R15**: +X swings a hanging limb forward; −X bends the knee; +X bends the elbow; +Z raises the right arm to the side (−Z the left); with the right arm out sideways, forearm +Z curls it up; +X on LowerTorso or UpperTorso leans back; −X on Head looks down; +Y turns left. The same table, with joint limits, is in the `animation` skill §3.
- **A quadruped part rig** (Root → Body → Head, four Legs, Tail): leg +X puts the hoof forward, Body +X lifts the nose, Head −X lowers it, Tail −X lifts the tail up and back (+X tucks it under the belly). The brief we had said the opposite for the tail; the render decided.

## Keying

A cycle from our creature run, after `rig_keys.py` (the full gallop keyed every leg and the body the same way):

```python
clear("B_")
N = 21  # 0.7 s at 30 fps
for leg, phase, swing in (("LegBL", 0.0, 30), ("LegBR", 0.08, 30), ("LegFL", 0.42, 36), ("LegFR", 0.52, 36)):
    loop_keys("B_", leg, N,
              rx=[(phase, swing), (phase + 0.2, 0.05 * swing), (phase + 0.4, -swing),
                  (phase + 0.6, -0.35 * swing), (phase + 0.8, 0.65 * swing)],
              py=[(phase, 0), (phase + 0.4, 0), (phase + 0.68, 0.3)])
loop_keys("B_", "Tail", N, rx=[(0.05, -42), (0.55, -24)], rz=[(0.25, 9), (0.75, -9)])
finish("B_", cyclic=True)
result = sample("B_", "BullRun", 0, N, loop=True, priority="Movement")
```

- **Root motion**: never key the root part (HumanoidRootPart or the custom root). Lower or raise LowerTorso (or the body part under the root) instead.
- **Spins**: after a full turn, key the next poses with the turn added (−25° becomes 335°), or the curve unwinds backward. To spin about a point c in the joint frame, key `p = c − R·c` with the rotation R on every frame.
- **Game code that already turns a joint** (a controller that spins the root joint's C0 for a flip): the clip then holds only the tuck, never a second spin. Read the controller's durations first.
- **Size**: every frame at 30 fps is about 90 keyframes for 15 joints over 3 s, which Studio and the upload take fine. For long clips, `sample(..., step=2)` halves the text and keeps 15 samples a second.
- Timing, easing and the principles are in the `animation` skill §4; this file only moves the keys.

## Gotchas

1. `scene.frame_set` takes a whole frame plus `subframe`; `sample()` handles fractional frames.
2. Blender 4.4 and later keep curves in layered actions (`action.layers[].strips[].channelbag(slot)`); `rig_keys.py`'s `fcurves()` reads both kinds.
3. Studio's current R15 rigs join parts with `AnimationConstraint`, not `Motor6D`; the exporter reads both.
4. A rig exported mid-animation bakes that pose into the rest. Run `animation stop` first.
5. Use `view camera preset=… target=…` for preview shots; it frames the rig every time.
6. If Studio reconnects, its id can change: on `UNKNOWN_TARGET`, `studio list`, attach the window with the same place name, and check the state before going on.

## Checked

- 2026-11-24, headless Blender 5.0 and 5.2, each script run the way `blender_python` runs it (fresh names, preset modules) and passed through the add-on's own code check: the default R15 rig and a custom rig with turned joint frames built; `key()` values came back from `sample()` as `fromOrientation` angles that rebuild the same rotation; a 0 → 359° turn kept its direction; poses matched the old skill's sampler.
- 2026-12-22, Studio: `animation create` fed with sampled keys (`step=2`) built and previewed right on two R6 rigs. The keyframes have to be pasted into the call, so for several clips on R6 rigs in a Rojo project use `animation/references/scripted-r6-clips.md`.
- Not yet run in Studio: `animation publish` with `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group`. Check it on the first real job and record the result here.
