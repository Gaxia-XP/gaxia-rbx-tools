"""Skins the mesh with every clip and prints its lowest point (height, bone, frame) and where the head and chest end.
It does not judge: the limits are in playbook.md, part D."""
import json, numpy as np
from anim import qmat, NAMES, REST, PARENT
m = np.load("build/mesh.npz"); J = json.load(open("build/rig.json")); C = json.load(open("build/clips.json"))["clips"]; V = m["V"] * (1, -1, 1); ix = {n: i for i, n in enumerate(NAMES)}
W = np.zeros((len(V), len(NAMES)))
for i, w in enumerate(J["weights"]):
    for n, x in w.items(): W[i, ix[n]] = x
assert np.allclose(W.sum(1), 1), "weights"; assert (W > 0).sum(1).max() <= 4
print("size x f z", np.round(np.ptp(V, 0), 1), "bones", len(NAMES)); own = np.array(NAMES)[W.argmax(1)]
def skin(q, t):
    G, P = {}, {}
    for n in NAMES:
        p = PARENT[n]; L = qmat(np.array(q[ix[n]])); G[n] = G[p] @ L if p else L; P[n] = P[p] + G[p] @ (REST[n] - REST[p]) if p else REST[n].copy()
        if n == "Body": P[n] = P[n] + t
    M = np.array([G[n] for n in NAMES]); T = np.array([P[n] - G[n] @ REST[n] for n in NAMES]); return np.einsum("vb,bij,vj->vi", W, M, V) + W @ T, P
if __name__ == "__main__":
    print("rest min z", V[:, 2].min().round(2))
    for c, d in C.items():
        lo = (9, "", 0)
        for k in range(0, len(d["rot"]), 3):
            X, P = skin(d["rot"][k], np.array(d["pos"][k])); i = X[:, 2].argmin(); lo = min(lo, (round(float(X[i, 2]), 2), own[i], k))
        hd = X[np.isin(own, ("Head", "Jaw")), 2].min(); print(f"{c:10} lowest {lo}  end: head {hd:.2f} chest {X[own == 'Chest', 2].min():.2f}")
