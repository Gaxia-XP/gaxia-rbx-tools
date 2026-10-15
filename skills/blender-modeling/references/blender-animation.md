# Blender Animation

**Purpose:** Keyframe animation, animation curves, and constraints for character motion.

**Read this BEFORE:** Setting keyframes, editing animation curves, or adding constraints.

> **Roblox route check first.**
> - **R15 character animation in Blender** (the better tools: Graph Editor, IK, constraints): build the rig with `blender_animation armature template=r15` so the bone names match the R15 parts, key it, and export with `blender_export export format=fbx animation=true`. The user imports it on the rig with Studio's Animation Editor: ⋯ → Import → From FBX Animation (a manual step). Keys arrive baked on every frame, so finish the easing here. Key rotations only, except on the root, so the animation fits other body proportions.
> - **In Studio** with the roblox `animation` tool (see the `animation` skill): no manual step, so agents can finish it alone. Good for quick poses, simple emotes and part rigs.
> - **Skinned meshes**: export FBX the same way and import with Studio's 3D Importer (a manual step).
> - Moving obstacles players touch are code, not animation. The EditableMesh route keeps static geometry only.

> **Scripts in this file** run through `blender_python`. `bpy`, `bmesh`, `mathutils`, `math`, and `random` are ready, and imports are limited to Blender and standard math/data modules. Operators run from a timer, so wrap them in `bpy.context.temp_override(...)` as shown in the skill. Blender 5 moved keyframe curves into action layers; the `fcurves(action)` helper in the jump example works on 4.5 and 5.x.

---

## Core Rules

### Rule 1 — Keyframe Fundamentals: Poses at Extremes, Timing via Spacing

**Why:** Animation is an illusion of movement. Keyframes define the "extreme poses" (the high/low points of an action), and the spacing between keyframes sets timing and speed.

| Before ❌ | After ✅ |
|---|---|
| Keyframe every frame → animation looks stiff (stepped) | Keyframe only the extreme poses → smooth interpolation |
| Even spacing everywhere → motion looks flat (linear) | Tight spacing when accelerating, wide when slowing → dynamic |

🚩 **Red flag:** About to keyframe every frame (like stop-motion) → stop and keyframe only the extreme poses.

**Keyframe Workflow:**
1. **Contact** — foot touches the ground (walk cycle)
2. **Passing** — the opposite leg passes (mid-stride)
3. **Extreme up** — foot at its highest
4. **Extreme down** — leg coming down just before contact

**Tools:**
```python
import bpy

arm = bpy.data.objects["CharacterRig"]
bones = arm.pose.bones
bone = bones["Thigh.L"]

# Keyframe at frame 1
bpy.context.scene.frame_set(1)
bone.rotation_euler[0] = 0.0
bone.keyframe_insert(data_path="rotation_euler", frame=1)

# Keyframe at frame 20
bpy.context.scene.frame_set(20)
bone.rotation_euler[0] = 1.57  # 90 degrees
bone.keyframe_insert(data_path="rotation_euler", frame=20)
```

---

### Rule 2 — Animation Curves: Ease In/Out, Not Linear

**Why:** Real-world motion isn't linear. Objects accelerate (ease in) and decelerate (ease out).

**Curve Types:**
- **Linear:** constant speed (only for mechanical motion)
- **Ease In:** accelerates from 0 to full speed
- **Ease Out:** decelerates from full speed to 0
- **Ease In-Out:** accelerate → constant → decelerate (good for organic motion)

| Before ❌ | After ✅ |
|---|---|
| Linear interpolation → robotic motion | Ease In-Out → organic motion |
| Ease Out on a fall → drifts down slowly (wrong physics) | Ease In on a fall → speeds up on the way down (correct physics) |

🚩 **Red flag:** About to use linear interpolation for character animation → stop and use ease in-out.

**Tools:**
```python
import bpy

# Every keyframe of the rig (the fcurves() helper is in the jump example below)
arm = bpy.data.objects["CharacterRig"]

for fcurve in fcurves(arm.animation_data.action):
    for keyframe in fcurve.keyframe_points:
        keyframe.interpolation = 'BEZIER'  # smooth curve
        keyframe.handle_left_type = 'AUTO_CLAMPED'
        keyframe.handle_right_type = 'AUTO_CLAMPED'
```

**Common Easing Patterns:**
- **Jump:** Ease Out (up) → Linear (peak) → Ease In (down)
- **Walk:** Ease In-Out (smooth continuous motion)
- **Impact/Hit:** Linear → sudden stop (no ease out)
- **Anticipation:** Ease Out (windup) → Ease In (action)

---

### Rule 3 — Constraints: Track To, Copy Location, Limit Rotation

**Why:** Constraints let a bone follow a target, limit its range of motion, or copy transforms from another bone, which cuts down on manual keyframing.

