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
- `blender_model primitive` (`kind` cube | sphere | ico_sphere | cylinder | cone | plane | torus | monkey, `size` [x,y,z] in studs, `location`, `rotation` degrees, `segments`): the mesh is built at `size`, so scale stays 1
- `blender_python` for extrude/inset/loop cuts

---

### Rule 3 — Modifier Stack: stay non-destructive until you apply

**Workflow:**
1. Add a modifier → check the result → tune parameters
2. Stack modifiers in this order: Mirror → Array → Bevel → Subdivide
3. Apply only once you're sure you won't need to change it

> **Note:** `blender_model modifier` adds any modifier type and applies it by default. Pass `apply: false` to keep it live while you tune it. `blender_model boolean` always applies and deletes the cutters unless `keep_cutters: true`. You never *have* to apply for export: the glb export and `blender_export check` both use the evaluated mesh, live modifiers included.

| Before ❌ | After ✅ |
|---|---|
| Apply mirror immediately → can't edit → have to undo | Mirror modifier (unapplied) → experiment → apply once it's right |
| Subdivide before Bevel → edge flow breaks | Mirror → Array → Bevel → Subdivide (correct order) |
| Applied boolean → cutter object is gone → need it again | `keep_cutters: true`, or `blender_scene duplicate` the cutter first |

🚩 **Red flag:** About to apply a modifier you may still need to tweak → pass `apply: false`.

