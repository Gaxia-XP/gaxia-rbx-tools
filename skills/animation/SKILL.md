---
name: animation
description: Roblox animation from rig to runtime. Rigging characters (R15/R6), custom part rigs, and skinned meshes; posing with the R15 axis rules; timing, easing, and the animation principles that make motion smooth and fit the context; previewing in Edit mode; publishing; and scripts that play animations and sync sounds, VFX, and gameplay to keyframe markers. Use for any animation work; the roblox-animator agent preloads it.
user-invocable: false
---

# Animation

An animation is done when its key poses read clearly from the front and side, it moves with weight and easing that fit the game, loops without a pop (if looped), and its markers drive the sounds, effects, and gameplay it's synced to.

## 1. Plan before keying

Write down, and agree with the user when the request is open-ended:
- **Action and context**: what happens, who does it (a heavy knight, a bouncy cartoon cat), the game's tone (realistic ↔ cartoony).
- **Length and loop**: e.g. walk 0.9 s looped, sword slash 0.6 s once.
- **Key poses** (3–6): the storytelling poses. Pose references help: `design fetch` a few pose images, or `design sketch` stick-figure silhouettes.
- **Markers**: the moments other systems need (`Footstep`, `Hit`, `Release`, `Whoosh`).
- **Priority**: Idle < Movement < Action < Action2–4 < Core. Idles are Idle, walk/run Movement, attacks/emotes Action.

## 2. Rig

| Subject | How |
|---|---|
| Player-like character | `animation rig kind=R15` (or `R6`) builds a character standing at `position`; `user_id` uses that avatar. The result's `tree` lists the pose names. |
| Doors, turrets, machines, creatures made of parts | `animation rig kind=custom root=<anchored base part> joints=[{part0, part1, pivot: [x,y,z]}]`. Put `pivot` on the hinge (a door's hinge edge, a knee, a turret's base). It removes welds between each pair and unanchors everything but the root; a `warning` lists parts not connected to the root. |
| Skinned mesh (one deforming mesh) | In Blender: `blender_animation armature template=r15` (or `bones`), then `bind`, check `bones_without_weights`, animate with `keyframe`, export FBX with `animation: true`. The mesh comes in through Studio's 3D Importer (a manual step for the user) or, with Open Cloud keys and the user's OK, `asset upload` of the `.fbx` (a Model), then `asset insert`: on 2026-12-26 an FBX uploaded that way kept its skin, 64 bones, texture, size and direction. Animations inside an uploaded FBX are untried: those clips went up as separate `.rbxm` KeyframeSequences. |
| Player-like character keyed in Blender (better curves, IK and constraints) | `blender_animation armature template=r15` (bone names = the R15 part names), key it, export FBX with `animation: true`. The user imports it on the rig with the Animation Editor's ⋯ → Import → From FBX Animation (a manual step). Keys arrive baked on every frame, so finish the easing in Blender; then `animation publish`. |
| Part rig keyed in Blender (splines, Cycles), no manual import | Export the rig's joints with `script run`, key it in Blender, sample to keyframes, then `animation create`: the blender-modeling skill's `references/blender-to-roblox-animation.md`. |
| 2D character inside a GUI (ImageLabels) | No Roblox rig: the `animation-2d` skill and its kit `rig-2d`. |
| R6 character, whole clips from scratch, files in a Rojo project | Motion as code in headless Blender, `.rbxmx` clips through `script sync`: `references/scripted-r6-clips.md` (planted feet, walks matched to speed, held props, death poses that stay down, side-by-side checks). |

Moving obstacles and platforms that players touch are code (TweenService or constraints), not animations: an animation moves the look, and the server must own the collision and the timing.

`animation joints rig=…` prints the tree any time. Pose names are the moving part's name (the child part of a Motor6D or AnimationConstraint), or the bone name.

Characters built by Studio today (`kind=R15`) are joined by `AnimationConstraint`s instead of `Motor6D`s. Animations play the same way. Scripts that pose joints directly, such as a look-at head, must set `AnimationConstraint.Transform` on those rigs, and `Motor6D.Transform` on older rigs and custom rigs.

## 3. Posing (R15 rest pose)

Rotations are `[x, y, z]` degrees in each joint's frame; `[0,0,0]` is the rest pose. Characters face −Z.

