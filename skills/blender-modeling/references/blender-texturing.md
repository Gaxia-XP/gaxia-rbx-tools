# Blender Texturing

**Purpose:** UV unwrapping, material setup, and PBR workflow for game-ready assets.

**Read this BEFORE:** Applying materials, UV unwrapping, or setting up textures.

> **Roblox route check first.** UVs, materials, and textures only reach Roblox through the Open Cloud import (`ROBLOX_OPEN_CLOUD_API_KEY` set). The EditableMesh fallback keeps geometry only; the part is colored in Studio instead. Without a key, skip UV and texture work and set just one flat material, or none.

> **Scripts in this file** run through `blender_execute_python`. Mode switches like the ones below run from a timer context; if an operator complains about context, wrap it in `bpy.context.temp_override(...)` as shown in the skill.

---

## Core Rules

### Rule 1 — UV Unwrap Before Texturing: never skip the UV step

**Why:** Blender materials need UV coordinates to map textures onto a mesh. Without an unwrap, textures stretch and distort.

| Before ❌ | After ✅ |
|---|---|
| Apply material → no unwrap → texture stretches everywhere | UV unwrap → apply material → texture maps correctly |
| Procedural texture → no UVs needed → export → Roblox doesn't support procedural textures | UV unwrap + bake texture → export → Roblox can display it |

🚩 **Red flag:** About to apply a material that uses an image texture before UV unwrapping → stop and unwrap first.

**Tools:**
```python
import bpy
obj = bpy.data.objects["YourObject"]
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
bpy.ops.object.mode_set(mode='OBJECT')
```

---

### Rule 2 — Smart UV vs Manual Seams: pick what fits the geometry

**Smart UV Project:**
- **Use when:** Organic shapes, complex geometry, no need for seam control
- **Pros:** Fast, no seams to mark
- **Cons:** Seam placement may not be ideal, many islands

**Manual Seams:**
- **Use when:** Hard-surface models where you want control over seam placement
- **Pros:** Seams sit where they're not noticeable, fewer islands
- **Cons:** Slower, you mark seams yourself

| Before ❌ | After ✅ |
|---|---|
| Smart UV on a cube → seam across the middle of a face | Mark seams on the 12 edges → Unwrap → seams hidden at the corners |
| Mark seams on an organic shape → takes forever | Smart UV → fast, seams spread out |

🚩 **Red flag:** About to use Manual Seams on a mesh with > 1000 faces → consider Smart UV instead.

**Tools (Smart UV):**
```python
bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
```

**Tools (Manual Seams):**
```python
import bpy, bmesh
obj = bpy.data.objects["YourObject"]
me = obj.data
bm = bmesh.new()
bm.from_mesh(me)

# Mark edges at ~90° corners as seams
for e in bm.edges:
    if e.calc_face_angle(0.0) > 1.57:  # ~90 degrees in radians
        e.seam = True

bm.to_mesh(me)
bm.free()
bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.02)
```

---

### Rule 3 — PBR Material Workflow: Base Color + Roughness + Metallic

**PBR Components:**
1. **Base Color** — the surface's albedo (color)
2. **Roughness** — how glossy it is (0 = mirror, 1 = matte)
3. **Metallic** — whether it's metal (0 = non-metal, 1 = metal)

| Before ❌ | After ✅ |
|---|---|
| Base Color only → no roughness → looks like plastic | Base Color + Roughness 0.8 → looks like wood |
| Metallic = 0.5 → not realistic (metal should be 0 or 1) | Metallic = 1.0 for metal, 0.0 for non-metal |

🚩 **Red flag:** About to set Metallic to 0.3–0.7 → wrong; use 0 (non-metal) or 1 (metal) only.

**Common Material Presets:**

| Material | Base Color | Roughness | Metallic |
|----------|-----------|-----------|----------|
| Wood | [0.6, 0.4, 0.2] | 0.8 | 0.0 |
| Metal (iron) | [0.5, 0.5, 0.5] | 0.3 | 1.0 |
| Gold | [1.0, 0.85, 0.3] | 0.2 | 1.0 |
| Plastic | [0.8, 0.2, 0.2] | 0.6 | 0.0 |
| Stone | [0.4, 0.4, 0.4] | 0.9 | 0.0 |
| Glass | [0.9, 0.9, 0.9] | 0.0 | 0.0 |

**Tools** (an MCP tool call, not Python):
```
blender_set_material(target="YourObject", base_color=[0.6, 0.4, 0.2], roughness=0.8, metallic=0.0)   # RGB 0-1
```

---

### Rule 4 — Texture Resolution Budget: save texture memory

**Budget guidelines for Roblox** (Roblox downscales any texture larger than 1024×1024, so never author above that):
- 1024×1024 — hero asset (the maximum)
- 512×512 — standard prop
- 256×256 — small repeated element

