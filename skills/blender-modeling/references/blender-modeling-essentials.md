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
1. **Primitive**: start from the cube/sphere/cylinder closest to the final shape
2. **Rough shape**: Extrude/Inset/Scale to get the silhouette
3. **Detail**: Bevel/Loop cuts for details
4. **Refinement**: Subdivide only where you need resolution

| Before ❌ | After ✅ |
|---|---|
| Start from a plane → extrude everything from scratch → messy topology | Cube → rough shape → detail → clean topology |
| Subdivide the whole mesh at once → poly count explodes | Subdivide only curved areas → saves polys |

🚩 **Red flag:** About to go past 10k vertices before the rough shape is done → stop and finish the rough shape first.

**Tools:**
- `blender_create_primitive(kind="cube|sphere|cylinder|cone|plane", name, location, rotation, scale, segments)`: 2 units across at scale 1, rotation in degrees
- `blender_execute_python(code="...")` for extrude/inset/loop cuts

---

### Rule 3 — Modifier Stack: stay non-destructive until you apply

**Workflow:**
1. Add a modifier → check the result → tune parameters
2. Stack modifiers in this order: Mirror → Array → Bevel → Subdivide
3. Apply only once you're sure you won't need to change it

> **Note:** The Blender MCP modifier tools (`blender_boolean`, `blender_array`, `blender_mirror`, `blender_subdivide`) apply immediately by default (`apply=true`). Pass `apply=false` to keep the modifier live. `blender_bevel` always edits the mesh directly. You never *have* to apply for export: the glb export and its triangle check both use the evaluated mesh, live modifiers included.

| Before ❌ | After ✅ |
|---|---|
| Apply mirror immediately → can't edit → have to undo | Mirror modifier (unapplied) → experiment → apply once it's right |
| Subdivide before Bevel → edge flow breaks | Mirror → Array → Bevel → Subdivide (correct order) |
| Applied boolean → cutter object is gone → need it again | Duplicate the cutter first, or keep `apply=false` until the cut is final |

🚩 **Red flag:** About to apply a modifier you may still need to tweak → keep `apply=false`.

**Tools:**
- `blender_boolean(target, other, op="UNION|DIFFERENCE|INTERSECT", apply=False)`: applying deletes `other`
- `blender_array(target, count, offset_xyz, apply=False)`: `count` includes the original; `offset_xyz` is a constant offset in *local* units
- `blender_mirror(target, axis="X|Y|Z", apply=False)`: mirrors across the object's origin
- `blender_subdivide(target, levels, kind="catmull|simple", apply=False)`
- `blender_bevel(target, width, segments, edges_selector="all|sharp_angle>=N")`: destructive, local units

---

### Rule 4 — Transform Hygiene: apply scale before bevel/array, apply rotation + scale before export

**Why:**
- Bevel widths and array offsets are measured in the object's *local* units. A cube scaled to (0.15, 0.15, 1.1) bevels and arrays in squashed units.
- Roblox reads the mesh data. The EditableMesh import route ignores object transforms entirely, so an unapplied scale or rotation is simply lost.

**When:**
1. Right after sizing a primitive that you'll bevel or array: apply Scale.
2. Before export: apply Rotation (**required**) and Scale (**required**). Location is optional; the builder positions the part in Studio.

| Before ❌ | After ✅ |
|---|---|
| Leg with Scale (0.15, 0.15, 1.1) → `blender_array` offset 2.0 → copies end up 0.3 apart | Apply Scale → offset 2.0 → copies 2 units apart |
| Model with Scale (2, 0.5, 1) → export → wrong size in Roblox | Apply Scale → export → correct size |
| Rotation (45°, 0, 0) → export → faces the wrong way | Apply Rotation → export → correct orientation |

🚩 **Red flag:** About to bevel, array, or export while the object has scale ≠ (1,1,1) or rotation ≠ (0,0,0) → stop and apply first.

**Tools** (a context override is needed because scripts run from a timer):
```python
import bpy
o = bpy.data.objects["YourObject"]
with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
```

---

### Rule 5 — Triangle Budget: check before export

**Budget:**
- `blender_export_to_roblox` defaults to `max_triangles=10000` per mesh, a safe budget for a Roblox MeshPart. The EditableMesh import route caps at 20,000.
- Small props: aim for 500–3,000. Use `segments=12`–`16` on round primitives.
- Over budget → lower subdivision levels, Decimate modifier, or manual retopo.

| Before ❌ | After ✅ |
|---|---|
| Subdivide level 4 → 80k tris → export refused | Subdivide level 2 → 8k tris → export passes |
| Guess the tri count from `blender_get_tree` polys | `polys` are faces: a quad = 2 tris. Let the export check count it. |

