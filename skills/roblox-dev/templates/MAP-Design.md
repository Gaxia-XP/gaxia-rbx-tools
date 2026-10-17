# MAP-Design — <game name>

Status: draft | owner-approved <date>. Phase 5.2a of `references/production-flow.md`. Nothing is modeled until the owner approves this file.

## 0. Pillars
| Pillar (from GDD.md) | How the map serves it |
|---|---|
| | |

## 1. Style
- Chosen: Stud | Cartoon | Low-poly. Guide: the `building` skill's `references/style-<name>.md`. Its rules hold everywhere; list any exception here with its reason.
- Facet or detail scale, edge treatment, materials allowed, and what is banned (e.g. smooth-shaded meshes, textures, Terrain).
- References: the approved images (`design show` names or file paths), and what to take from each.

## 2. Lighting
Exact values, tried in the real map. Screenshots of the same 3 views under each option, the owner's pick marked.

| Property | Value |
|---|---|
| LightingStyle / ShadowSoftness / GlobalShadows | |
| ClockTime / Brightness / ExposureCompensation | |
| Ambient / OutdoorAmbient | |
| EnvironmentDiffuseScale / EnvironmentSpecularScale | |
| Atmosphere (Density, Offset, Color, Haze, Glare) | |
| ColorCorrection (Saturation, Contrast, TintColor) | |
| Bloom (Intensity, Size, Threshold) | |
| Sky | |

## 3. Palette
- 3-step ramps (shadow, base, highlight), with shadows shifted toward blue or purple and highlights toward yellow:

| Hue | Shadow | Base | Highlight | Used for |
|---|---|---|---|---|
| | | | | |

- Gameplay colours are reserved and never used on decor: list them (safe track, hazard, moving, pads, checkpoint, item box…).
- **Shared palette texture**: one image (e.g. 256 × 256, 16 × 16 swatches) that every mesh UV-maps into. Record its asset id in `models/asset-ids.md`.

## 4. Areas
| Area | Purpose | Entry view (where the player first sees it) | Landmark | How it reads at once | Mood |
|---|---|---|---|---|---|
| Spawn | | | | | |

## 5. Modular kit
Pieces that snap on one grid (e.g. 4 studs): walls, floors, cliffs, fences, rails, trims, path tiles. Each with size, variants and pivot.

| Piece | Size (studs) | Variants | Pivot | Used in |
|---|---|---|---|---|

## 6. Model list
From the Placeholder count (`references/production-flow.md` §5.1). One row per production model; the instance count is how many placeholders it replaces.

| Model | Area | Kit or one-off | Instances | Budget class | Status |
|---|---|---|---|---|---|

## 7. Perf budgets
| Class | Triangles | Texture | Other |
|---|---|---|---|
| Landmark (1–3 per map) | | shared palette, or its own ≤ 1024² | |
| Building | | shared palette | |
| Prop repeated < 20× | | shared palette | |
| Decor repeated ≥ 20× | ≤ 2k (tufts ≤ 100) | shared palette | RenderFidelity Performance, CastShadow off |
| Course piece | | shared palette | collision as simple parts |

Map totals (measured with the method in `references/race-level-design.md`):
- triangles in a typical phone view, and in the whole place;
- MeshPart count and unique MeshIds;
- textures: the shared palette plus at most N unique ones;
- RenderFidelity: Automatic by default, Performance for heavy repeats, never Precise on decor;
- CastShadow off for anything under ~4 studs;
- decor Anchored with CanCollide, CanTouch and CanQuery off; CollisionFidelity Box;
- StreamingEnabled settings, and which models stream Atomic or Persistent;
- live particles in a phone view.

## 8. Vertical slice
The zone, what "final" means there (production models, lighting, tag scripts, a UI first pass, placeholder sounds and effects), its Placeholder count reaching 0, the mobile test, and the owner's approval.

## 9. Open decisions
