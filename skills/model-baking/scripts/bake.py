"""Offline Cycles bake for static, vertex-painted meshes. Run with Blender --background."""

import argparse
import bisect
import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector as V

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("collection")
parser.add_argument("output", type=Path)
parser.add_argument(
    "--ramp", required=True, help="Measured grayscale JSON array or 'example'"
)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
out = args.output.resolve()
if out.exists():
    parser.error("Use a fresh output directory")
# Example only: gray input 0, 8, ... 176 on white Neon in the source place.
ramp = [
    0,
    1,
    1,
    1,
    3,
    7,
    14,
    25,
    40,
    60,
    83,
    108,
    135,
    159,
    181,
    200,
    215,
    226,
    235,
    241,
    246,
    249,
    251,
]
if args.ramp != "example":
    ramp = json.loads(Path(args.ramp).read_text(encoding="utf-8-sig"))
if (
    not isinstance(ramp, list)
    or not 2 <= len(ramp) <= 32
    or not all(type(x) is int and 0 <= x <= 255 for x in ramp)
    or ramp != sorted(ramp)
    or ramp[0] != 0
    or ramp[-1] == 0
):
    parser.error("Need increasing gray outputs in 0..255 starting at zero")

s = bpy.context.scene
s.render.engine = "CYCLES"
objs = [
    o for o in bpy.data.collections[args.collection].all_objects if o.type == "MESH"
]
if not objs or bpy.context.mode != "OBJECT":
    parser.error("Use Object mode with a mesh collection")
geo = []
units = 1000000
for obj in objs:
    me = obj.data
    if (
        obj.matrix_world.to_3x3() != Matrix.Identity(3)
        or obj.modifiers
        or me.users != 1
        or me.shape_keys
    ):
        parser.error(
            f"{obj.name} needs applied rotation, scale, modifiers and single-user static data"
        )
    paint = me.color_attributes.get("Paint")
    if (
        not paint
        or paint.domain != "POINT"
        or len(me.materials) != 1
        or not me.materials[0]
        or me.materials[0] != objs[0].data.materials[0]
    ):
        parser.error(f"{obj.name} needs POINT Paint and the same single Paint material")
    if not obj.visible_get() or obj.hide_render or obj.hide_select or "." in obj.name:
        parser.error(
            f"{obj.name} must be visible, selectable and have a simple name without dots"
        )
    me.calc_loop_triangles()
    if not 0 < len(me.loop_triangles) <= 20000 or len(me.vertices) > 60000:
        parser.error(f"{obj.name} exceeds the mesh budget or is empty")
    geo.append(
        dict(
            name=obj.name,
            origin=list(obj.matrix_world.translation),
            units=units,
            v=[
                [round(n * units) for n in v.co]
                + [round(255 * n) for n in paint.data[v.index].color_srgb[:3]]
                for v in me.vertices
            ],
            t=[list(t.vertices) for t in me.loop_triangles],
        )
    )
pos = []
probe_normals = []
col = []
fs = []
refs = []
for obj in objs:
    me = obj.data
    corners = [n.vector.copy() for n in me.corner_normals]
    for t in me.loop_triangles:
        center = sum((me.vertices[i].co for i in t.vertices), V()) / 3
        for d, offset in [(0.20, 0.0015), (0.32, 0.005)]:
            start = len(pos)
            for li in t.loops:
                i = me.loops[li].vertex_index
                v = me.vertices[i].co
                pos.append(obj.matrix_world @ (v.lerp(center, d) + offset * t.normal))
                probe_normals.append(corners[li])
                col.append(tuple(me.color_attributes["Paint"].data[i].color))
                refs.append((obj.name, li))
            fs.append(tuple(range(start, len(pos))))
proxy = bpy.data.meshes.new("Probe")
proxy.from_pydata(pos, [], fs)
# Use the source corner normal on each probe, including both sides of a bevel.
for p in proxy.polygons:
    p.use_smooth = True
proxy.normals_split_custom_set(probe_normals)
proxy.update()
pob = bpy.data.objects.new("Probe", proxy)
s.collection.objects.link(pob)
for a in ["diffuse", "glossy", "transmission", "shadow", "volume_scatter"]:
    setattr(pob, "visible_" + a, False)
proxy.materials.append(objs[0].data.materials[0])
attr = proxy.color_attributes.new(name="Paint", type="FLOAT_COLOR", domain="POINT")
for d, c in zip(attr.data, col):
    d.color = c
res = proxy.color_attributes.new(name="Baked", type="FLOAT_COLOR", domain="POINT")
proxy.color_attributes.active_color = res
bpy.ops.object.select_all(action="DESELECT")
pob.select_set(True)
bpy.context.view_layer.objects.active = pob
s.render.bake.target = "VERTEX_COLORS"
s.cycles.samples = 96
s.cycles.use_denoising = False
s.cycles.use_adaptive_sampling = False
s.render.bake.use_selected_to_active = False
if "FINISHED" not in bpy.ops.object.bake(
    type="COMBINED", target="VERTEX_COLORS", use_clear=True
):
    raise RuntimeError("Cycles bake cancelled")
