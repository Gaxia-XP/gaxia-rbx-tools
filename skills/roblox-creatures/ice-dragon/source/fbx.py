"""The skinned mesh for `asset import` / Studio's 3D importer. blender -b build/dragon.blend -P fbx.py -- <Name>
Same export settings as the gaxia-rbx-tools Blender add-on. The clips are not in it: they are KeyframeSequences (place/clips.lua)."""
import bpy, os, sys
name = sys.argv[sys.argv.index("--") + 1]; path = os.path.abspath(f"build/{name}.fbx")
for o in bpy.context.scene.objects: o.select_set(o.type in {"MESH", "ARMATURE"})
bpy.ops.export_scene.fbx(filepath=path, use_selection=True, global_scale=.01, use_mesh_modifiers=True, add_leaf_bones=False, bake_anim=False, axis_forward="-Z", axis_up="Y", path_mode="COPY", embed_textures=True)
raw = open(path, "rb").read(); here = os.getcwd()                # the FBX names this PC's folders: blank them, same length, so the file stays valid
for old in {here, here.replace("\\", "/"), here.replace("/", "\\")}: raw = raw.replace(old.encode(), b"C:" + b"/" + b"_" * (len(old.encode()) - 3))
open(path, "wb").write(raw)
print("wrote", path, os.path.getsize(path) // 1024, "KB")
