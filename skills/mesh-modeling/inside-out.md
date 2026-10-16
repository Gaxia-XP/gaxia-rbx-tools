# Inside-out meshes: one-sided faces on purpose

Roblox draws each mesh face from its **front side only**. The front is the side its normal points to: the corners go
counterclockwise when seen from that side. From behind, a face is not drawn at all. `flip` turns faces around, so a
shape can hide the faces nearest the camera and show the far ones from the inside. Four tested uses:

| Use | What the player sees | Recipe |
|---|---|---|
| Cutaway room, diorama, doll's house | the walls and ceiling nearest the camera vanish from every angle; the far walls, floor and props inside stay | A |
| Cartoon outline | a dark rim around the silhouette, and where pieces cross | B |
| One-way wall, peek window | solid from the front, invisible from behind | C |
| Crystal, gem, ice | facets with depth through a glass shell | D |

Tested in Studio 2026-10-16 (Roblox-MCP 7.13 plugin): all four look as described in Edit mode, and a published flipped
mesh (a Mesh asset) still renders inside out.

## Rules (each is pass/fail)

1. **Color before you flip.** `where: {side: …}` picks faces by their normal, so after a flip `left` picks the right
   wall and `bottom` the ceiling. Put every `paint {where: {side}}` before the `flip`, or use `where` boxes.
2. **`DoubleSided` stays `false`** (the default for mesh parts). `true` draws both sides and the effect is gone (the
   cutaway box turns solid). Check it with `explore inspect … properties ["DoubleSided"]`.
3. **Nothing sits on a face of the flipped shell.** A floor face at the ground's height fights the ground and
   disappears: lift the shell 0.05 studs above what it stands on (center y = ground + 0.05 + height/2).
4. **Helper shells don't touch the game**: an outline or inner crystal shell gets `CanCollide false`, `CanQuery false`,
   `CastShadow false` (in `properties` on the `create`).
5. **Look from two opposite sides.** Take the preview, then `view camera` from the opposite side (`front`/`back`, or
   swap x and z of the position) and take it again. Each recipe below says what each side must show.
6. **Publish it to keep it.** Like every `mesh` part, it shows as a box in playtests and live games until
   `mesh publish` (ask the user first). The flip survives publishing.

## A. Cutaway room

```json
{"action": "create", "space": "world", "shape": "box", "size": [10, 7, 10], "position": [0, 3.55, 0],
 "name": "CutawayRoom", "color": [235, 220, 190], "smooth": "flat",
 "ops": [
   {"op": "paint", "color": [150, 100, 60], "where": {"side": "bottom"}},
   {"op": "paint", "color": [120, 170, 200], "where": {"side": "back"}},
   {"op": "paint", "color": [200, 140, 140], "where": {"side": "left"}},
   {"op": "flip"}]}
```

Furniture inside is ordinary parts standing on the floor (floor top = 0.05). Pass: from above at any angle you see
the floor and the two or three far walls, never the near walls or the ceiling; from the opposite corner the other walls
show. Not tested yet: walking inside (the default collision is a box; try `collision: "precise"`), and how players'
cameras behave inside.

## B. Cartoon outline (inverted hull)

Build the prop, then a copy of it, puffed out and flipped, in a dark color:

```json
{"action": "create", "space": "world", "from": "Workspace.Body", "name": "BodyOutline",
 "ops": [{"op": "inflate", "amount": 0.12}, {"op": "flip"}, {"op": "paint", "color": [20, 15, 25]}],
 "properties": {"CanCollide": false, "CanQuery": false, "CastShadow": false, "Material": "SmoothPlastic"}}
```

`amount` is the line width in studs: 0.08–0.15 for a 5-stud prop, about 2–3% of its height. Pass: a dark rim of even
width all around the silhouette in the front and side views, and a line where an added piece (a nose, an arm) crosses
the body; no dark patches on the body's face. A rim missing on one side means the copy moved: `from` keeps the source's
pivot, so give no `position`. If the prop moves or is animated, weld the outline to it.

## C. One-way wall

A box wall with every face but the front one deleted. Delete only the back and the slab's thin edge faces still face
out and show from behind as lines:

```json
{"action": "create", "space": "world", "shape": "box", "size": [8, 5, 0.6], "position": [0, 2.5, 0],
 "name": "OneWayWall", "color": [90, 110, 90], "smooth": "flat",
 "ops": [{"op": "delete", "where": {"side": "front", "invert": true}}]}
```

Pass: from the front (-Z) a solid wall; from behind (+Z) nothing, not even its edges. Its shadow still falls on the
ground; add `"properties": {"CastShadow": false}` when the shadow would give it away. The part comes out 0.001 studs
thick; whether it still stops players wasn't tested. Use it for a peek window into a room, a wall the camera looks
through in a side-on game, or a hidden-room reveal.

## D. Crystal

A faceted glass shell, and inside it a flipped, slightly smaller copy that shows its far facets:

```json
{"action": "create", "space": "world", "shape": "sphere", "kind": "ico", "detail": 1, "size": [3, 5, 3],
 "position": [0, 2.5, 0], "name": "Crystal", "color": [120, 220, 255], "smooth": "flat",
 "properties": {"Transparency": 0.45, "Material": "Glass"}}
```

```json
{"action": "create", "space": "world", "from": "Workspace.Crystal", "name": "CrystalCore",
 "ops": [{"op": "scale", "factor": 0.94}, {"op": "flip"},
         {"op": "gradient", "axis": "y", "stops": [[0, [30, 60, 160]], [1, [140, 240, 255]]]}],
 "properties": {"Transparency": 0, "Material": "SmoothPlastic", "CanCollide": false, "CanQuery": false, "CastShadow": false}}
```

The copy comes out opaque (the result warns that the Transparency isn't kept): that's what you want here. The
result's `ops` list has no `gradient` entry; the colors are applied all the same. Pass: through
the glass you see the back facets, lit and colored, and the gem looks deeper than a plain sphere.

## Blender meshes

Flip in Blender (Edit Mode → Mesh → Normals → Flip) and export as usual. Roblox's import ignores glTF's
`doubleSided` material flag (a Blender export with `doubleSided: true` came in as `DoubleSided false`), so rule 2 still
holds. Not tested yet with a flipped Blender mesh; check it with rule 5 after importing.

## The same thing by accident

A prop you can see into, that "shows the color of its far side", was built with its faces wound inward: usually mesh
data typed by hand (`run` code, an EditableMesh from data) with the corners clockwise. Fix it with `{op: "flip"}` on
those faces, and check rule 5.