**Common Constraints:**

| Constraint | Use Case | Example |
|------------|----------|---------|
| **Track To** | Make a bone face a target | Eyes follow a target, a gun aims at an enemy |
| **Copy Location** | Make a bone move with a target | Left/right hands that must stay symmetrical (mirror copy) |
| **Copy Rotation** | Make a bone rotate with a target | Shoulder twist following arm rotation |
| **Limit Rotation** | Limit a bone's angle | Elbow can't bend past 150°, knee can't bend backwards |
| **Damped Track** | Soft tracking (no instant snap) | Camera following a character with smooth lag |

| Before ❌ | After ✅ |
|---|---|
| Keyframe eye rotation every frame to follow a target | Track To constraint → automatic |
| Elbow bends backwards (anatomically wrong) | Limit Rotation constraint → clamp to 0°–150° |

🚩 **Red flag:** About to keyframe a bone that should track a target → stop and use a Track To constraint instead.

**Tools (Track To Example):**
```python
import bpy

arm = bpy.data.objects["CharacterRig"]
bones = arm.pose.bones
eye_bone = bones["Eye.L"]

# Add a Track To constraint
track = eye_bone.constraints.new('TRACK_TO')
track.target = bpy.data.objects["EyeTarget"]  # target object (Empty)
track.track_axis = 'TRACK_Y'
track.up_axis = 'UP_Z'
```

**Tools (Limit Rotation Example):**
```python
elbow_bone = bones["Forearm.L"]   # `bones` from the snippet above

limit = elbow_bone.constraints.new('LIMIT_ROTATION')
limit.use_limit_x = True
limit.min_x = 0.0
limit.max_x = 2.618  # 150 degrees in radians
limit.owner_space = 'LOCAL'
```

---

### Rule 4 — Timeline Management: Frame Range, Playback Speed, Markers

**Why:** The timeline needs to stay organized. Markers label sections (idle, walk, jump), the frame range bounds playback, and the frame rate must match the target FPS.

**Best Practices:**
- **Frame rate:** match the target platform (24 FPS = film, 30 FPS = game, 60 FPS = smooth game)
- **Frame range:** set start/end to the animation's length (not the default 1–250)
- **Markers:** put markers at key points (contact, passing, extreme) for navigation

| Before ❌ | After ✅ |
|---|---|
| Frame range 1–250 for a 2-second animation → lots of scrolling | Frame range 1–60 (30 FPS × 2 s) → precise |
| No markers → keyframes are hard to find | Markers at "Contact", "Passing" → easy to navigate |

🚩 **Red flag:** About to animate without setting the frame range → stop and calculate the frame range first.

**Tools:**
```python
import bpy

# Set the frame rate
bpy.context.scene.render.fps = 30

# Set the frame range (0–60 for 2 seconds at 30 FPS)
bpy.context.scene.frame_start = 0
bpy.context.scene.frame_end = 60

# Add markers
bpy.context.scene.timeline_markers.new("Contact", frame=10)
bpy.context.scene.timeline_markers.new("Passing", frame=20)
bpy.context.scene.timeline_markers.new("Extreme_Up", frame=30)
```

---

## Animation Workflow

### Step 1: Plan the Animation

1. **Identify the key poses** (extreme positions)
2. **Calculate the frame range** (duration × FPS)
3. **Set markers** (navigation points)

**Example: Walk Cycle (2 seconds, 30 FPS):**
- Frame 0: Contact (right foot)
- Frame 15: Passing (left foot)
- Frame 30: Contact (left foot)
- Frame 45: Passing (right foot)
- Frame 60: Contact (right foot) — loop

### Step 2: Block Out Key Poses

```python
import bpy

arm = bpy.data.objects["CharacterRig"]
thigh = arm.pose.bones["Thigh.L"]

# Key 1: Contact (frame 0)
bpy.context.scene.frame_set(0)
thigh.rotation_euler[0] = -0.5
thigh.keyframe_insert(data_path="rotation_euler", frame=0)

# Key 2: Passing (frame 15)
bpy.context.scene.frame_set(15)
thigh.rotation_euler[0] = 0.0
thigh.keyframe_insert(data_path="rotation_euler", frame=15)

# Key 3: Contact (frame 30)
bpy.context.scene.frame_set(30)
thigh.rotation_euler[0] = 0.5
thigh.keyframe_insert(data_path="rotation_euler", frame=30)

# ... repeat for the other bones
```

### Step 3: Refine Curves (Ease In/Out)

`blender_animation keyframe interpolation=BEZIER` already keys smooth curves. To change existing keys:

```python
for fcurve in fcurves(arm.animation_data.action):  # helper from the jump example
    for keyframe in fcurve.keyframe_points:
        keyframe.interpolation = 'BEZIER'
        keyframe.handle_left_type = 'AUTO_CLAMPED'
        keyframe.handle_right_type = 'AUTO_CLAMPED'
```

