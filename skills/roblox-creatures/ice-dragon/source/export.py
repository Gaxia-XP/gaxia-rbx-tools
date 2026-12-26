"""Packs the mesh, rig, texture and clips for Studio -> place/data/*.txt (StringValues, base64 of zstd), no upload needed.
Model space here (x left, f forward, z up) -> Roblox (-x, z, -f): the dragon looks along -Z."""
import base64, json, os, struct, numpy as np, zstandard
from PIL import Image
from anim import NAMES, PARENT, REST, slerp
os.makedirs("place/data", exist_ok=True)
for f in os.listdir("place/data"): os.remove("place/data/" + f)
def put(name, raw):
    s = base64.b64encode(zstandard.ZstdCompressor(level=22).compress(raw)).decode(); n = -(-len(s) // 180000)
    for i in range(n): open(f"place/data/{name}_{i + 1}.txt", "w").write(s[i * 180000:(i + 1) * 180000])
    print(f"{name:14}{len(raw):9} -> {len(s):7} chars in {n}")
RB = lambda v: np.stack([-v[..., 0], v[..., 2], -v[..., 1]], -1)
z = np.load("build/mesh.npz"); J = json.load(open("build/rig.json")); V = RB(z["V"]); T = z["T"]; UV = z["UV"]; N = RB(z["N"] * (1, -1, 1))          # build.py's normals are in Blender axes (y = back), its vertices are not
_g = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); _d = (_g * N).sum(1) / (np.linalg.norm(_g, axis=1) + 1e-12); assert (np.abs(_d) > .99).mean() > .99 and (np.sign(_d) == np.sign(_d[0])).mean() > .99, "normals do not match the triangles"
c = (V.min(0) + V.max(0)) / 2; ix = {n: i for i, n in enumerate(NAMES)}
def mesh(V, T, UV, N, W=None):
    """u16 counts; vertices 3 f32 (+ 4 bone u8, 4 weight u8); triangles 3 u16, normal 3 f32, 6 f32 uv."""
    b = bytearray(struct.pack("<HHB", len(V), len(T), 1 if W else 0))
    for i, v in enumerate(V):
        b += struct.pack("<3f", *v)
        if W: w = sorted(W[i].items(), key=lambda q: -q[1])[:4]; w += [("Root", 0)] * (4 - len(w)); q = [round(x * 255) for _, x in w]; q[0] += 255 - sum(q); b += struct.pack("<8B", *[ix[n] for n, _ in w], *q)
    for t, uv, n in zip(T, UV, N): b += struct.pack("<3H9f", *map(int, t), *n, *np.stack([uv[:, 0], 1 - uv[:, 1]], 1).reshape(-1))
    return bytes(b)
put("Mesh", mesh(V - c, T, UV, N, J["weights"]))
# Ice crystals for the ground: the tail cluster itself, stood on end, so they carry the dragon's own look and texture
own = [max(w, key=w.get) for w in J["weights"]]; keep = [k for k, t in enumerate(T) if J["cls"][k] == "horn" and all(own[i] == "Tail6" for i in t)]
if not keep: raise SystemExit("export.py: the ice crystal is cut from the 'horn' pieces on the bone Tail6 and there are none. Name another class and bone in the line above")
t = T[keep]; u = np.unique(t); P = V[u]; re = {a: k for k, a in enumerate(u)}
back = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1); base = np.percentile(back[:, 1], 12); print("crystal", len(keep), "triangles, size", np.round(np.ptp(back, 0), 2)); cc = (back.min(0) + back.max(0)) / 2
rn = np.stack([N[keep][:, 0], N[keep][:, 2], -N[keep][:, 1]], 1); put("Crystal", mesh(back - cc, np.vectorize(re.get)(t), UV[keep], rn))
np.savez("build/crystal.npz", V=back - cc, T=np.vectorize(re.get)(t), UV=UV[keep], N=rn)                             # for fbx.py
im = np.asarray(Image.open("build/Dragon_Color.png").convert("RGB")); put("Color", im.transpose(2, 0, 1).tobytes())
D = json.load(open("build/clips.json")); out = {}
def reduce(q, p, must, tol=.7, tp=.02):
    n = len(q); keys = {0, n - 1, *must}
    def split(a, b):
        if b - a < 2: return
        k = np.linspace(0, 1, b - a + 1)[1:-1]; A, B = q[a], np.where(((q[a] * q[b]).sum(1) < 0)[:, None], -q[b], q[b]); mid = A[None] * (1 - k)[:, None, None] + B[None] * k[:, None, None]; mid /= np.linalg.norm(mid, axis=2, keepdims=True)
        e = np.degrees(2 * np.arccos(np.clip(np.abs((mid * q[a + 1:b]).sum(2)), 0, 1))).max(1) / tol; e = np.maximum(e, np.abs(p[a] + (p[b] - p[a]) * k[:, None] - p[a + 1:b]).max(1) / tp); i = int(e.argmax())
        if e[i] > 1: i += a + 1; keys.add(i); split(a, i); split(i, b)
    s = sorted(keys)
    for a, b in zip(s, s[1:]): split(a, b)
    return sorted(keys)
tot = 0
for n, d in D["clips"].items():
    q = np.array(d["rot"]); p = np.array(d["pos"]); M = [(k, min(max(round(t * (len(q) - 1)), 1), len(q) - 1)) for k, ts in d["markers"].items() for t in ts]; K = reduce(q, p, [f for _, f in M]); tot += len(K)
    qr = np.stack([q[..., 1] * -1, q[..., 3], q[..., 2], q[..., 0]], -1)[K]                                             # Blender (x, y, z) -> Roblox (-x, z, y); then w last
    out[n] = dict(loop=d["loop"], seconds=d["seconds"], priority=d["priority"], times=[round(k / d["fps"], 4) for k in K], markers=[[k, round(f / d["fps"], 4)] for k, f in M], rot=np.round(qr.reshape(-1) * 32767).astype(int).tolist(), pos=np.round(np.stack([-p[:, 0], p[:, 2], p[:, 1]], 1)[K], 3).reshape(-1).tolist())
print("keyframes", tot, "of", sum(len(d["rot"]) for d in D["clips"].values()))
B = [dict(name=n, parent=PARENT[n], pos=np.round(np.array((-REST[n][0], REST[n][2], REST[n][1])) - c, 4).tolist()) for n in NAMES]
pack = json.dumps(dict(bones=B, clips=out, feet=float(-c[1]), size=np.round(np.ptp(V, 0), 2).tolist(), center=np.round(c, 4).tolist())); put("Clips", pack.encode()); open("build/clips_rbx.json", "w").write(pack)   # the file is for place/clips.lua
