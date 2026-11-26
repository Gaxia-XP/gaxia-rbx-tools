"""Blender headless preview of rockA/rockB (rock atlas) and log.glb (PineBark textures), backface culling on
so a wrong winding shows as holes. Run: blender -b --factory-startup --python preview_rocks.py -- <out.png>
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
T = os.path.join(HERE, "textures")
out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1200, 600
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("W")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.62, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8


def mat(name, color, normal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    c = nt.nodes.new("ShaderNodeTexImage")
    c.image = bpy.data.images.load(color)
    nt.links.new(c.outputs["Color"], b.inputs["Base Color"])
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(normal)
    n.image.colorspace_settings.name = "Non-Color"
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.85
    return m


rockm = mat("Rock", os.path.join(T, "rock_color.png"), os.path.join(T, "rock_normal.png"))
barkm = mat("Bark", os.path.join(T, "bark_color.png"), os.path.join(T, "bark_normal.png"))
for name, loc, m, rot in (("rockA", (-5, 1, 0), rockm, 0), ("rockB", (1.5, -1.5, 0), rockm, 0),
                          ("log", (4, 4, 0.55), barkm, 1)):
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, name + ".glb"))
    o = [o for o in bpy.context.selected_objects if o.type == "MESH"][0]
    o.data.materials.clear()
    o.data.materials.append(m)
    o.location = loc
    if rot:  # the log lies along glTF +Y = Blender +Z: lay it down
        from mathutils import Matrix
        o.data.transform(Matrix.Rotation(math.radians(90), 4, "Y") @ Matrix.Rotation(math.radians(30), 4, "Z"))
        o.location.z = 0.55
bpy.ops.mesh.primitive_plane_add(size=80)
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
cam.data.lens = 32


def shot(path, loc, target):
    cam.location = loc
    d = [target[i] - loc[i] for i in range(3)]
    cam.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), -d[2]), 0, math.atan2(d[1], d[0]) - math.pi / 2)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


base = os.path.splitext(out)[0]
shot(base + "_eye.png", (0, -15, 5), (0, 1, 1))
shot(base + "_back.png", (2, 16, 6), (0, 1, 1))
