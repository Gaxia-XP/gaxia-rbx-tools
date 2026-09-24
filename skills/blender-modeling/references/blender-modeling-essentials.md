# Blender Modeling Essentials

**Purpose:** Core modeling rules for clean topology, efficient workflow, and export-ready meshes.

**Read this BEFORE:** Creating any primitive, applying modifiers, or exporting geometry.

---

## Core Rules

### Rule 1 — Quads First: avoid n-gons where the mesh deforms

**Why:** Quads subdivide predictably. N-gons (5+ sides) create shading artifacts and break subdivision.

| Before ❌ | After ✅ |
|---|---|
| Boolean operation → 12-sided n-gon on curved surface → export → weird shading in Roblox | Boolean → manual cleanup → all quads → smooth shading |
| Extrude face → pentagon → Subdivide → mesh explodes | Extrude → edge loop cut → quads → clean subdivide |

**Allowed exceptions:**
- Flat surfaces that never deform (building floors, walls)
- Final mesh that won't be subdivided

🚩 **Red flag:** About to apply a Subdivide modifier while n-gons remain → stop and do manual retopology first.

---

### Rule 2 — Box Modeling Workflow: primitive → rough shape → detail

**Steps:**
1. **Primitive** — start from the cube/sphere/cylinder closest to the final shape
2. **Rough shape** — Extrude/Inset/Scale to get the silhouette
3. **Detail** — Bevel/Loop cuts for details
4. **Refinement** — Subdivide only where you need resolution

| Before ❌ | After ✅ |
|---|---|
| Start from a plane → extrude everything from scratch → messy topology | Cube → rough shape → detail → clean topology |
| Subdivide the whole mesh at once → poly count explodes | Subdivide only curved areas → saves polys |

🚩 **Red flag:** About to go past 10k vertices before the rough shape is done → stop and finish the rough shape first.

**Tools:**
- `blender_create_primitive(kind="cube|sphere|cylinder|cone|plane")`
- `blender_execute_python(code="...")` for extrude/inset/bevel

---

### Rule 3 — Modifier Stack: stay non-destructive until you apply

**Workflow:**
1. Add a modifier → look at the result → tune parameters
2. Stack modifiers in this order: Mirror → Array → Bevel → Subdivide
3. Apply only once you're sure you won't need to change it

> **Note:** The Blender MCP modifier tools (`blender_boolean`, `blender_array`, `blender_mirror`, `blender_subdivide`) apply immediately by default (`apply=true`). Pass `apply=false` to keep the modifier live.

| Before ❌ | After ✅ |
|---|---|
| Apply mirror immediately → can't edit → have to undo | Mirror modifier (unapplied) → experiment → apply once it's right |
| Subdivide before Bevel → edge flow breaks | Mirror → Array → Bevel → Subdivide (correct order) |

🚩 **Red flag:** About to apply a modifier before the user has approved a screenshot → stop and show the user first.

**Tools:**
- `blender_boolean(target, other, op="UNION|DIFFERENCE|INTERSECT", apply=False)`
- `blender_array(target, count, offset_xyz, apply=False)`
- `blender_mirror(target, axis="X|Y|Z", apply=False)`
- `blender_subdivide(target, levels, kind="catmull|simple", apply=False)`
- `blender_bevel(target, width, segments, edges_selector="all|sharp_angle>=N")`

---

### Rule 4 — Transform Hygiene: apply transforms before export

**Why:** Roblox/Unity read global coordinates. If scale/rotation aren't identity, the model imports wrong.

**Before export:**
1. Select the object
2. Apply: Location (optional), Rotation (**required**), Scale (**required**)

| Before ❌ | After ✅ |
|---|---|
| Model with Scale (2, 0.5, 1) → export → imports at twice the size | Apply Scale → export → imports at the correct size |
| Rotation (45°, 0, 0) → export → imports facing the wrong way | Apply Rotation → export → correct orientation |