🚩 **Red flag:** About to add subdivision levels without a rough idea of the result → estimate first (each Catmull-Clark level ×4 faces).

**Tools:**
- `blender_export_to_roblox(target, path, format="glb", max_triangles=10000)`
  - Counts triangles on the evaluated mesh and refuses over budget with `{reason: "triangle_budget_exceeded", count}` without writing a file. That makes it the cheapest triangle check.

---

## Quality Checklist (before export)

Check every item before calling `blender_export_to_roblox`:

- [ ] No n-gons where the mesh deforms
- [ ] Modifiers you want baked are live or applied (both export correctly)
- [ ] Scale + Rotation applied
- [ ] Parts joined into ONE object (export writes only `target`); one material if there's no Open Cloud key
- [ ] Size checked with `blender_get_bounds` at the intended stud size
- [ ] Tri count ≤ budget (the export refuses otherwise)
- [ ] Normals point outward (recalculate after booleans and mirrors; see below)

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
**Fix:** apply it with the Rule 4 snippet (`transform_apply` inside `temp_override`).

### 3. Subdivide pushed it over the triangle budget
**Mistake:** Subdivide level 3 → 50k tris → export refused
**Fix:** Lower the level or use a Decimate modifier.

### 4. Inside-out faces after booleans or mirrors
**Mistake:** Some faces render black or invisible in Roblox
**Fix:**
```python
import bpy, bmesh
obj = bpy.data.objects["YourObject"]
bm = bmesh.new()
bm.from_mesh(obj.data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(obj.data)
bm.free()
```

---

## Tools Quick Reference

| Task | Tool |
|------|------|
| Create primitive | `blender_create_primitive(kind, name, location, rotation°, scale, segments)` |
| Move / rotate / scale | `blender_set_transform(name, location, rotation°, scale)` |
| Boolean | `blender_boolean(target, other, op, apply=False)` |
| Array | `blender_array(target, count, offset_xyz, apply=False)` |
| Mirror | `blender_mirror(target, axis, apply=False)` |
| Subdivide | `blender_subdivide(target, levels, kind, apply=False)` |
| Bevel | `blender_bevel(target, width, segments, edges_selector)` |
| Set material | `blender_set_material(target, base_color, roughness, metallic)` |
| Custom ops | `blender_execute_python(code)` (mind the blocked substrings in the skill) |
| Size / position check | `blender_get_bounds(name)` → `{min, max}` |
| Scene check | `blender_get_tree()` → objects, verts, polys |
| Export | `blender_export_to_roblox(target, path, format, max_triangles)` |
| Checkpoint | `blender_save_as(path)` before risky steps |

---

## Example Workflow

**Task:** Build a wooden chair at Roblox scale (1 unit = 1 stud): seat 2.5 × 2.5 × 0.3 with its top at 2.5, four legs 0.3 × 0.3 × 2.2.

1. **Primitives** (the cube is 2 units across, so scale = size / 2)
   ```
   blender_create_primitive(kind="cube", name="Seat", location=[0, 0, 2.35], scale=[1.25, 1.25, 0.15])
   blender_create_primitive(kind="cube", name="Legs", location=[1.0, 1.0, 1.1], scale=[0.15, 0.15, 1.1])
   ```

2. **Apply scale** on both (Rule 4 snippet, once per object), so the offsets and bevel below are in real units.

3. **Array the legs** (offsets now in studs; each array applies, so the second duplicates the pair)
   ```
   blender_array(target="Legs", count=2, offset_xyz=[-2.0, 0, 0])
   blender_array(target="Legs", count=2, offset_xyz=[0, -2.0, 0])
   ```

4. **Detail**
   ```
   blender_bevel(target="Seat", width=0.05, segments=2, edges_selector="all")
   ```

5. **Join, then check size**
   ```
   blender_execute_python(code=<the join snippet from the skill, parts ("Seat", "Legs"), renamed "Chair">)
   blender_get_bounds(name="Chair")   → expect min ≈ [-1.25, -1.25, 0], max ≈ [1.25, 1.25, 2.5]
   ```

6. **Material** (one material keeps the EditableMesh route intact)
   ```
   blender_set_material(target="Chair", base_color=[0.6, 0.4, 0.2], roughness=0.8)
   ```

7. **Export + import**
   ```
   blender_export_to_roblox(target="Chair", path="chair.glb", max_triangles=3000)
   import_blender_model(local_path=<returned path>, name="WoodenChair")
   ```

---

**Summary:** Read all 5 rules before starting → check the red flags at every step → run the checklist before export ✅
