# Lane: Models

Props, decor, creatures, buildings, vehicles; sculpted Studio meshes and Blender meshes; replacing blockout art; bringing in someone else's model.

## Intake (ask only what is still unknown)
1. **Style:** the project's style (smooth toy by default; Soft Facet only where the project adopted it), or a reference picture?
2. **Tool and permanence:**
   - a quick Studio `mesh` sculpt (EditableMesh, gone after a restart unless published);
   - a Blender mesh uploaded to the group (needs the owner's upload OK);
   - parts for blockout only.
3. **How many and where:** one hero prop, or a set to place across a zone? Is there a triangle budget for phones?

Soft Facet always means a Blender build, a bake and a group upload (a Studio sculpt can't carry the baked edge texture), so skip the tool question and ask for the upload OK instead.
Make-and-place requests stay in this lane; run the world lane's done checks on the placement (`world.md`).

## Route deeper
| The work is | Load | Read |
|---|---|---|
| Choosing the approach and style | `gaxia-rbx-tools:modeling` | `working-rules.md` (Blender rules), `quality-gates.md` |
| Studio sculpt (rocks, trees, huts, creatures) | `gaxia-rbx-tools:mesh-modeling` | `persistent-meshes.md` (McpMesh boxes after a restart) |
| Soft body, curvy vehicle or hero prop with painted soft shadows, sculpted in Luau | `gaxia-rbx-tools:mesh-modeling` (start from its cactus) | `mesh-modeling/code-models/playbook.md` |
| Blender model, UV, textures | `gaxia-rbx-tools:blender-modeling` | `persistent-meshes.md` (Open Cloud / CreateAssetAsync upload) |
| Soft Facet style (faceted pastel with soft edge lines) | `gaxia-rbx-tools:blender-modeling` | `soft-facet.md` |
| An animated creature (dragon, winged or four-legged monster, boss) | `gaxia-rbx-tools:roblox-creatures` (start from its ice dragon template) | `roblox-creatures/ice-dragon/playbook.md` |
| The same object in many sizes, counts or colours, or a building that grows | `gaxia-rbx-tools:procedural-models` (start from its stall or bridge) | `procedural-models/playbook.md` |
| Replacing part-built art with meshes | `gaxia-rbx-tools:building` | `art-swap.md` |
| A free model or Creator Store asset | `gaxia-rbx-tools:asset-vetting` | — |
| Rigging or animating the model | the motion-fx lane | `motion-fx.md` |
| A model that becomes a UGC item | the ugc-store lane | `ugc-store.md` |

## Plan and verify
- **Plan line:** "Sculpt N props in style S (mesh-modeling); show one first for approval; then batch; overlap + z-fight + plausibility checks; ask before upload (fee/balance)."
- **Done when:**
  - one sample was approved before the batch;
  - shapes are smooth, not faceted, unless the style is Soft Facet;
  - joints are flush and nothing z-fights;
  - the triangle count is reported;
  - uploads are recorded in `models/asset-ids.md`.
