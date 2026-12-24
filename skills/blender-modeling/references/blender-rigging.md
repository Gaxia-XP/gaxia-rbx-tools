# Blender Rigging

**Purpose:** Armature setup, weight painting, and bone constraints for character animation.

**Read this BEFORE:** Adding armatures, weight painting, or setting up bone constraints.

> **Roblox route check first.** A rig only reaches Roblox through the Open Cloud import route. The EditableMesh fallback keeps static geometry only, so rigging is wasted without an API key: tell the user and let them choose first (a subagent: stop before rigging and report it, unless the brief accepts an unrigged model).

> **Scripts in this file** run through `blender_python`. `bpy`, `bmesh`, `mathutils`, `math`, and `random` are ready, and imports are limited to Blender and standard math/data modules. Operators run from a timer, so wrap them in `bpy.context.temp_override(...)` as shown in the skill.

---

## Core Rules

### Rule 1 — Armature Placement: Joints at Deformation Points

**Why:** Bone joints must sit where the mesh bends (elbow, knee, shoulder). If they're placed wrong, animation looks unnatural.

| Before ❌ | After ✅ |
|---|---|
| Knee bone in the middle of the thigh → leg twists when it bends | Knee bone at the knee joint → leg bends naturally |
| Elbow bone away from the elbow joint → arm stretches oddly | Elbow bone right at the elbow → arm bends correctly |

🚩 **Red flag:** About to place a bone without looking at how the mesh deforms → stop and move the bone onto the joint first.

**Best practices:**
- **Humanoid:** Spine → Chest → Neck → Head, Shoulder → Upper Arm → Forearm → Hand
- **Leg:** Hip → Thigh → Shin → Foot → Toes
- **Root bone:** at the center of mass (roughly the pelvis)

**Tools:**
```python
import bpy
from mathutils import Vector

# Create the armature
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object
arm.name = "CharacterRig"

# Enter Edit mode to add bones
bpy.ops.object.mode_set(mode='EDIT')
edit_bones = arm.data.edit_bones

# Add a spine bone
spine = edit_bones.new('Spine')
spine.head = Vector((0, 0, 1))
spine.tail = Vector((0, 0, 1.5))

# Add leg bones
thigh_L = edit_bones.new('Thigh.L')
thigh_L.head = Vector((0.2, 0, 1))
thigh_L.tail = Vector((0.2, 0, 0.5))

shin_L = edit_bones.new('Shin.L')
shin_L.head = thigh_L.tail
shin_L.tail = Vector((0.2, 0, 0.05))
shin_L.parent = thigh_L

bpy.ops.object.mode_set(mode='OBJECT')
```

---

### Rule 2 — Weight Painting: Gradual Falloff, No Hard Edges

**Why:** Weight painting sets how much influence each bone has on each vertex. If the transition isn't smooth, you get a hard crease.

| Before ❌ | After ✅ |
|---|---|
| Knee weight: 100% thigh / 100% shin with no transition → visible line | Knee weight: 100%→0% gradient between thigh/shin → smooth bend |
| Auto weight → weight leaks onto unrelated vertices | Manual weight paint → only the vertices near the joint |

🚩 **Red flag:** About to rely on auto weights without checking them → stop and check for leaks.

**Weight Painting Workflow:**
1. **Auto Weight (starting point):**
   ```python
   import bpy
   mesh = bpy.data.objects["Character"]
   arm = bpy.data.objects["CharacterRig"]

   # Parent mesh to armature with auto weight
   bpy.context.view_layer.objects.active = arm
   mesh.select_set(True)
   arm.select_set(True)
   bpy.ops.object.parent_set(type='ARMATURE_AUTO')
   ```

2. **Manual Cleanup (fixes):**
   - Enter Weight Paint mode
   - Select the bone to fix
   - Repaint weights with the brush (0 = no influence, 1 = full influence)
   ```python
   bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
   # Then fix by hand in the viewport or via the Python API
   ```

**Common Weight Rules:**
- **Joint area:** Gradient from 1.0 to 0.0 over ~10–20% of the bone length
- **Rigid parts:** 1.0 (no falloff), e.g. the upper arm away from the shoulder
- **No influence:** 0.0 for vertices the bone shouldn't move

---

### Rule 3 — IK vs FK: pick what fits the animation

**Forward Kinematics (FK):**
- **Use for:** Upper body, spine, fingers — move the parent bone and the children follow
- **Pros:** Control over every bone, natural motion
- **Cons:** Hard to pose a hand touching something (you adjust several bones)

**Inverse Kinematics (IK):**
- **Use for:** Legs, and arms that must "reach" a target — feet on the ground, hands grabbing things
- **Pros:** Easy posing (move only the target), feet stay planted automatically
- **Cons:** Can look unnatural if the constraint is set up wrong

| Before ❌ | After ✅ |
|---|---|
| FK for legs → feet don't stay planted, walk cycles are hard | IK chain for legs → target at the foot → walk cycles are easy |
| IK for the spine → stiff, unnatural | FK for the spine → bends naturally |

🚩 **Red flag:** About to use IK for the spine or fingers → stop and use FK instead.

**IK Setup Example (Leg):**
```python
import bpy

arm = bpy.data.objects["CharacterRig"]
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')

# Select the shin bone (end of the IK chain)
shin_bone = arm.pose.bones["Shin.L"]

# Add an IK constraint
ik = shin_bone.constraints.new('IK')
ik.target = arm
ik.subtarget = "FootTarget.L"  # target bone (should already exist)
ik.chain_count = 2  # thigh + shin
ik.use_tail = True
ik.use_stretch = False
```

