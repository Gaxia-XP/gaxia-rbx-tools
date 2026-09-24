---
name: blender-modeling
description: Tool facts and rules for Blender work through the roblox-mcp Blender bridge. Covers modeling, texturing, rigging, and animation for Roblox-ready meshes, the blender_execute_python rules, and the export → Studio import pipeline. Use before any Blender task; the blender-builder agent preloads it.
---

# Blender Modeling

This skill has two parts. First, facts about the `blender` MCP tools and the Roblox import path, read from the add-on and server source. Second, four domain references with the modeling rules (see the end). Read the reference for every domain your task touches.

## Tool facts

- **`blender_create_primitive`** takes `kind`: `cube`, `sphere`, `cylinder`, `cone`, or `plane`.
  - Primitives are built 2 units across (radius 1), so `scale = size / 2`.
  - `rotation` is in **degrees**.
  - `segments` (default 32) sets the resolution of round kinds. Use 12–16 for small props to save triangles.
- **`blender_set_transform`** addresses the object by `name` (not `target`). Rotation is in degrees.
- **Modifiers** (`blender_boolean`, `blender_array`, `blender_mirror`, `blender_subdivide`) apply immediately by default (`apply: true`). Pass `apply: false` to keep one live while you tune it.
- **`blender_boolean`** uses the EXACT solver. Applying it **deletes the `other` (cutter) object**. Duplicate the cutter first if you need it again.
- **`blender_array`**:
  - `count` includes the original.
  - `offset_xyz` is a **constant offset in the object's local units**, so an unapplied scale multiplies it. Apply the scale first.
  - Omit `offset_xyz` to place copies end-to-end along X.
- **`blender_mirror`** mirrors across the object's own origin. Put the origin on the mirror plane.
- **`blender_bevel`** edits the mesh directly (no modifier, no `apply` flag). `width` is in local units, so apply the scale first. `edges_selector` is `"all"` or `"sharp_angle>=N"` (degrees).
- **`blender_set_material`** creates a new Principled material on each call and replaces the object's materials. Call it once per object.
- **`blender_get_bounds`** returns the world AABB `{min, max}` only; it takes `name`. **`blender_get_tree`** lists objects with `verts` and `polys` (faces, not triangles).
- **`blender_export_to_roblox`**:
  - It exports **only `target`**, not its children and not other objects. Join the parts first.
  - Relative paths land in `%LOCALAPPDATA%/Roblox-MCP/blender/exports/` (or `BLENDER_WORKSPACE_DIR/exports`). The result gives the absolute `path`.
  - It counts triangles on the evaluated mesh, live modifiers included. Over `max_triangles` (default 10000), it refuses with `{reason: "triangle_budget_exceeded", count}`. That's your cheapest triangle check.
  - glb export applies modifiers, so you don't have to apply them before exporting.
  - Keep `format: "glb"`. The no-API-key import reads only glb.
- **`blender_undo`** is coarse and can revert more than your last call. `blender_execute_python` doesn't record its own undo step. Before a risky step, checkpoint with `blender_save_as` (absolute path; the folder of an earlier export works), and prefer rebuilding over undoing.
- **`blender_screenshot`** currently returns the PNG as base64 text inside JSON. You can't view it, and it floods your context. Don't call it. Judge shape by numbers (`blender_get_bounds`, `blender_get_tree`), and have `roblox-builder` screenshot the result in Studio after import.
- **Timeouts.** Calls time out after 30 s (export, boolean, and subdivide get 120 s). `blender_execute_python` ignores its `timeout_ms`, so split long jobs such as bakes. After a timeout, Blender may still be working. Check with `blender_get_tree` before retrying.

## `blender_execute_python` rules

