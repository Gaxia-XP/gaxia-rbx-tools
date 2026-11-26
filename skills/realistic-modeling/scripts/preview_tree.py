"""Blender headless preview of the pine: canopy.glb + needles.png (alpha clip) on a bark-textured trunk.
Run: blender -b --factory-startup --python preview_tree.py -- <out.png>
Renders three views side by side-able: front, three-quarter from below (player eye height), top-down.
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[sys.argv.index("--") + 1]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 640, 800
scene.view_settings.view_transform = "Standard"

world = bpy.data.worlds.new("W")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.7, 0.68, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.9


def image_mat(name, path, alpha):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    if alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "DITHERED"
        else:
            m.blend_method = "CLIP"
    return m, tex


# canopy, lifted to sit on the trunk the way ForestScatter places it (centre at lift + height/2)
bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "canopy.glb"))
canopy = [o for o in bpy.context.selected_objects if o.type == "MESH"][0]
needles, _ = image_mat("Needles", os.path.join(HERE, "textures", "needles.png"), True)
canopy.data.materials.clear()
canopy.data.materials.append(needles)
canopy.location.z = 15  # glTF Y-up was converted to Blender Z-up by the importer

# trunk: 1.7 wide, 15 + 26 tall, bark tiled every ~6 studs
bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.85, depth=29.4, location=(0, 0, 14.7))
trunk = bpy.context.object
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.uv.cylinder_project(scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
bark, btex = image_mat("Bark", os.path.join(HERE, "textures", "bark_color.png"), False)
mapping = bark.node_tree.nodes.new("ShaderNodeMapping")
coord = bark.node_tree.nodes.new("ShaderNodeTexCoord")
mapping.inputs["Scale"].default_value = (6, 1, 1)
bark.node_tree.links.new(coord.outputs["UV"], mapping.inputs["Vector"])
bark.node_tree.links.new(mapping.outputs["Vector"], btex.inputs["Vector"])
trunk.data.materials.append(bark)

bpy.ops.mesh.primitive_plane_add(size=80)
ground = bpy.context.object
gm = bpy.data.materials.new("Ground")
gm.use_nodes = True
gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.12, 0.15, 0.08, 1)
ground.data.materials.append(gm)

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
shot(base + "_front.png", (0, -55, 22), (0, 0, 22))
shot(base + "_below.png", (14, -18, 3), (0, 0, 24))
shot(base + "_top.png", (0.1, -6, 70), (0, 0, 20))
shot(base + "_side.png", (55, 0, 22), (0, 0, 22))
shot(base + "_diag.png", (-38, 38, 22), (0, 0, 22))
print("rendered", base)
