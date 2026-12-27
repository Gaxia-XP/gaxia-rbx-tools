# Models sculpted in code: how it works

## The steps and who does what

| Step | What | Where it runs |
|---|---|---|
| Shape | the model's module makes lists of points, faces and colours with `Sculpt` | anywhere Luau runs: it uses only `Vector3` and `Color3` |
| Bake | `bake.py` runs the module in Lune (`dump.lua`), measures in Blender how much light reaches each point, and writes one letter per point into `Shade` | your computer |
| Mesh | `CodeMesh` adds smooth normals, darkens the colours by `Shade`, and makes an `EditableMesh` | Studio |
| Upload | `Workshop.upload` sends each `EditableMesh` as a Mesh asset | Studio, after the owner's yes |
| Game | MeshParts with asset ids, no code | everywhere |

## A shape

```luau
type Shape = {
	points: { Vector3 },              -- Roblox axes: Sculpt.add turned them from z up, +Y front
	faces: { { number } },            -- 3 or more point numbers each, seen from outside counter-clockwise
	colors: { Color3 },               -- one per face
	tints: { [number]: Color3 },      -- a colour for single points, over the face's
	normals: { [number]: Vector3 },   -- exact directions for soft bodies
	shadow: boolean?,                 -- the shadow on the floor
}
```

You rarely touch it: start with `Sculpt.newShape()` and let the helpers add to it. `Sculpt.add(shape, points, faces, color)` takes your own points; pieces are turned the right way round by themselves, by their volume. An inside wall on its own (a slot, a cup) would be turned the wrong way: make it part of one closed list of `rings`.

## The model's table

```luau
const model: Sculpt.Model = {
	shapes = { Body = body, Wheel = wheel, Ground = ground },  -- a function each; it gets the look's name
	looks = { "Mint", "Red" },                                 -- the first is the default
	places = { Wheel = { Vector3.new(-2, 0.9, 0) } },          -- Roblox axes; a list of places = copies
	dress = { Glass = { transparency = 0.55, material = "Glass", castShadow = false } },
	bake = { { parts = { "Body", "Wheel" }, reach = 1.5, strength = 0.75, floor = true } },
}
```

A part with a place is modelled around its own origin and turns about it: the wheel around its axle, the fork around its post. Parts without one share the model's origin on the floor.

## Which helper for what

Signatures are in the comments of `Sculpt.luau`; `Cactus`, `TukTuk` and `FatCat` show each one in use.

| Surface | Helper | Notes |
|---|---|---|
| A box with soft corners: toaster, radio, fridge, case, cushion | `shell` | the outline from above, and how far in it is at each height. Add bands where a dial or a badge will throw its shadow |
| Pots, lamps, hubs, bells, cups, knobs | `lathe` | a profile of (radius, height), one colour per band; end at radius 0 to close it |
| Pipes, rails, whiskers | `tube` | through any points; `r2` thins it towards the end |
| Bars, handles, petals: a section that changes | `sweep` | a (width, depth) at each control point; its ends are flat |
| A closed ring, a rope loop | `cord` | |
| Beads, eyes, knobs | `ball` | |
| Cushions, canopies, awnings, mudguards | `sheet` | a map from (u, v) to a point, with thickness |
| Bodywork: a curved wall with rounded edges, a window hole or an arch | `panel` | outlines spaced with `even`, or it caves in; one hole each |
| Any other tube-like form from outlines of your own | `rings`, then `add` | |
| Flat plates, doors, signs, a mark on a dial | `slab` with `roundRect` | its comment says which x and y face the front, back, sides and top |
| Animals, fruit, anything without edges | `blob` | skins a distance field: see below |
| Mouths, toes, seams on such a skin | `ribbon` | follows the skin |
| Something that sits on such a skin | `stick` | gives the nearest point on it and which way is out |
| Polished metal | `metal` | paints sky, horizon and ground tones over the whole shape, so call it before you add anything that isn't metal. Start with `d3dbe6`, `4c586f`, `9ba6b7` and `reflectance = 0.2`; near-white tones turn into icing in Studio |
| The shadow under the model | `ground` | leave 1.5 studs around the model |

## Soft bodies

A field is a function of x, y, z that is negative inside, 0 on the skin, positive outside. Combine `egg` (an ellipsoid) and `limb` (a tapered capsule) with `melt(a, b, width)`: the wider, the softer the joint. Add bumps by subtracting a small wave from the distance, like the cactus's ribs.

`blob(shape, field, low, high, cell, paint, pose?)` skins it. The box from `low` to `high` must hold the whole body. `cell` sets the detail: a groove or a spot must be at least 2.5 cells wide. Half the cell is four times the triangles. `paint(point, normal)` colours each point, so a border is as soft as one cell; for a sharp one, model an edge there, use a `ribbon`, or make it a part of its own.

Thin parts (ears, fins) break up in the skin. Make them their own shape and sink them in.

## The bake

For every point, 96 rays go out over the half sphere. Each one that hits something within `reach` studs darkens the point, near hits more. `strength` is how dark it can get.

- `reach`: about a quarter of the model's height (cactus 1.1, cat 1.5, tuk-tuk 1.7).
- `floor = true` for everything that stands on the ground.
- `soft = true` evens the shadow out once more: for soft bodies only, it smears hard edges.
- Leave out glass, and small plates close to a wall: they only get smudges.
- A part may stand in several groups: the first one bakes it, in the others it only throws shadow.
- `Ground` is added by itself, last, with all baked parts above it.
- A point inside another piece takes the light of its neighbours, so no black teeth show where two pieces meet.

`Shade` holds the result as text: 64 steps, one letter per point, in the order the module makes the points. That is why **any change to the number or order of points needs a new bake** (`CodeMesh` stops with the part's name), while colours are free. `--only Lid` bakes one part again and keeps the rest.

`CodeMesh` darkens pale colours less than dark ones (`colour × light ^ (1 − 0.5 × colour²)`): light bounces about between pale surfaces. `bake.py` does the same sum, so its picture predicts the shapes and shadows in Studio. Studio's own sun and sky still change the tones, metal most of all.

## Normals

Faces that meet at less than 38° shade as one surface, weighted by their size; a sharper angle keeps a hard edge. A soft body brings exact directions from its field instead, because face directions look ragged on it. An uploaded mesh keeps all of them.

## The upload

`AssetService:CreateAssetAsync` with an `EditableMesh` and `Enum.AssetType.Mesh`. It works from `script run` once the user has allowed local plugins to create assets. `Workshop` keeps each id with a fingerprint of the shape, the colours and the shadow, so `finished` can tell an old upload from a current one.

Roblox drops points that no face uses, which moves the middle of the box. `CodeMesh.bounds` therefore measures only the points in use; use it when you place an uploaded part by hand.

Fewer uploads: put everything that doesn't move and shares a material into one shape, up to 20,000 triangles.