| Before ❌ | After ✅ |
|---|---|
| A chair uses a 4K texture → downscaled to 1K anyway, bigger upload | A chair uses a 512 texture → fast, looks good enough |
| Every object has a unique texture → memory blows up | Tiling textures + trim sheets → saves memory |

🚩 **Red flag:** About to create an image larger than 1024×1024 → stop and drop to 1024 or less.

**Best practices:**
- Use tiling textures for large flat surfaces (floors, walls)
- Use trim sheets for repeated elements (windows, doors)
- Use an atlas texture for small props (combine several objects into one sheet)

---

## Texturing Workflow

### Step 1: UV Unwrap

```python
import bpy

obj = bpy.data.objects["YourObject"]
bpy.context.view_layer.objects.active = obj
obj.select_set(True)

# Enter Edit mode
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')

# Smart UV (quick)
bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)

# Or Manual Seams + Unwrap (controlled)
# 1. Mark seams first (see the example in Rule 2)
# 2. bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.02)

bpy.ops.object.mode_set(mode='OBJECT')
```

### Step 2: Apply Material

```
blender_set_material(target="YourObject", base_color=[0.6, 0.4, 0.2], roughness=0.8, metallic=0.0)
```

### Step 3: (Optional) Bake Texture

**Use when:** You need to export a procedural texture as an image.

Baking needs the Cycles engine and can take longer than the 30 s call timeout. Start at 512×512, and if the call times out, check with `blender_get_tree` before retrying (Blender keeps working).

```python
import bpy

obj = bpy.data.objects["YourObject"]
mat = obj.data.materials[0]
bpy.context.scene.render.engine = "CYCLES"

# Create an Image Texture node as the bake target
img = bpy.data.images.new("BakedTexture", width=512, height=512)
img_node = mat.node_tree.nodes.new('ShaderNodeTexImage')
img_node.image = img
img_node.select = True
mat.node_tree.nodes.active = img_node

# Bake
with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'})

# Feed the baked image into the material so the glb export embeds it
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
mat.node_tree.links.new(img_node.outputs["Color"], bsdf.inputs["Base Color"])

# Save the image to an absolute path (an unsaved .blend has no "//" folder)
img.filepath_raw = bpy.app.tempdir + "baked_texture.png"
img.file_format = 'PNG'
img.save()
```

---

## Common Mistakes → How to Fix

### 1. UV Stretch/Distortion
**Mistake:** Unwrap without looking at the UV layout → texture stretches
**Fix:**
- Use `bpy.ops.uv.average_islands_scale()` so every island has the same texel density
- Or adjust island scale by hand in the UV Editor

### 2. Seams Visible in the Texture
**Mistake:** Bad seam placement → seam lines are obvious
**Fix:**
- Place seams where they're hidden (the back, corners, underneath the object)
- Increase `island_margin` in Smart UV to reduce texture bleeding

### 3. Procedural Texture Doesn't Show in Roblox
**Mistake:** Use a Noise/Voronoi texture → export → Roblox doesn't support it
**Fix:** Bake the procedural texture to an image before export (see Step 3)

---

## Tools Quick Reference

| Task | Tool |
|------|------|
| UV unwrap (smart) | `blender_execute_python("bpy.ops.uv.smart_project(...)")` |
| UV unwrap (manual) | `blender_execute_python("bpy.ops.uv.unwrap(...)")` |
| Apply material | `blender_set_material(target, base_color, roughness, metallic)` |
| Bake texture | `blender_execute_python("bpy.ops.object.bake(...)")` (Cycles; mind the 30 s timeout) |
| Check UVs exist | `blender_execute_python("print(len(bpy.data.objects['X'].data.uv_layers))")` |

---

## Example: Wood Chair with Texture

1. UV unwrap with `blender_execute_python`:
   ```python
   import bpy
   obj = bpy.data.objects["Chair"]
   bpy.context.view_layer.objects.active = obj
   obj.select_set(True)
   bpy.ops.object.mode_set(mode='EDIT')
   bpy.ops.mesh.select_all(action='SELECT')
   bpy.ops.uv.smart_project(angle_limit=66.0, island_margin=0.02)
   bpy.ops.object.mode_set(mode='OBJECT')
   print(len(obj.data.uv_layers), "uv layer(s)")
   ```
2. Apply the wood material, then export:
   ```
   blender_set_material(target="Chair", base_color=[0.6, 0.4, 0.2], roughness=0.8, metallic=0.0)
   blender_export_to_roblox(target="Chair", path="chair_textured.glb")
   ```
3. Have `roblox-builder` screenshot the import in Studio to judge the look.

---

**Summary:** Always UV unwrap first → choose Smart UV or Manual Seams → PBR workflow (Base + Rough + Metal) → keep texture resolution lean ✅