| Want | Rotation |
|---|---|
| Swing a hanging arm or leg forward | `+X` on UpperArm / UpperLeg (negative = backward) |
| Bend the elbow | `+X` on LowerArm |
| Bend the knee | `−X` on LowerLeg |
| Raise the right arm out to the side | `+Z` on RightUpperArm (left arm: `−Z`) |
| Turn head or torso left | `+Y` (right: `−Y`) |
| Look up / down | `+X` / `−X` on Head |
| Lean the upper body forward | `−X` on UpperTorso (or LowerTorso for the whole body) |
| Lower the body (crouch, footstep bob) | `position [0, −0.2, 0]` on LowerTorso |

Keep joints inside human limits (elbow 0–150°, knee 0 to −150°, neck ±60°). A warning appears for rotations above 170°: that's usually a degrees/radians mix-up.

Raised arms:
- R15 arms turn at the torso's edge, in Studio and in games alike.
- A side raise past about 125° (Z) swings the arm over the head and pinches it. For a raise out to the side, stay at 100–125° of Z.
- For arms all the way up, twist the raised arm half a turn so it sits outside the shoulder, as the catalog emote Celebrate does. This reads the most natural.
  - RightUpperArm `[4, 148, 176]` with `position [-0.02, 0.12, 0]`; LeftUpperArm `[3, -144, -174]` with `position [0.02, 0.12, 0]`.
  - Elbows `[35, ±5, ±11]`.
  - UpperTorso `[11, 0, -3]` (leaning back).
  - Head `[15, 0, 0]`.
- A cleaner alternative is a forward raise: `[170, 0, 15]` (left `[170, 0, -15]`), a 20° elbow bend, the chest back 8° and the head up 15°. It forms a V with no head contact.
- Past level, `create` lifts the shoulder by itself, up to 0.2 studs at 150°, as pro emotes do. A pose that sets its own `position` on the upper arm keeps that position.

## 4. Timing, easing, and the principles

`animation create` keyframes: `[{time, poses: {Part: {rotation, position}}, easing, direction}]`. A pose's easing shapes its move **to the next keyframe**. Default: `CubicV2` + `InOut` (smooth start and stop).

| Easing | Use |
|---|---|
| CubicV2 InOut (default) | most body motion |
| CubicV2 Out | fast starts that settle: strikes, recoils, landings |
| CubicV2 In | builds that end abruptly: wind-ups, falls |
| Linear | constant mechanical motion: spinning wheels, conveyor loops |
| Constant | snap/hold (stepped, stop-motion looks) |
| Elastic / Bounce | cartoony springs and landings |

Principles, and how to key them:
- **Anticipation**: a small opposite move before the main one (crouch before a jump, pull back before a punch), 0.1–0.3 s.
- **Follow-through and overlap**: children lag their parents. Key the hand or head 0.03–0.07 s after the arm or torso, and let them overshoot slightly, then settle.
- **Arcs**: limbs travel on curves. Add a breakdown key between two poses that pushes the path out of a straight line.
- **Slow in / slow out**: easing does most of it; for weight, spend more time near the extremes.
- **Holds**: repeat a pose for 0.1–0.2 s (two identical keys) so it reads; add a tiny drift so it doesn't freeze.
- **Weight**: heavy = longer anticipation, faster impact, longer recovery. Light = quick and bouncy.
- **Context**: cartoon games exaggerate (bigger angles, squash via crouch, Elastic landings); realistic games keep angles modest and add secondary motion.
- **Squash and wobble with no rig** (a prop that lands, a pickup, a jelly): code, not keyframes. `Gaxia.Spring.Bouncy(0, 3, 0.25)` on the client: `Impulse` on the hit, `Update(dt)` every frame, and scale by the value (example in `gaxia-packages/playbooks/game/dash-and-cartoon-effects.md`). `Spring.new` never overshoots. A Gaxia older than bundle `1.0.0+2c57923` has no `Bouncy`: tween with `Elastic`.

Starting points (seconds at 1× speed, WalkSpeed 16):

| Action | Length | Keys |
|---|---|---|
| Idle | 2–4, looped | breathe: UpperTorso ±2° X, arms ±3°, head drift; last key = first |
| Walk | 0.8–1.0, looped | 0 contact L, 0.25 passing, 0.5 contact R, 0.75 passing, 1.0 = 0. Hips ±25°, knees −20…−40° on passing, arms counter-swing ±20°, body bob −0.1 at contacts |
| Run | 0.5–0.6, looped | hips ±45°, arms ±40° bent 60°, torso −10° X lean, bigger bob |
| Jump | 0.6–0.9 | crouch 0.12, launch 0.08, apex hold, land squash 0.1, recover 0.2 |
| Melee attack | 0.5–0.8 | wind-up 0.2–0.3 (In), strike 0.08–0.12 (Out), hold 0.05, recover 0.3 (InOut); `Hit` marker at the strike's end |
| Wave / emote | 1.5–2.5 | raise 0.3, 2–3 waves of ±20° at 0.25 each, lower 0.3 |
| Door / lid | 0.5–0.8 | one move, Out easing, small overshoot + settle |

