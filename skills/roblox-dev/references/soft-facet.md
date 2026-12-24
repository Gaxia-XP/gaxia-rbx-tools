# Soft Facet: faceted meshes with baked soft edge lines

This is the mesh style the owner approved for Fable Runners on 2026-10-16. Dozens of meshes were built or baked in it and are in the place.
- Look: visibly faceted pastel toy shapes, with a soft light line along every convex edge.
- When to use it: only when a project adopts the style. Otherwise the default is the smooth toy style (`working-rules.md` §3).
- Worked example (tales-runner):
  - `docs/Design-EdgeStyle.md` holds the spec, the numbers and §8, the build guide.
  - The tools are `tools/blender/fr_mesh.py`, `softfacet_course.py`, `softfacet_b4.py`, `softfacet_p2.py` and `bake_edge_style.py`.
  - Each batch has a README under `docs/production/edge-style/<batch>/` with its review rounds.

## 0. Owner rule: every Soft Facet mesh gets baked white edges (2026-11-16)
The owner asked why the obby-for-robux lobby meshes had "no rounded white edges". Most of them had been uploaded flat on the shared palette, with no bake. After an A/B/C sample sheet (A flat now, B baked lines, C a light bevel strip in the geometry) the owner picked **B for every piece, the castle included**, and then made it the rule: "ให้ทำขอบขาวแบบนี้ทุกครั้ง".
- **Never ship a Soft Facet mesh flat on the palette.** Every mesh is baked with light edge lines, whatever its size or shape. This replaces the "no bake" row in §4 and the lineless dense bakes.
- **Style** (`bake_edge_style.py`): `--min-bend 15 --full 35 --ridge 0.55 --glow 0.35 --spread 2 --min-face 5 --width 0.02 --max-width 0.22`. These lines are wider and whiter than the old defaults. With the default glow 0.8, the halo caps left dotted ticks along candy-cane tubes.
- **Round lobes** (cotton candy, cloud puffs): `--min-bend 25 --full 45 --ridge 0.4`. The style preset draws a grid over every lobe row.
- **Texture size ladder.** Roblox caps a MeshPart texture at 1024, so a big mesh can only get more texels by being split. Per mesh:
  1. Bake at 512. Keep it if ≥ 70 % of faces are wide enough for lines.
  2. Otherwise bake at 1024 and apply the same test.
  3. Otherwise split the mesh into K chunk MeshParts (K = 2, 4, 6, 8), each with its own 1024 texture. Group whole loose parts by area-weighted k-means on their centres. A one-piece mesh, such as a rainbow arc, is grouped by faces.
  4. Stop at the first K whose chunks average ≥ 70 %.
- **Example:** the 77-stud castle had 4 % of faces wide enough at 1024, 55 % at 4 chunks and 70 % at 6.
- **Texture budget.** Report the texture count to the owner before the upload.
  - The lobby's 52 meshes came to 121 textures at first. Taking fewer chunks where more gained little cut that to 82, of which 25 are 512.
  - A dense piece whose faces stay tiny even when split, such as icing sign frames, stays one 1024 texture. White icing hides the lines anyway.
- **Chunks keep the source origin.** At the swap, the old part stays as the invisible collider. Each chunk is placed as a visual-only MeshPart at its bounds centre in the source frame.
- **Gate:**
  - one before/after tile pair per mesh;
  - close-ups of a small and a big piece;
  - the texture count.
- **Tools** (obby-for-robux, `art/lobby-mesh/tools/`): `bake_all_edges.py` (the ladder), `split_chunks.py`, `gate_edges.py`. The rejected bevel option C is `edge_bevel.py`. Bevelling every edge of 15° or more striped round tubes and took the castle from 9k to 64k tris.