### Step 4: Add Constraints (if needed)

```python
# e.g. Track To so the head follows a target
head_bone = arm.pose.bones["Head"]
track = head_bone.constraints.new('TRACK_TO')
track.target = bpy.data.objects["LookTarget"]
```

### Step 5: Check & Export

Check the keys with `blender_animation info name=<armature>` (it lists the keyed frames), and look at a pose with `blender_view render view=front` after setting the frame.

Then export the rig and mesh together: `blender_export export names=[<mesh>] path=<name>.fbx format=fbx animation=true` (the armature parent is included). The user imports the FBX with Studio's 3D Importer.

---

## Common Mistakes → How to Fix

### 1. Linear Motion (Robotic)
**Mistake:** Linear interpolation → motion looks stiff
**Fix:** Switch to Bezier interpolation + AUTO_CLAMPED handles

### 2. Keyframe Spam (every frame)
**Mistake:** Keyframe every frame → hard to edit, big file
**Fix:** Keyframe only the extreme poses → let interpolation do the work

### 3. No Anticipation
**Mistake:** The action happens instantly (e.g. a jump with no crouch first) → looks unnatural
**Fix:** Add an anticipation keyframe (crouch 3–5 frames before the jump)

### 4. Over-Constrained Bones
**Mistake:** Too many constraints → the bone won't move (constraints conflict)
**Fix:** Add constraints only where needed, and check their influences don't override each other

---

## Animation Principles (12 Principles)

**The parts of Disney's 12 Principles that matter in Blender:**

1. **Squash & Stretch** — let objects deform (not stay rigid) when accelerating/decelerating
2. **Anticipation** — wind up before an action (crouch before a jump, swing back before a hit)
3. **Staging** — camera angle and lighting should make the action clear
4. **Straight Ahead vs Pose-to-Pose** — use pose-to-pose (keyframe the extreme poses)
5. **Follow Through** — flexible parts (hair, tail) keep moving after the main action stops
6. **Slow In/Out** — ease in/out (Rule 2)
7. **Arcs** — organic motion moves along curves, not straight lines
8. **Secondary Action** — supporting motion (e.g. arms swinging while walking)
9. **Timing** — spacing between keyframes (Rule 1)
10. **Exaggeration** — push it slightly past reality so it reads clearly
11. **Solid Drawing** — (not relevant to 3D animation)
12. **Appeal** — an appealing design (not about animation directly)

---

## Tools Quick Reference

| Task | Tool |
|------|------|
| Set keyframes (bones or objects) | `blender_animation keyframe` (`frame`, `bones` {Bone: {rotation°, location}}, `objects`, `interpolation`) |
| Frame range / fps | `blender_animation timeline` |
| Check keys | `blender_animation info` |
| Change easing per key | `blender_python` (keyframe_points: `interpolation`, `easing`, handle types) |
| Add constraint | `blender_python` with `bone.constraints.new('TRACK_TO')` |
| Add marker | `blender_python` with `scene.timeline_markers.new('Name', frame=N)` |

---

## Example: Simple Jump Animation

```python
import bpy

arm = bpy.data.objects["CharacterRig"]
spine = arm.pose.bones["Spine"]

# Frame 0: Idle
bpy.context.scene.frame_set(0)
spine.location[2] = 0.0
spine.keyframe_insert(data_path="location", frame=0)

# Frame 10: Anticipation (crouch)
bpy.context.scene.frame_set(10)
spine.location[2] = -0.2
spine.keyframe_insert(data_path="location", frame=10)

# Frame 20: Jump peak (ease out)
bpy.context.scene.frame_set(20)
spine.location[2] = 1.0
spine.keyframe_insert(data_path="location", frame=20)

# Frame 30: Landing (ease in)
bpy.context.scene.frame_set(30)
spine.location[2] = 0.0
spine.keyframe_insert(data_path="location", frame=30)

# Set curves to ease in/out
def fcurves(action):
    if hasattr(action, "fcurves"):  # Blender 4.x
        return list(action.fcurves)
    return [fc for layer in action.layers for strip in layer.strips
            for bag in strip.channelbags for fc in bag.fcurves]  # Blender 5.x

curves = fcurves(arm.animation_data.action)
for fcurve in curves:
    for kf in fcurve.keyframe_points:
        kf.interpolation = 'BEZIER'
        kf.handle_left_type = 'AUTO_CLAMPED'
        kf.handle_right_type = 'AUTO_CLAMPED'

print(len(curves), "curves")
```

---

**Summary:** Keyframe only extreme poses → Ease In/Out curves → constraints for tracking → markers for navigation → apply the 12 Principles ✅
