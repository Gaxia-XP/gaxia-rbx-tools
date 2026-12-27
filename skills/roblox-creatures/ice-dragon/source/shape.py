"""Ice dragon: measured proportions, skeleton and rest pose. Pure numpy, shared by every step.

Frame: (x, f, z) = right of the picture/left of the dragon, forward (nose), up. 1 unit = 1 stud.
Blender = (x, -f, z). Measured on ref/dragon-1k.jpg at 45 px per stud."""
import numpy as np

# Spine stations: f, z, half width, half height
SPINE = np.array([
    (-12.4, 2.05, .20, .21), (-11.1, 2.10, .34, .36), (-9.6, 2.30, .48, .52), (-8.0, 2.68, .62, .70),
    (-6.5, 3.20, .74, .84), (-5.1, 3.76, .98, 1.10), (-3.9, 4.22, 1.22, 1.34), (-2.7, 4.42, 1.36, 1.46),
    (-1.3, 4.42, 1.26, 1.36), (0.1, 4.40, 1.60, 1.72), (1.4, 4.40, 1.95, 2.08), (2.55, 4.70, 1.82, 2.00),
    (3.45, 5.40, 1.34, 1.52), (4.15, 6.25, .92, 1.08), (4.72, 7.15, .78, .92), (5.20, 8.05, .72, .84),
    (5.75, 8.90, .74, .84), (6.35, 9.45, .70, .72)])

# Limb chains: (x, f, z, radius)
FRONT = [(1.50, 1.75, 4.75, 1.24), (1.90, 1.55, 3.75, 1.08), (2.02, 1.05, 2.62, .78), (2.04, 1.55, 1.70, .67), (2.02, 1.98, .92, .50), (2.02, 2.30, .50, .48)]
HIND = [(1.15, -2.55, 4.45, 1.22), (1.55, -2.15, 3.45, 1.06), (1.78, -1.62, 2.50, .74), (1.80, -2.45, 1.95, .58), (1.80, -3.12, 1.52, .46), (1.80, -2.85, .95, .38), (1.80, -2.55, .50, .45)]

HEAD_O = np.array((0, 5.75, 8.72))        # head space (x, h, u) starts here, level
JAW_O = np.array((0, 6.15, 8.75))
LID = (1.10, 1.60, 1.16)                  # eyelid hinge, in head space
# Wing, dragon's left (+x), fully spread: that is the bind pose
S_, E_, W_ = (1.15, 1.05, 5.75), (3.95, .15, 6.45), (6.55, 2.15, 6.75)
FINGERS = [[W_, (9.9, 2.25, 7.05), (12.7, 1.35, 6.95), (15.6, -1.05, 6.45)],
           [W_, (9.75, .45, 7.0), (12.0, -1.75, 6.85), (13.3, -4.2, 6.35)],
           [W_, (8.75, -.75, 6.95), (10.0, -3.3, 6.75), (10.35, -5.6, 6.3)],
           [W_, (7.05, -1.25, 6.85), (7.1, -3.5, 6.6), (6.75, -5.3, 6.2)]]
KNEE_TRAIL, ROOT_TRAIL = (3.75, -2.1, 6.15), (1.15, -1.25, 5.55)

def lift(z):
    """Longer legs: everything above the paws moves up by up to .6 studs."""
    t = np.clip((np.asarray(z, float) - .55) / 2.2, 0, 1); return z + .6 * t * t * (3 - 2 * t)
def bones():
    """name -> (parent, head position). Order is parents first."""
    b = [("Root", None, (0, -.5, 0)), ("Body", "Root", (0, -.9, 4.45)), ("Chest", "Body", (0, .7, 4.5)), ("Hips", "Body", (0, -1.9, 4.45)),
         ("Neck1", "Chest", (0, 2.9, 5.0)), ("Neck2", "Neck1", (0, 4.0, 6.05)), ("Neck3", "Neck2", (0, 4.65, 7.05)), ("Neck4", "Neck3", (0, 5.15, 7.95)),
         ("Head", "Neck4", (0, 5.7, 8.85)), ("Jaw", "Head", tuple(JAW_O)), ("LidL", "Head", tuple(HEAD_O + LID)), ("LidR", "Head", tuple((HEAD_O + LID) * (-1, 1, 1)))]
    p = "Hips"
    for i, f in enumerate((-3.5, -5.0, -6.5, -8.0, -9.5, -10.9)):
        z = float(np.interp(f, SPINE[:, 0], SPINE[:, 1])); b.append((f"Tail{i+1}", p, (0, f, z))); p = f"Tail{i+1}"
    for s, n in ((1, "L"), (-1, "R")):
        m = lambda q: (q[0] * s, q[1], q[2])
        b += [("Arm" + n, "Chest", m(S_)), ("Fore" + n, "Arm" + n, m(E_)), ("Hand" + n, "Fore" + n, m(W_))]
        for k, F in enumerate(FINGERS):
            b += [(f"F{k+1}a{n}", "Hand" + n, m(F[0])), (f"F{k+1}b{n}", f"F{k+1}a{n}", m(F[1])), (f"F{k+1}c{n}", f"F{k+1}b{n}", m(F[2]))]
        b += [("FUp" + n, "Chest", m(FRONT[0])), ("FLow" + n, "FUp" + n, m(FRONT[2])), ("FPaw" + n, "FLow" + n, m(FRONT[4])), ("FToe" + n, "FPaw" + n, m((2.02, 2.5, .36)))]
        b += [("HUp" + n, "Hips", m(HIND[0])), ("HLow" + n, "HUp" + n, m(HIND[2])), ("HFoot" + n, "HLow" + n, m(HIND[4])), ("HToe" + n, "HFoot" + n, m((1.8, -2.45, .42)))]
    return b
RAW = {n: np.array(q, float) for n, _, q in bones()}              # before lift(): build.py works here and lifts the mesh last
BONES = [(n, p, (q[0], q[1], float(lift(q[2])))) for n, p, q in bones()]; PARENT = {n: p for n, p, _ in BONES}; HEAD = {n: np.array(h, float) for n, _, h in BONES}

def spine_at(s):
    """Point, forward tangent, belly direction and half sizes at station index s (float)."""
    i = np.arange(len(SPINE)); q = np.array([np.interp(s, i, SPINE[:, k]) for k in range(4)])
    a, b = [np.array([np.interp(np.clip(s + d, 0, len(SPINE) - 1), i, SPINE[:, k]) for k in (0, 1)]) for d in (-.5, .5)]
    t = (b - a) / np.linalg.norm(b - a); return np.array((0, q[0], q[1])), np.array((0, *t)), np.array((0, t[1], -t[0])), q[2], q[3]