**Tools** (`blender_model modifier`, settings are the Blender modifier's own properties; objects by name, angles in degrees):
- Mirror: `type: "MIRROR", settings: {use_axis: [true, false, false], mirror_object: "Body"}` — mirrors across the object's origin unless `mirror_object` is set
- Array: `type: "ARRAY", settings: {count: 4, use_relative_offset: false, use_constant_offset: true, constant_offset_displace: [2, 0, 0]}` — `count` includes the original; the offset is in *local* units
- Bevel: `type: "BEVEL", settings: {width: 0.05, segments: 2, limit_method: "ANGLE", angle_limit: 30}`
- Subdivision: `type: "SUBSURF", settings: {levels: 2, render_levels: 2}` (or `subdivision_type: "SIMPLE"`)
- Solidify, Weld, Decimate, Triangulate, Screw, Wireframe, Displace, Smooth, Weighted Normal: same pattern
- Boolean: `blender_model boolean` (`name`, `op` union | difference | intersect, `cutters: [...]`, exact solver)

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
| Leg with Scale (0.15, 0.15, 1.1) → ARRAY offset 2.0 → copies end up 0.3 apart | Apply Scale (or build it at `size` so scale is 1) → copies 2 units apart |
| Model with Scale (2, 0.5, 1) → export → wrong size in Roblox | Apply Scale → export → correct size |
| Rotation (45°, 0, 0) → export → faces the wrong way | Apply Rotation → export → correct orientation |

🚩 **Red flag:** About to bevel, array, or export while the object has scale ≠ (1,1,1) or rotation ≠ (0,0,0) → stop and apply first.

**Tools:** `blender_scene apply_transform names=["YourObject"]` (rotation and scale; `apply_location: true` bakes the location too). `blender_scene inspect` reports `rotation_applied` / `scale_applied`. Primitives built with `size` already have scale 1; this matters after `blender_scene transform scale|size|rotation`.

---

### Rule 5 — Triangle Budget: check before export

**Budget:**
- Roblox's hard limit is 20,000 triangles per MeshPart. `blender_export export` refuses anything over `max_triangles` (default 20,000); set it lower to enforce your budget.
- Small props: aim for 500–3,000. Use `segments=12`–`16` on round primitives.
- Over budget → lower subdivision levels, Decimate modifier, or manual retopo.

| Before ❌ | After ✅ |
|---|---|
| Subdivide level 4 → 80k tris → export refused | Subdivide level 2 → 8k tris → export passes |
| Guess the tri count from face counts | `blender_scene list`/`inspect` and `blender_export check` report real triangles (modifiers included). |

🚩 **Red flag:** About to add subdivision levels without a rough idea of the result → estimate first (each Catmull-Clark level ×4 faces).

**Tools:**
- `blender_export check names=[…]`: triangles per mesh plus every other Roblox readiness issue.
- `blender_model lowpoly name=… ratio=0.5` (or `planar_angle`) to cut triangles; it reports before/after.
- `blender_export export` refuses over budget with `{reason: "triangle_budget_exceeded", over: {name: count}}` without writing a file.

---

## Quality Checklist (before export)

Run `blender_export check` and clear every item before `blender_export export`:

- [ ] No n-gons where the mesh deforms
- [ ] Modifiers you want baked are live or applied (both export correctly)
- [ ] Scale + Rotation applied
- [ ] Parts that form one asset joined (`blender_scene join`); flat colors baked to one palette material (`blender_material palette`)
- [ ] Size checked with `blender_scene inspect` at the intended stud size; origin at the bottom center (`blender_scene origin`)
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
| Create primitive | `blender_model primitive` (kind, size, location, rotation°, segments) |
| Move / rotate / resize | `blender_scene transform` (location, rotation°, scale, size, offset) |
| Any modifier | `blender_model modifier` (type, settings, apply) |
| Boolean | `blender_model boolean` (op, cutters, keep_cutters) |
| Low-poly look | `blender_model lowpoly` / `shade` |
| Clean up | `blender_model cleanup` (merge doubles, loose geometry, normals) |
| Color regions | `blender_material set` (color, faces) → `blender_material palette` |
| Custom ops | `blender_python` |
| Size / position check | `blender_scene inspect` → bounds, size, triangles |
| Scene check | `blender_scene list` |
| Look at it | `blender_view render` (works without a window) |
| Readiness | `blender_export check` |
| Export | `blender_export export` (names, path, format, max_triangles) |
| Checkpoint | `blender_scene save` before risky steps |

---

## Example Workflow

**Task:** Build a wooden chair at Roblox scale (1 unit = 1 stud): seat 2.5 × 2.5 × 0.3 with its top at 2.5, four legs 0.3 × 0.3 × 2.2.

1. **Primitives** at their real size (scale stays 1)
   ```
   blender_model primitive kind=cube name=Seat size=[2.5, 2.5, 0.3] location=[0, 0, 2.35]
   blender_model primitive kind=cube name=Legs size=[0.3, 0.3, 2.2] location=[1.0, 1.0, 1.1]
   ```

2. **Array the legs** (each array applies, so the second duplicates the pair)
   ```
   blender_model modifier name=Legs type=ARRAY settings={count: 2, use_relative_offset: false, use_constant_offset: true, constant_offset_displace: [-2.0, 0, 0]}
   blender_model modifier name=Legs type=ARRAY settings={count: 2, use_relative_offset: false, use_constant_offset: true, constant_offset_displace: [0, -2.0, 0]}
   ```

3. **Detail**
   ```
   blender_model modifier name=Seat type=BEVEL settings={width: 0.05, segments: 2}
   ```

4. **Join, set the origin, check size**
   ```
   blender_scene join names=["Seat", "Legs"] new_name=Chair
   blender_scene origin names=["Chair"] to=bottom
   blender_scene inspect name=Chair   → expect size ≈ [2.5, 2.5, 2.5]
   ```

5. **Material** (one material → one MeshPart)
   ```
   blender_material set name=Chair color="#996633" roughness=0.8
   ```

6. **Check, export, import**
   ```
   blender_export check names=["Chair"]
   blender_export export names=["Chair"] path=chair.glb max_triangles=3000
   asset import file=<returned path> name=WoodenChair      (roblox tool)
   ```

---

**Summary:** Read all 5 rules before starting → check the red flags at every step → run the checklist before export ✅