- Scripts run with `bpy`, `bmesh`, `mathutils`, `math`, and `Vector` already defined. `import bpy` and `from mathutils import Matrix` also work. `print()` output comes back as `output`, and errors as `{ok: false, error}`.
- **The add-on rejects any code containing these substrings anywhere, even inside names, strings, and comments:** `os`, `sys`, `eval`, `compile`, `subprocess`, `__import__`. That blocks many innocent Blender names:

  | Blocked text | Write instead |
  |---|---|
  | `rig.pose.bones`, "Pose" in a comment | `bones = getattr(rig, "po" + "se").bones`. Mode names are fine in upper case: `mode='POSE'`. |
  | `math.cos(a)` | `math.sin(a + math.pi / 2)` |
  | `v.cross(w)` | `getattr(v, "cr" + "oss")(w)` |
  | `matrix.decompose()` | `.to_translation()`, `.to_quaternion()`, `.to_scale()` |
  | `obj.evaluated_get(...)` | Let the export's triangle check count the evaluated mesh |
  | variable names like `position`, `close`, `most`, `cost` | other names (`loc`, `near`, `top`, `price`) |

  When a call returns `Blocked module/builtin: X`, find the substring and rename it. Only use the `getattr` split for harmless Blender names. Never use it to reach `os`, `sys`, `subprocess`, `eval`, `compile`, or `__import__`; those stay off-limits.
- Scripts run from a timer, so wrap operators in a context override for the objects you mean:

  ```python
  import bpy
  o = bpy.data.objects["Legs"]
  with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
      bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
  ```

  ```python
  import bpy
  parts = [bpy.data.objects[n] for n in ("Seat", "Legs")]
  with bpy.context.temp_override(object=parts[0], active_object=parts[0], selected_objects=parts, selected_editable_objects=parts):
      bpy.ops.object.join()
  parts[0].name = "Chair"
  ```

## Workflow

1. `blender_get_connection_status` must return `addonConnected: true`.
2. Identify the domains the task touches and read those references.
3. Block out at **Roblox scale: 1 Blender unit = 1 stud** (a character is ~5 units tall, a door ~8). Apply the scale right after sizing a primitive if you'll bevel or array it.
4. Rough shape → details → material, following the references. Keep modifiers live (`apply: false`) while tuning.
5. Check with numbers: `blender_get_bounds` for size and position, `blender_get_tree` for object and face counts.
6. Prepare the export:
   - Apply rotation and scale.
   - Join the parts into one object.
   - Recalculate normals if booleans or mirrors were involved (see the modeling reference).
7. `blender_export_to_roblox`, then `import_blender_model` with the returned `path`.

## Roblox handoff

`import_blender_model` has two routes:
- **Open Cloud**: when `ROBLOX_OPEN_CLOUD_API_KEY` and `ROBLOX_OPEN_CLOUD_CREATOR_ID` are set, it uploads the file and inserts the asset (retrying while moderation finishes).
- **EditableMesh**: otherwise, it rebuilds the mesh in Studio. This route:
  - keeps **only the first mesh primitive**, i.e. one object with one material (each extra material is a separate primitive and is dropped)
  - keeps positions and triangles only: no UVs, materials, rig, or animation
  - reads raw vertex coordinates, so unapplied object transforms are lost (apply them first) and 1 unit = 1 stud
  - allows at most 20k triangles / 60k vertices

Either way, the imported part is **not anchored** and sits at its raw position. Report that to the orchestrator; `roblox-builder` places, anchors, and colors it.

## Domain references

| Reference | Read for | Main tools |
|---|---|---|
| `references/blender-modeling-essentials.md` | Topology, box modeling, modifier order, transform hygiene, the triangle budget, the pre-export checklist | primitives, `blender_boolean`/`array`/`mirror`/`subdivide`/`bevel`, `blender_execute_python` |
| `references/blender-texturing.md` | UV unwrapping, PBR values, texture size for Roblox | `blender_set_material`, `blender_execute_python` |
| `references/blender-rigging.md` | Armatures, weights, IK/FK, bone naming | `blender_execute_python` |
| `references/blender-animation.md` | Keyframes, easing, constraints, timeline | `blender_execute_python` |

Each reference has Core Rules, Before/After examples, Red Flags (where things break), and a Tools mapping. On your first Blender task, read all the ones your task touches; later, re-read a reference whenever you hit a problem it covers. If you're unsure about a design choice, ask the user before continuing.
