# Aura "rendering trick" pipeline (approved 2026-10-23)

Headless-Blender builder for three Shoulder/Back aura accessories whose look comes from how Roblox renders a
MeshPart, not from alpha or emissive. The playbook (when to use, risks, gates, Studio handoff) is
`../../aura-ugc.md`. Nothing here uploads, imports or publishes.

| Trick | Item | Approved style |
|---|---|---|
| FLICKER: two coincident closed layers with different triangulation z-fight | A Holo Glitch Hearts | `styles/A_holo_glitch_hearts_vmore.json` (14 hearts + 9 sparkles incl. a 4-heart halo, 3,592 tris) |
| SEE-THROUGH (whole shell): every normal inward | B Dream Bubbles | `styles/B_dream_bubbles_vmore.json` (8 bubbles, 3,360 tris) |
| SEE-THROUGH (angle): body-facing half of each shard flipped | C Phantom Crystal Wings | `styles/C_phantom_crystal_wings_solid_outline.json` (3 solid shards per wing, 1,232 tris) |

## Files

| File | What it is |
|---|---|
| `build.py` | Blender. The final builder: geometry, painted 1024 texture atlas (numpy), checks, GLB + FBX export, `.blend`, renders, `<name>_info.json`. Every number is in `PARAMS`; a style JSON is deep-merged over it. |
| `styles/*.json` | The three approved styles. A style only lists keys that differ from `PARAMS` (`name` = output folder and file prefix). |
| `final_sheet.py` | Pillow. One owner sheet (5 views + extras + texture per item) and the image checks → `<out>/final_checks.json`. |
| `variants_sheet.py` | Pillow. One row per variant (`<item>_<variant>` folders) for "one change at a time" comparisons → `<out>/variants_checks.json`. |
| `concepts_render.py` | Blender. Concept stage only: quick renders plus culling ON/OFF proof shots. Keeps the old slab/heart/icosphere code that `build.py` fixed, so never export from it. |
| `concepts_sheet.py` | Pillow. 3×3 concept sheet + image checks → `<renders>/checks.json`. |

## Commands (Git Bash)

```bash
BL="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
S=<skill>/references/scripts/aura            # or your copy in <work>/scripts
OUT=<work>/final                             # any folder; created if missing
"$BL" -b --factory-startup -P "$S/build.py" -- "$OUT" A "$S/styles/A_holo_glitch_hearts_vmore.json"   # ~10 s
"$BL" -b --factory-startup -P "$S/build.py" -- "$OUT" B "$S/styles/B_dream_bubbles_vmore.json"
"$BL" -b --factory-startup -P "$S/build.py" -- "$OUT" C "$S/styles/C_phantom_crystal_wings_solid_outline.json"
py -I "$S/final_sheet.py" "$OUT" "$OUT/final_sheet.png" A=A_holo_glitch_hearts_vmore B=B_dream_bubbles_vmore C=C_phantom_crystal_wings_solid_outline
py -I "$S/variants_sheet.py" "$OUT" "$OUT/variants.png" A_holo_glitch_hearts:vmore,vnew B_dream_bubbles:vmore   # compare variants

# concepts (phase 1)
"$BL" -b --factory-startup -P "$S/concepts_render.py" -- <work>/renders all [params.json]
py -I "$S/concepts_sheet.py" <work>/renders <work>/concepts_sheet.png
```
- `build.py` args: `<out_dir> <A|B|C|all> [style.json]`. `all` with one style JSON builds every item, each with its
  own `name`.
- A style JSON may carry a BOM (read as `utf-8-sig`). Lists replace lists (no per-element merge), so give the whole
  `hearts` / `bubbles` list when you change one piece.
- Sheets exit 1 when an image check fails. Delete stale output folders before a final run.

## Outputs per item: `<out_dir>/<name>/`

| File | What |
|---|---|
| `<name>.glb` | Primary export: mesh centred on its bounds centre, 1 material, embedded 1024² texture, `doubleSided:false`, no emissive. |
| `<name>.fbx` | Same mesh, texture embedded. |
| `<name>.blend` | The render scene (R15 block stand-in + item). |
| `<name>_texture.png` | The opaque painted atlas. |
| `<name>_info.json` | Checks per built variant + export info: `attachment_in_handle_roblox_xyz` is the Handle attachment position. |
| `<name>_{catalog,front,34,side,back}.png` | 800² Eevee renders, backface culling ON (= DoubleSided=false). Catalog hides the dummy. |

A also writes `_34_frame2.png` (aura bobbed 1.5°, camera nudged: the z-fight re-rolls) and the fallback
`<name>_GAP003_fallback.{glb,fbx,blend}` + renders. C writes `<name>_OPTIONAL_solid_outline.*` only when
`variant_solid` is non-empty (the approved C style makes the solid outline the main build instead).

## Main knobs (`PARAMS`)

| Key | Meaning |
|---|---|
| `A.hearts` | `[x, y, z, size, roll°]` from NeckAttachment (Blender axes: +X = character's left, −Y = front, Z up) |
| `A.sparkles` | `[x, y, z, size]` 4-point star slabs |
| `A.heart_segments`, `heart_thickness`, `gap_fallback`, `samples` (keep 1) | heart outline points, slab depth, fallback gap, Eevee TAA samples |
| `B.bubbles` | `[x, y, z, radius, "star"/"heart", subdiv?]`; subdiv default `bubble_subdiv` 3 (320 tris), 2 = 80 |
| `B.core_scale`, `core_thick_k`, `heart_core_segments`, `puff_angles` | puffy core size/depth/resolution |
| `C.feathers`, `C.coverts` | `[angle° from +X toward +Z, length, radius, y offset]` per wing (mirrored) |
| `C.solid`, `C.variant_solid` | feather indices kept solid in the main / optional build |
| `C.root`, `back_tilt`, `rings`, `sides`, `depth_k`, `core_k` | shard root, tilt back, profile rings, cross-section |
| `<X>.colors`, `<X>.atlas` | paint stops (sRGB 0-255) and atlas rects (u0, v0, u1, v1) |
| `<X>.camera` | orbit cameras; `catalog` = raised 22° front for head auras |
| `bounds`, `hair`, `attachments` | Normal/Slender/Classic boxes, thick-hair envelope, stand-in attachment points |

## Verified (2026-10-23, from this folder into a scratch dir)
All three approved styles rebuilt with identical checks, identical Handle attachment offsets, identical texture
PNG md5 and identical GLB binary chunks to the approved files: A 3,592 tris (worst slack 0.045, fallback 0.042),
B 3,360 (0.030), C 1,232 (0.327). Both sheets: `ALL_OK True`.
