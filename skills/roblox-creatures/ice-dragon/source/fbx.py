"""The skinned mesh, and the ice crystal as a mesh of its own, for Studio's 3D importer. blender -b build/dragon.blend -P fbx.py -- <Name>
Same export settings as the gaxia-rbx-tools Blender add-on. The clips are not in it: they are KeyframeSequences (place/clips.lua)."""
import bpy, numpy as np, os, sys
name = sys.argv[sys.argv.index("--") + 1]
def write(file, **pictures):
  path = os.path.abspath(f"build/{file}.fbx")
  bpy.ops.export_scene.fbx(filepath=path, use_selection=True, global_scale=.01, use_mesh_modifiers=True, add_leaf_bones=False, bake_anim=False, axis_forward="-Z", axis_up="Y", **pictures)
  raw = open(path, "rb").read(); here = os.getcwd()                # the FBX names this PC's folders: blank them, same length, so the file stays valid
  for old in {here, here.replace("\\", "/"), here.replace("/", "\\")}: raw = raw.replace(old.encode(), b"C:" + b"/" + b"_" * (len(old.encode()) - 3))
  open(path, "wb").write(raw)
  print("wrote", path, os.path.getsize(path) // 1024, "KB")
for o in bpy.context.scene.objects: o.select_set(o.type in {"MESH", "ARMATURE"})
write(name, path_mode="COPY", embed_textures=True)
z = np.load("build/crystal.npz"); V, T, UV, N = z["V"], z["T"], z["UV"], z["N"]; back = (np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]) * N).sum(1) < 0
T[back] = T[back][:, ::-1]; UV[back] = UV[back][:, ::-1]; m = bpy.data.meshes.new("Crystal"); m.from_pydata(np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).tolist(), [], T.tolist())   # Roblox axes -> Blender
m.uv_layers.new().data.foreach_set("uv", UV.reshape(-1)); o = bpy.data.objects.new("Crystal", m); bpy.context.collection.objects.link(o)
for other in bpy.context.scene.objects: other.select_set(other == o)
write(name + "Crystal", path_mode="STRIP")                       # no picture inside: it uses the dragon's texture
