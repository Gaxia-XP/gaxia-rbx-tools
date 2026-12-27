---
name: model-baking
description: "Bake Blender lighting into vertex colors for a static Roblox mesh preview. Diagnose lost color, blue tint, blown highlights, black patches and faceted shading after transfer (เบกสี, สีใน Studio เพี้ยน)."
---

# Model baking

First isolate where the change appears. Compare the reference, the Blender render, the source GLB reimport and the Studio view with the same angle and exposure. Fix shape or material problems at the source. Check [Blender handoff](../blender-modeling/SKILL.md#roblox-handoff) before changing any colors. Geometry-only import discards colors. A different light rig or bloom can shift a correct palette.

## Choose the delivery

- Use the normal material, texture or palette workflow for assets that need dynamic lighting. For a persistent production model follow [persistent meshes](../roblox-dev/references/persistent-meshes.md) and the approved upload scope. Preserve the editable source and base GLB.
- For a model written in Luau, use its own bake: [code-models](../mesh-modeling/code-models/playbook.md).
- Use the following route for an explicitly requested **static, vertex-painted preview** with a fixed lighting look. Light and shadow will stay painted on as it rotates. A white Neon part can compensate for one place's lighting. Measure it first. Keep the map's lighting intact. Baking locally does not grant permission to change Studio or upload anything.

## Offline bake

Run [bake.py](scripts/bake.py) from this folder in a separate Blender process with a trusted, saved scene. This is a local shell task for the main session. It uses file I/O outside the restricted Blender bridge. Keep the source .blend, render, scripts, ramp and settings together. Each run needs a new output directory.

```sh
blender --background --factory-startup --disable-autoexec model.blend --python-exit-code 1 --python scripts/bake.py -- "Display Model" preview-v2 --ramp example
python scripts/check_mesh.py preview-v2
```

- Use a collection of visible, selectable, closed, single-user static meshes in Object mode. Apply modifiers, rotation and scale on a copy. Give each a unique name without dots, one Blender unit per stud, local origins at its intended pivot, and the **same** material reading the POINT color attribute `Paint` by name into Base Color. Use a lit scene. No rigs, image textures, shape keys or independent emissive materials in this helper. Keep lights but remove unrelated occluders in the copy.
- `--ramp example` uses one previous place's calibration. For a new target pass a JSON file of measured outputs instead. See [probe, calibration and artifact checks](references/calibration.md). A repeat bake is needed after changing shape, triangle order, source colors, light or occlusion.
- Expect `geo.json`, `paint.json` and `preview-Studio.glb`. Reimport the GLB in a clean scene. Confirm **per-part** triangle counts, vertex colors and alignment. The compensated GLB can look dark outside the target place. Check the actual preview before promising a match.
- [check_mesh.py](scripts/check_mesh.py) reads the local pair and checks names, budgets, integer data, nonzero triangle area, consistently closed edges and color length. This cannot detect a same-length color permutation, floating components or occluded detail. Use the exact pair from one bake and check physical contact in Blender.
- For an authorized Edit preview pass the checked directory, model path, center and smooth angles to [mesh-modeling](../mesh-modeling/SKILL.md#vertex-painted-preview). For a file-only request stop after verifying the files. Report what was actually tested.