---

### Rule 4 — Bone Naming Convention: L/R suffix + consistent hierarchy

**Why:** Animation retargeting, mirror editing, and auto-weights all depend on a clear naming convention.

**Naming rules:**
- **Left side:** `.L` suffix (e.g. `Arm.L`, `Thigh.L`)
- **Right side:** `.R` suffix (e.g. `Arm.R`, `Thigh.R`)
- **Center:** no suffix (e.g. `Spine`, `Head`)
- **Hierarchy:** consistent parent → child chains (e.g. `Arm.L` → `Forearm.L` → `Hand.L`)

| Before ❌ | After ✅ |
|---|---|
| `LeftArm`, `RightArm` → mirroring doesn't work | `Arm.L`, `Arm.R` → mirroring works |
| `bone1`, `bone2`, `bone3` → confusing | `Spine`, `Chest`, `Neck` → clear |

🚩 **Red flag:** About to give bones arbitrary names → stop and use the `.L`/`.R` convention.

---

## Rigging Workflow

### Step 1: Create Armature

```python
import bpy
from mathutils import Vector

# Create the armature
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object
arm.name = "CharacterRig"

bpy.ops.object.mode_set(mode='EDIT')
edit_bones = arm.data.edit_bones

# Build the hierarchy (humanoid example)
spine = edit_bones.new('Spine')
spine.head = Vector((0, 0, 1))
spine.tail = Vector((0, 0, 1.5))

chest = edit_bones.new('Chest')
chest.head = spine.tail
chest.tail = Vector((0, 0, 1.8))
chest.parent = spine

# ... add the other bones

bpy.ops.object.mode_set(mode='OBJECT')
```

### Step 2: Parent Mesh to Armature

```python
mesh = bpy.data.objects["Character"]
arm = bpy.data.objects["CharacterRig"]

bpy.context.view_layer.objects.active = arm
mesh.select_set(True)
arm.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
```

### Step 3: Test & Clean Up Weight Paint

```python
# Switch to POSE mode
bpy.ops.object.mode_set(mode='POSE')

# Move a bone to test
arm.pose.bones["Thigh.L"].rotation_euler[0] = 1.57  # 90 degrees

# If the deformation isn't smooth → fix it in Weight Paint mode
bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
```

### Step 4: Add IK (if needed)

```python
# See the example in Rule 3
```

---

## Common Mistakes → How to Fix

### 1. Bones Outside the Mesh
**Mistake:** Armature created apart from the mesh → bones aren't inside the character
**Fix:** Select the mesh → Snap cursor to the mesh center → create the armature at the cursor

### 2. Weight Spill
**Mistake:** Auto weights → a leg bone influences arm vertices
**Fix:** Weight Paint mode → select the leg bone → paint the arm vertices to 0.0

### 3. IK Chain Won't Bend
**Mistake:** IK chain is perfectly straight (180°) → the solver doesn't know which way to bend
**Fix:** Pre-bend the bone slightly (~5°) to tell the IK solver which way to bend (a "pole angle hint")

---

## Tools Quick Reference

| Task | Tool |
|------|------|
| Create armature | `blender_animation armature` (`template: "r15"` sized by `height`, or `bones` [{name, head, tail, parent}]) |
| Add or adjust bones | `blender_python` with `arm.data.edit_bones` in EDIT mode |
| Parent mesh to armature | `blender_animation bind` (`mode` auto weights, or empty groups); it reports bones without weights |
| Weight paint | `blender_python` (vertex group weights), or the user paints by hand in Blender |
| Add IK constraint | `blender_python` with `bone.constraints.new('IK')` |
| Test rig | `blender_animation keyframe` a pose, then `blender_view render` from the front and side |
| Inspect | `blender_animation info` (bone tree, bound meshes, keyed frames) |

---

## Example: Simple Humanoid Rig

```python
import bpy
from mathutils import Vector

# 1. Create the armature
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object
arm.name = "HumanoidRig"

bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones

# 2. Create the spine
spine = eb.new('Spine')
spine.head = Vector((0, 0, 1))
spine.tail = Vector((0, 0, 1.5))

# 3. Create the left leg
thigh_L = eb.new('Thigh.L')
thigh_L.head = Vector((0.2, 0, 1))
thigh_L.tail = Vector((0.2, 0, 0.5))

shin_L = eb.new('Shin.L')
shin_L.head = thigh_L.tail
shin_L.tail = Vector((0.2, 0, 0.05))
shin_L.parent = thigh_L

foot_L = eb.new('Foot.L')
foot_L.head = shin_L.tail
foot_L.tail = Vector((0.2, 0.1, 0.05))
foot_L.parent = shin_L

# 4. Mirror to the right side. Stay in Edit mode: EditBone references
#    become invalid once you leave it.
for b in (thigh_L, shin_L, foot_L):
    b.select = b.select_head = b.select_tail = True
bpy.ops.armature.symmetrize()

bpy.ops.object.mode_set(mode='OBJECT')

# 5. Parent the mesh
mesh = bpy.data.objects["Character"]
bpy.context.view_layer.objects.active = arm
mesh.select_set(True)
arm.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# 6. Test
bpy.ops.object.mode_set(mode='POSE')
arm.pose.bones["Thigh.L"].rotation_euler[0] = 0.5
```

---

**Summary:** Place bones at the joints → auto weights + manual cleanup → FK for the upper body, IK for legs → name bones with the `.L`/`.R` convention ✅