Set `looped: true` for cycles; the tool warns when the last keyframe doesn't match the first (the loop would pop).

**Faces.** A dynamic head (it has a `FaceControls` child) is animated inside the KeyframeSequence:
- Under the keyframe's Head pose, add a `Folder` named `FaceControls` holding `NumberPose`s named after its properties.
- A smile is `LeftLipCornerPuller`/`RightLipCornerPuller` 0.9 with `LeftCheekRaiser`/`RightCheekRaiser` 0.45. Add `JawDrop` 0.35 for an open grin.
- `create` doesn't write these, so add them with a `script run` after `create`.
- Never put a face `Decal` on a dynamic head: the two faces overlap.

**Planted feet.** When the pelvis sways, bounces or twists, rotating the legs by hand makes the feet slide. Solve the legs from the pelvis pose instead, so each ankle stays on its spot on the floor.

For each leg, write `v` = the ankle target minus the hip, in the LowerTorso's frame. Let `L1` = hip→knee and `L2` = knee→ankle. Then:
- `a = atan2(v.X, -v.Y)`, then `v2 = Rz(-a)·v`.
- Knee bend `k = π - acos((L1² + L2² - |v2|²) / (2·L1·L2))`.
- `θ = atan2(-v2.Z, -v2.Y) + atan2(L2·sin k, L1 + L2·cos k)`.
- UpperLeg = `Rz(a)·Rx(θ)`; LowerLeg = `Rx(-k)`; Foot = `(pelvisRotation·UpperLeg·LowerLeg)⁻¹` (flat and square).

Keep the pelvis low enough that `|v| < L1 + L2`: a wider stance needs the pelvis lower. Stand the feet slightly apart for dances: about 0.2 studs further out on each side.

**Fluid loops (dances, idles).** Poses keyed every beat with CubicV2 ease to a stop on each key, so the body moves like a robot. For a smooth loop:
- Drive each joint with a continuous curve instead: a bounce `0.5 + 0.5·cos(2π·t/beat)` and a sway `cos(2π·t/(2·beat))`.
- Lag each child behind its parent: pelvis 0, chest +0.06 s, arms +0.08, head +0.1, forearms +0.13, hands +0.18.
- Blend the big moves (arms up, a dip) with smoothstep weights.
- Sample every 1/30 s from a `script run` into Linear keys (the IK above fits in the same loop).
- The length must be a whole number of sway periods, so the loop closes.
- To blend into a pose rotated near 180° away, a plain `Lerp` can flip sides from frame to frame. Travel a fixed path and fade the moving part out as a small offset: `W:Lerp(up, u) * CFrame.new():Lerp(W:Inverse() * groove, 1 - u)`.
- Check it by sampling hand and head positions at 60 Hz. A spike in their second difference far above the 90th percentile is a pop.

## 5. Author and check

1. **Block**: key poses only, `easing: "Constant"`. For each key time: `animation preview rig=… animation=… time=t`, `view camera preset=front target=<rig>`, `view screenshot`; also check `right` for depth. Fix poses until each reads on its own.
2. **Spline**: switch to smooth easing, add breakdowns and overlap.
3. **Watch**: `animation preview play_seconds=<length>`; screenshot at a few `time`s through the motion to confirm arcs.
4. **Generated keys** (from a script or an offline generator): the generator's own preview shares its sign assumptions, so check the real rig.
   - In a `script run`: `KeyframeSequenceProvider:RegisterKeyframeSequence(ks)`, then `animator:LoadAnimation(anim)` and `track:Play(0, 1, 0)`.
   - For each sample, set `track.TimePosition = t`, call `animator:StepAnimations(0)`, and read `hrp.CFrame:ToObjectSpace(part.CFrame)` for every part.
   - A match with the generator's FK within about 0.001 stud means the signs, the rig and the sequence agree.
   - After publishing, run the same read on the `rbxassetid://` id.