## 1. What makes the look
| Part | How it gets into the game |
|---|---|
| Real facets | Flat-shaded geometry. Roblox shades smooth unless the mesh's normals are split, so clear the imported custom normals and shade flat before export |
| Soft light ridges | Baked into a per-mesh texture: a narrow core on each convex edge plus a halo that fades out. The bend sets the strength |
| Faint dark valleys | Baked: concave edges ≥ 10° get a light darkening. Shallower ones get nothing, because they read as dirt |
| Pastel palette | The faces keep the source palette colours. Lines only lighten or darken them |

The Blender Workbench preview (cavity + outline) is not the game. Judge the look from a game-like render (EEVEE, sun, sky ambient, no cavity or outline), and after a test upload, in Studio.

## 2. Geometry rules
- **Two kinds of edges:**
  - Flat areas are coplanar quads (0°, so no line).
  - The edges meant to be seen bend **12–35°**. Aim for a mesh-wide bend p75 ≥ 18°.
- **Rebuild, don't bake:** a mesh whose bends are all 2–8° (dense or noisy organic shapes) bakes into grain or a mosaic. Rebuild it, or leave it smooth.
- **Not over ~40° everywhere:** that reads as hard low-poly. The owner rejected a coarse 6–8-segment saturated pilot.
- **Mid segment counts:**
  - Round things 12–16 around, with 6–10 rows on a prop.
  - Faces about 1/12–1/16 of the model's size.
  - Every face at least ~10 texels wide at the bake resolution.
- **Ribbed shells:** one crest and one crease column per rib, so 12 ribs need 24 around. Deep creases (≥ ~25°), and bake with `--min-bend 12`.
- **Colour edges come from geometry, on row or column boundaries.**
  - A cut inside a face row colours a quad's two triangles differently and draws a jagged star.
  - A colour change inside one UV island bakes as teeth.
- **Stripes and swirls (candy canes, helical columns) follow quad diagonals on untwisted rings** (obby-for-robux 2026-11-08). Per-face stripe paint gives stair steps, and twisting the rings into a helix gives folded faces, a sawtooth outline and teeth on the stripe edges; both were rejected. Space flat rings one column width apart (45° stripes), split each quad on its diagonal (i, c) → (i+1, c+1), and colour its two triangles by helical band (c − i) and (c − i − 1), so each stripe edge is a chain of quad diagonals (obby `art/lobby-mesh/tools/lb_kit.py`: `candy_tube`, `hook_path`). Dome swirls work the same on latitude rings. Glass domes: Transparency 0.8 and an icosphere at subdivision 3 (subdivision 2 reads lumpy through glass).
- **Locked gameplay colours** never go on decor. The bake's guard keeps lines from bringing a colour within 40 RGB of a locked colour.

## 3. Building a mesh in code
Build it in Python against a small mesh kit, not by hand, so every rule above can be measured.
- **The kit:** a `Mesh` class that accumulates faces in Roblox local space (x right, y up, front −Z).
  - Map a point into Blender with R(x, y, z) → B(x, −z, y). The glTF exporter with `export_yup=True` maps it back, so the GLB is in Roblox local coordinates.
  - In Blender renders, the Roblox front is Blender +Y.
  - Each face's UVs sit on one swatch centre of a shared palette PNG.
  - A per-face int layer marks smooth vs flat.
- **One builder file per batch:**
  - `TARGET = {name: (min, max)}`: the Roblox-local bounds of the mesh being replaced.
  - `MODELS = {name: build(m)}`, plus an optional `DETAIL` (segment scale) and `KEEP_SMOOTH` (Neon glow parts).
- **Per model:**
  1. Build.
  2. Force every face flat. The rounded primitives default to smooth.
  3. Finish: weld within 0.0005, recalculate normals.
  4. `normalise()` to `TARGET`.
  5. Measure the bends.
  6. Export.
  7. Print one `BUILT` line (tris, bend p50/p75, % under 4°, fit scale x y z) into `build-log.txt`.