raw = [tuple(x.color[:3]) for x in proxy.color_attributes["Baked"].data]


def calibrate(v):
    q = min(
        ramp[-1],
        max(0, 255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055)),
    )
    if q < 0.5:
        return 0
    i = bisect.bisect_left(ramp, q)
    return round((i - 1 + (q - ramp[i - 1]) / (ramp[i] - ramp[i - 1])) * 8)


samples = {}
for ref, lit in zip(refs, raw):
    if max(lit) > 0:
        samples.setdefault(ref, []).append(lit)
if not samples:
    raise RuntimeError("All samples were black. Check the Paint shader and lights.")
baked = {}
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = objs[0]
for obj in objs:
    me = obj.data
    obj.select_set(True)
    original = [
        tuple(me.color_attributes["Paint"].data[loop.vertex_index].color[:3])
        for loop in me.loops
    ]
    me.color_attributes.remove(me.color_attributes["Paint"])
    attr = me.color_attributes.new(name="Paint", type="BYTE_COLOR", domain="CORNER")
    me.color_attributes.active_color = attr
    loopcols = []
    for p in me.polygons:
        ids = list(p.loop_indices)
        lit = []
        for idx in ids:
            pool = samples.get((obj.name, idx), [])
            base = original[idx]
            lit.append(
                [
                    max(0.36 * base[c], sum(x[c] for x in pool) / max(1, len(pool)))
                    for c in range(3)
                ]
            )
        for k, idx in enumerate(ids):
            rgb = []
            for c in range(3):
                base = original[idx][c]
                mean = sum(v[c] for v in lit) / len(ids)
                avg = sum(original[j][c] for j in ids) / len(ids)
                v = 0.8 * lit[k][c] + 0.2 * mean * (base + 0.01) / (avg + 0.01)
                rgb.append(calibrate(v))
            loopcols.append(bytes(rgb).hex())
            attr.data[idx].color_srgb = (*[x / 255 for x in rgb], 1)
    # Share lighting samples at continuous skin vertices, then diffuse noise locally.
    buckets = {}
    panel = me.attributes.get("Panel")
    neighbors = {}
    # Respect custom split normals and sharp edges even without a Panel attribute.
    split = [tuple(round(q, 4) for q in n.vector) for n in me.corner_normals]
    for p in me.polygons:
        if not p.use_smooth:
            continue
        band = panel.data[p.index].value if panel else 0
        facekeys = {}
        for li in p.loop_indices:
            index = me.loops[li].vertex_index
            key = (index, band, split[li])
            facekeys[index] = key
            buckets.setdefault(key, []).append(li)
            neighbors.setdefault(key, set())
        for a, b in p.edge_keys:
            neighbors[facekeys[a]].add(facekeys[b])
            neighbors[facekeys[b]].add(facekeys[a])
    if buckets:
        values = {
            i: V(
                [
                    sum(bytes.fromhex(loopcols[li])[c] for li in indices) / len(indices)
                    for c in range(3)
                ]
            )
            for i, indices in buckets.items()
        }
        result = {}
        for i, vs in neighbors.items():
            w = {
                j: max(0, me.vertices[i[0]].normal.dot(me.vertices[j[0]].normal)) ** 8
                for j in vs
            }
            den = sum(w.values())
            mean = sum((values[j] * q for j, q in w.items()), V()) / max(den, 0.00001)
            # Reduce diffusion near painted highlights to keep thin white ridges intact.
            bright = min(original[buckets[i][0]]) > 0.72
            amount = 0.025 if bright else 0.13
            result[i] = values[i].lerp(mean, amount) if den > 0.0001 else values[i]
        values = result
        for i, indices in buckets.items():
            rgb = [round(c) for c in values[i]]
            for li in indices:
                loopcols[li] = bytes(rgb).hex()
                attr.data[li].color_srgb = (*[c / 255 for c in rgb], 1)
    baked[obj.name] = "".join(loopcols[li] for t in me.loop_triangles for li in t.loops)
    assert len(baked[obj.name]) == 18 * len(me.loop_triangles)

out.mkdir()
for filename, data in [("geo.json", geo), ("paint.json", baked)]:
    (out / filename).write_text(
        json.dumps(data, separators=(",", ":")), encoding="utf-8"
    )
if "FINISHED" not in bpy.ops.export_scene.gltf(
    filepath=str(out / "preview-Studio.glb"),
    export_format="GLB",
    use_selection=True,
    export_vertex_color="ACTIVE",
    export_yup=True,
    export_apply=True,
):
    raise RuntimeError("GLB export failed")
print("Baked", len(geo), "parts to", out)