🚩 **Red flag:** About to export while the object has scale ≠ (1,1,1) or rotation ≠ (0,0,0) → stop and apply first.

**Tools:**
```python
import bpy
obj = bpy.data.objects["YourObject"]
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
```

---

### Rule 5 — Triangle Budget: check before export

**Budget:**
- `blender_export_to_roblox` defaults to `max_triangles=10000` per mesh, a safe budget for a Roblox MeshPart.
- Over budget → Decimate modifier or manual retopo.

| Before ❌ | After ✅ |
|---|---|
| Subdivide level 4 → 80k tris → export fails | Subdivide level 2 → 8k tris → export passes |
| Never check tri count → find out when the export fails | Check tri count before export → know in advance |

🚩 **Red flag:** About to export without knowing the tri count → stop and check first.

**Tools:**
- `blender_export_to_roblox(target, path, format="glb", max_triangles=10000)`
  - Checks the tri count automatically and returns an error if it's over budget.

---

## Quality Checklist (before export)

Check every item before calling `blender_export_to_roblox`:

- [ ] No n-gons where the mesh deforms
- [ ] Every modifier you want baked is applied
- [ ] Scale + Rotation applied
- [ ] Tri count ≤ budget (10k default)
- [ ] Screenshot from `blender_screenshot` → approved by the user
- [ ] Normals point outward (not inside-out)

---

## Common Mistakes → How to Fix

### 1. N-gons after a Boolean
**Mistake:** Boolean → a big n-gon on a curved face
**Fix:**
```python
import bpy, bmesh
obj = bpy.data.objects["YourObject"]
me = obj.data
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.to_mesh(me)
bm.free()
```

### 2. Scale isn't (1,1,1)
**Mistake:** Model is 2× in Blender → export → Roblox gets a mesh at the wrong size
**Fix:**
```python
bpy.ops.object.transform_apply(scale=True)
```

### 3. Subdivide pushed it over the triangle budget
**Mistake:** Subdivide level 3 → 50k tris → export fails
**Fix:** Lower the level or use a Decimate modifier.

---

## Tools Quick Reference

| Task | Tool |
|------|------|
| Create primitive | `blender_create_primitive(kind, location, rotation, scale)` |
| Boolean | `blender_boolean(target, other, op, apply=False)` |
| Array | `blender_array(target, count, offset_xyz, apply=False)` |
| Mirror | `blender_mirror(target, axis, apply=False)` |
| Subdivide | `blender_subdivide(target, levels, kind, apply=False)` |
| Bevel | `blender_bevel(target, width, segments, edges_selector)` |
| Set material | `blender_set_material(target, base_color, roughness, metallic)` |
| Custom ops | `blender_execute_python(code)` |
| Screenshot | `blender_screenshot()` → show the user before export |
| Export | `blender_export_to_roblox(target, path, format, max_triangles)` |
| Undo | `blender_undo()` |

---

## Example Workflow

**Task:** Build a wooden chair

1. **Primitive + Rough Shape**
   ```
   blender_create_primitive(kind="cube", name="SeatBase", scale=[0.5, 0.5, 0.05])
   blender_create_primitive(kind="cube", name="Leg1", location=[0.2, 0.2, -0.2], scale=[0.05, 0.05, 0.4])
   blender_array(target="Leg1", count=2, offset_xyz=[-0.4, 0, 0])
   blender_array(target="Leg1", count=2, offset_xyz=[0, -0.4, 0])
   ```

2. **Detail**
   ```
   blender_bevel(target="SeatBase", width=0.01, segments=2, edges_selector="all")
   ```

3. **Material**
   ```
   blender_set_material(target="SeatBase", base_color=[0.6, 0.4, 0.2], roughness=0.8)
   ```

4. **Verify**
   ```
   blender_screenshot()  → show the user
   ```

5. **Export**
   ```
   blender_export_to_roblox(target="SeatBase", path="chair.glb", max_triangles=5000)
   ```

---

**Summary:** Read all 5 rules before starting → check red flags at every step → run the checklist before export ✅
