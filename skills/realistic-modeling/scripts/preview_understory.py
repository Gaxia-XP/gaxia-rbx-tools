"""Blender headless preview of fern.glb and bush.glb with textures/understory.png (alpha), side by side.
Run: blender -b --factory-startup --python preview_understory.py -- <out.png>
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1100, 600
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("W")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.62, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8

m = bpy.data.materials.new("Leaves")
m.use_nodes = True
nt = m.node_tree
bsdf = nt.nodes["Principled BSDF"]
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = bpy.data.images.load(os.path.join(HERE, "textures", "understory.png"))
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
bsdf.inputs["Roughness"].default_value = 0.8
if hasattr(m, "surface_render_method"):
    m.surface_render_method = "DITHERED"
else:
    m.blend_method = "CLIP"

for name, x in (("fern", -3.5), ("bush", 3.8)):
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, name + ".glb"))
    o = [o for o in bpy.context.selected_objects if o.type == "MESH"][0]
    o.data.materials.clear()
    o.data.materials.append(m)
    o.location.x = x

bpy.ops.mesh.primitive_plane_add(size=60)
g = bpy.data.materials.new("Ground")
g.use_nodes = True
g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.06, 0.04, 1)
bpy.context.object.data.materials.append(g)
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 3.5
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
scene.collection.objects.link(sun)
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.lens = 35


def shot(path, loc, target):
    cam.location = loc
    d = [target[i] - loc[i] for i in range(3)]
    cam.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), -d[2]), 0, math.atan2(d[1], d[0]) - math.pi / 2)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


base = os.path.splitext(out)[0]
shot(base + "_eye.png", (0, -14, 4.2), (0, 0, 1.2))   # player eye height (~5 studs)
shot(base + "_high.png", (0, -10, 9), (0, 0, 0.8))
shot(base + "_far.png", (2, -32, 5), (0, 0, 1))  # 30 studs: does it still read as a fern?
print("rendered", base)