5. `animation stop` restores the rest pose. `animation info` confirms times, markers, loop, priority.
6. **Publish**: `animation publish animation=<KeyframeSequence>` uploads through Open Cloud and returns `rbxassetid://…`. Without keys it opens Studio's publish dialog; ask the user for the id when they finish.
   - The clip belongs to the group that owns the open place, else to the configured creator; `owner` in the result says which. A clip owned by someone other than the game's owner won't play there.

Saved sequences live in `ServerStorage.RBX_ANIMSAVES.<rig>`, where Studio's Animation Editor opens them for hand-polishing.

## 6. Play and sync at runtime

Markers fire on whichever machine evaluates the animation. Play character animations on the client that owns the character (they replicate), NPC animations on the server. Do cosmetic reactions (sound, VFX) in a LocalScript; do gameplay (damage) on the server and validate it.

```luau
--!strict
-- ============================================================
-- SwordAnimations (LocalScript)
-- Location : StarterPlayer/StarterCharacterScripts/SwordAnimations
-- Purpose  : Plays the sword slash; its markers fire the whoosh sound, the hit
--            effect, and the attack request.
-- Cost     : everything is created once per character; a swing allocates nothing.
-- ============================================================

const ReplicatedStorage = game:GetService("ReplicatedStorage")
const ContentProvider = game:GetService("ContentProvider")

const VOICES = 3 -- whooshes that can overlap during fast swings

const character = script.Parent :: Model
const humanoid = character:WaitForChild("Humanoid") :: Humanoid
const animator = humanoid:WaitForChild("Animator") :: Animator
const hand = character:WaitForChild("RightHand") :: BasePart
const attackEvent = ReplicatedStorage.Events.MeleeAttack :: RemoteEvent

const slash = Instance.new("Animation")
slash.AnimationId = "rbxassetid://<published id>"
ContentProvider:PreloadAsync({ slash }) -- no hitch on the first swing
const track = animator:LoadAnimation(slash)
track.Priority = Enum.AnimationPriority.Action

-- Sounds: a few clones made once and used in turn, so fast swings overlap.
const whooshTemplate = ReplicatedStorage.Sounds.SwordWhoosh :: Sound
const whooshes: { Sound } = table.create(VOICES)
for i = 1, VOICES do
	const sound = whooshTemplate:Clone()
	sound.Parent = hand
	whooshes[i] = sound
end
local nextWhoosh = 1

-- Hit effect: cloned onto the hand once; each hit only emits.
const hitFx = (ReplicatedStorage.VFX.Hit :: Attachment):Clone()
hitFx.Parent = hand
const emitters: { ParticleEmitter } = {}
for _, child in hitFx:GetChildren() do
	if child:IsA("ParticleEmitter") then
		child.Enabled = false
		emitters[#emitters + 1] = child
	end
end

track:GetMarkerReachedSignal("Whoosh"):Connect(function()
	const sound = whooshes[nextWhoosh]
	nextWhoosh = nextWhoosh % VOICES + 1
	sound.PlaybackSpeed = 0.95 + math.random() * 0.1 -- small variation
	sound:Play()
end)

track:GetMarkerReachedSignal("Hit"):Connect(function()
	for _, emitter in emitters do
		emitter:Emit(emitter:GetAttribute("EmitCount") :: number? or 10)
	end
	attackEvent:FireServer() -- damage starts at the contact; the server checks range and cooldown first
end)
```

- Attacks: damage never starts before the `Hit` (melee) or before the shot sent at `Release` has flown to its target. Against cheaters, let the server time the marker itself, and then send the request when the swing starts (next to `track:Play()`), not in the `Hit` handler, or the wind-up is waited twice: `audio-vfx/references/projectile-hits.md` parts 1 and 3.
- Footsteps: markers `Footstep` with value `Left`/`Right` in the walk/run cycles; play a footstep sound at that foot and emit a `dust` puff.
- Match speed to movement: `track:AdjustSpeed(humanoid.WalkSpeed / 16)` for walk/run cycles.
- Fade between animations: `track:Play(0.1–0.2)`; stop with `track:Stop(0.15)`.
- Replacing default walk/run/idle: copy the `Animate` LocalScript from a play-test character into `StarterPlayer.StarterCharacterScripts` and swap its animation ids.

## 7. Done checklist

- [ ] Key poses read from the front and side (screenshots taken).
- [ ] Timing and easing fit the context; overlap on hands/head; no linear body motion unless mechanical.
- [ ] Loops return to the first pose; priority set.
- [ ] Markers exist for every synced sound, effect, and gameplay moment.
- [ ] Published id (or the user's) wired in a script; synced effects tested with `playtest run` or a watched playtest.