- **Fit to the old bounds.** `MeshPart:ApplyMesh` keeps the part's Size, so exact bounds keep every part's fit, collider and children.
  - Fit scale is how far `normalise()` had to stretch the build.
  - Aim within ~3 %. Further off means the shape is wrong: reshape it. A pad 18 % short stretched to 1.22 and read wrong.
  - Fit per axis. An old bound may come from spline overshoot, or new trim (a wider skirt) may widen the build: fit those axes naturally (centre only, scale 1) and list them in the builder. Otherwise the gameplay-relevant parts move (a gazebo's columns left the old collider circle at 1.2 % shrink).
  - Bend stats: `math.degrees(e.calc_face_angle(0))` over the edges that have two faces.

| Shape | Piece | Settings that worked |
|---|---|---|
| Turned: pots, bells, caps, stems, teardrops | Lathe from a hand-listed profile, one ring per visible bend | 12–16 around, 6–10 rows. Spline-smoothing the profile adds rings with low, even bends (rule 2) |
| Leaning trunks, stumps | Ring stack: lathe rings with their own centres | 10 around |
| Bushy masses: canopies, bushes, round clouds | `cluster_canopy`, below | 24 × 12 for one tree; 14 × 8 for small clumps |
| Wide flat-bottomed clouds (2.5 : 1 and wider) | Overlapping UV-ellipsoid lobes, each cut flat at the base, each with its own yaw | 12–14 around for domes, 9 for small puffs; ~660–720 tris for a 5-lobe cumulus. `cluster_canopy` flattens the bumps and crumples along the base here, and a base slab under the lobes reads as a ledge |
| Small spheres | Icosphere: subdivision 1 below r 0.35, 2 above | A UV sphere reads as a disco ball; subdivision 1 on a big ball reads as a cut gem |
| Frosting, drips under a roof or rim | One skirt band: a lathe whose bottom ring has 6 columns per drip (2 gap, shoulder, 2 tips, shoulder) | Separate drip blobs read as crystals. Hang the skirt outside any rim it should cover |
| Snow drifts, flat-bottomed caps | Flat-bottom UV blob | ≥ 10 segments; 6 reads as arrowheads |
| Branches, twigs | Flat swept tube | 6 around branches, 5 around twigs |
| Slits, cracks, carved faces | Octahedron lozenge (4 around, 2 rows) set into the surface | Painting whole faces reads as big blocks |
| Spots, sprinkles, eyes | Ray-cast the mesh built so far (BVHTree), then place a flattened ellipsoid on the hit | Turn the hit normal toward the ray, or the detail gets buried |
| Glints | Paint the one face nearest the highlight | A raised disc reads as a hole from the front |

**`cluster_canopy`: one faceted mass from a union of spheres.**
- Cast rays from one origin over a UV-sphere grid. Each ray blends its sphere exits with a p-norm: `(Σ tᵢ^p)^(1/p)`, p = 18.
- A hard max crumples where the creases cross the grid, and p = 8 melts the lobes into a dome.
- Put the gaps between lobes on grid columns. A hexagonal lobe pattern gets a 15° turn, so x and z fit alike.
- Crown spheres go first. For each column, bisect for the crown crease and put one ring exactly on it, then smooth that angle round the circle (a ring that follows the crease exactly shows teeth).
- Split each quad along its outer diagonal. A fixed split folds some quads inward, and those catch streaks.
- Squash or stretch the result with a vertex-mapping proxy instead of moving the spheres.
- Free lobes whose creases cross the grid diagonally crumple. Separate blobs read as a pile of balls.

## 4. The bake
Bake script steps:
1. Join and apply transforms, then **weld coincident vertices**. A flat-shaded GLB arrives with every face split off, and without the weld no lines get drawn.
2. Make a new UV with smart project and `correct_aspect=False`. Split the islands at every source-colour change, then repack.
3. Resample the source texture per face.
4. Draw the line profile on every edge past the thresholds.
5. Dilate 8 px.
6. Apply the locked-colour guard.
7. Clear the custom normals, shade flat, and export the GLB plus `<name>_Edge.png`.

| Mesh kind | Options |
|---|---|
| Hard toys | Defaults: ridge 0.35, valley 0.2, min-bend 2°, full 24°, min-face 10 px |
| Ribbed shells | `--min-bend 12` |
| Round and organic meshes (bushes, pines, canopies) | Dense preset `--min-bend 25 --ridge 0.2`. The full-strength bend must sit above min-bend: an upside-down fade range silently drew no lines on 33 approved bakes. The owner approved those lineless; their reproducible form is `--ridge 0 --valley 0`. Since §0, round lobes use `--min-bend 25 --full 45 --ridge 0.4` instead |
| Long thin meshes (bridges, arches, trims, posts) and small multi-colour parts | **Superseded by §0 (2026-11-16): bake them too, splitting into chunks if needed.** Old note: no bake. Faces 1.7–4 px wide in the atlas get almost no lines (2–23 % qualified on 21 step-3 meshes), long faces streak, and the locked-colour guard mottles small gold parts. Upload the flat-shaded GLB on the shared palette texture (0 MB new memory). A lineless dense bake renders the same, so those can move to the shared texture too |

Checks for every bake:
- **Edges past min-bend** isn't near zero.
- **Texture colour count:** a lineless bake has exactly one colour per swatch. The log's "faces wide enough for lines" counts faces even when no line is drawn, so it can't tell you.
- **Texture coverage** ≥ ~40 %.
- **Resolution:** 512 vs 1024 rendered from 3 angles. Only meshes that render the same go to 512; many small colour islands bleed specks at 512.

## 5. Cost and the phone budget
- **Per mesh:**
  - One unique texture: 1024² is ≈ 4 MB uncompressed, and 512² is a quarter of that. Copies of a mesh share it.
  - Vertices ×3–4.
  - Two uploads: the mesh and the image.
- **Rebuilds cut triangles a lot.** A dense smooth tree went from 3.7k to 540; one batch went from 582k to 114k on 169 parts.
- **A rebuild never adds triangles.** Report tris old → new and tris × copies.
- **Hubs:** Roblox draws meshes at full detail within ~250 studs, so in a hub nearly every mesh counts per view. Cut the meshes that are in every view first; on the Fable Runners lobby that was a 106-part cloud ring at 341k.
- **Measuring:** see the `Stats.SceneTriangleCount` lesson (2026-10-17) in `LESSONS.md`.

## 6. Gate loop for a batch
Every step comes from the owner's self-review standard (`working-rules.md` §2a):
1. **Build log:**
   - Bend p50 of the visible surface 12–36°. Flat tops and trunk bottoms may sit under 4°.
   - Fit within ~3 %.
2. **Bake**, then run the checks in §4.
3. **Square tiles per mesh:** now in game | new baked | close-up now | close-up new.
4. **Self-review, round by round.** Write a Round | Defect | Fix table, fix and re-render until a round finds nothing. Then:
   - five sides with backface culling, undersides and joins
   - kit renders of multi-part and glow pieces
   - profiles against the old mesh from the side
   - the colour check
5. **Glow parts:** a `*_Glow` part that follows a rebuilt surface gets rebuilt on the new surface. It stays smooth, untextured Neon.
6. **In-place "now" shots,** a compare sheet and a README.
   - README contents: models table, review table, colour check, swap plan, owner questions.
   - Then the owner gate.
7. **After approval:**
   - Upload.
   - Upload each baked GLB as one group `Model` asset: its embedded `_Edge` texture comes along, so one upload gives the MeshId and the TextureID.
   - The upload arrives **turned 180° about Y**: place it with `CFrame.Angles(0, math.pi, 0)` and check asymmetric pieces with a probe or a front shot (LESSONS 2026-10-22).
   - Walkable curved meshes (arched bridges) stay visual-only. Players walk on invisible tangent boxes built from the same deck formula.
   - Swap by MeshId: archive the old parts, `ApplyMesh`, restore CFrame/Size. Set RenderFidelity to **Precise**: Automatic LOD speckles the atlas textures at distance (LESSONS 2026-10-22).
   - Walk-check the parts that collide.
   - Take after shots from the same cameras.
