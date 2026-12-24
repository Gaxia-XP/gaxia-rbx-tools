# Axolotl from the 2026-12-20 six-view sheet. Numbers are sheet pixels; see kit.py for the conventions.
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
OUT = sys.argv[sys.argv.index("--") + 1]; setup(27.0, 780, 417)
SK = row((0, "FFDADF"), (.16, "FFD0D8"), (.42, "FEC4CF"), (.70, "FBB9C7"), (1, "F4A7B9")); sk = lambda x, L, y: (y - 196) / 190
LG = row((0, "FCC0CC"), (1, "F8B1C1")); lg = lambda x, L, y: (y - 320) / 95
# body: 14 faces around, about ten rows
B = [(548, 220, 230, 3), (566, 231, 259, 9), (592, 244, 291, 19), (626, 255, 320, 30), (664, 258, 341, 43), (704, 253, 356, 58), (744, 241, 367, 76), (788, 230, 374, 93), (836, 226, 376, 99), (876, 224, 374, 92), (912, 224, 368, 82)]
v, f = loft([oval(*b, n=14, e=2.15) for b in B]); body = piece("Body", v, f, SK, sk)
# head: the front outline measured on the sheet, scaled station by station (wide flat chamfers)
HP = [(0, 197), (48, 198), (80, 214), (95, 244), (101, 284), (102, 322), (87, 351), (54, 366), (0, 370)]
full = HP + [(-x, y) for x, y in HP[-2:0:-1]]
H = [(898, .80, .84), (916, .95, .95), (936, 1.0, 1.0), (966, 1.0, 1.0), (986, .93, .94), (999, .77, .80), (1008, .53, .58), (1012.5, .25, .30)]
v, f = loft([[(x * a, L + (3.5 if y > 300 and a < .8 else 0), 288 + (y - 288) * b) for x, y in full] for L, a, b in H]); head = piece("Body", v, f, SK, sk)
# tail fin with chamfered edge
FN = row((0, "FF8CC6"), (.5, "F272B6"), (1, "DE62A8"))
blade("Body", [(526, 203), (546, 204), (576, 213), (611, 230), (648, 240), (692, 240), (738, 231), (790, 225), (836, 226), (800, 250), (720, 300), (686, 349), (655, 341), (616, 321), (580, 295), (550, 264), (533, 234)], 5.2, 7, FN, lambda x, L, y: (y - 203) / 145 if x > 3 else .05 + (y - 203) / 400)
# legs, feet
def leg(pts, palm, toes):
    tube("Smooth", pts, LG, lg, n=10, sub=1)
    px, pL, py = palm; tube("Smooth", [(px - 20, pL, py - 12, 25), (px + 3, pL, py - 2, 27), (px + 18, pL, py + 4, 21)], LG, lg, n=10, flat=.74, sub=1)
    for dx, dL in toes:
        n = math.hypot(dx, dL); ux, uL = dx / n, dL / n
        tube("Smooth", [(px + ux * 13, pL + uL * 15, py - 4, 12), (px + ux * n * .62, pL + uL * n * .62, py + 6, 10.6), (px + dx * 1.04, pL + dL * 1.04, py + 11, 10.6)], LG, lg, n=8, tip=(.86, .30), sub=1)
leg([(46, 744, 312, 36), (72, 730, 336, 37), (94, 713, 360, 31), (104, 704, 383, 26)], (106, 703, 394), [(0, -49), (32, -37), (50, -8), (44, 24), (14, 46)])
leg([(62, 884, 326, 31), (88, 888, 348, 32), (104, 898, 368, 29), (112, 908, 386, 25)], (115, 915, 395), [(32, -33), (51, -9), (49, 19), (32, 42), (2, 51)])
# gills
LB = row((0, "FFB9C4"), (1, "FFA3B5")); F1 = row((0, "F5206F"), (.5, "FF3F8A"), (1, "FF86BC")); F2 = row((0, "D81560"), (.6, "F52F7C"), (1, "FF6BAA"))
for b, t, w in [((62, 942, 214), (84, 900, 148), 20), ((90, 940, 258), (142, 870, 218), 21), ((96, 938, 299), (160, 866, 300), 20)]:
    b, t = Vector(b), Vector(t); ax = (t - b).normalized(); ln = (t - b).length; n = Vector((.30, .95, -.05)); n = (n - ax * n.dot(ax)).normalized(); s = ax.cross(n)
    petal("Gills", b - ax * 10, t + ax * 4, n, w, 12, LB, fat=.42, blunt=.30, root=.62, back=.6)
    for back, qs, a0, lg2, rr, wd in ((7, (.20, .44, .68), 60, 46, F1, 12.5), (15, (.08, .32, .56, .80), 70, 52, F2, 12.5)):
        for sd in (1, -1):
            for q in qs:
                a = math.radians(a0 - 34 * q) * sd; d = ax * math.cos(a) + s * math.sin(a); p = b + ax * ln * q + s * sd * w * .30 - n * back
                petal("Gills", p, p + d * lg2 - n * 5, n, wd * .92, 5.5, rr, fat=.46)
    for a in (-26, 0, 26):
        r = math.radians(a); d = ax * math.cos(r) + s * math.sin(r); p = t - ax * 16 - n * 9; petal("Gills", p, p + d * 50 - n * 4, n, 13, 5.5, F1, fat=.5)
# face
hs = Skin(head); NV = row("2C3350"); WH = row("FFFFFF"); ND = row("B04468"); MO = row((0, "5E1030"), (1, "8A2040")); TG = row((0, "F0708A"), (1, "E25876")); ED = row("94304E")
face = lambda x, y: hs.hit((x, 1100, y), (0, -1, 0))[0]
n = Vector((.36, .933, 0)); p = hs.hit(Vector((53, 1000, 275)) + n * 120, -n)[0]; u = Vector((.933, -.36, 0)); w = Vector((0, 0, 1))
plate("Smooth", p, u, w, n, 19.5, 23.5, 6, NV, back=14, cut=.20, bev=.10); plate("Smooth", p + n * 6 + Vector((0, 0, -5)), u, w, n, 7.6, 8.2, 1.4, WH, back=2, cut=.12, bev=.08)
q = face(15.5, 288); v = [(q.x + math.cos(a) * 4, q.y + d, q.z + math.sin(a) * 4) for d in (-3, 1.1) for a in (math.radians(45 * i + 22.5) for i in range(8))]
piece("Smooth", v, [list(range(8)), list(range(8, 16))] + [[i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i] for i in range(8)], ND, mirror=True)
def strip(top, bot, lift, r, rr=4):
    v, f, t = [], [], []
    for (x0, y0), (x1, y1) in zip(top, bot):
        for k in range(rr): x, y = lerp(x0, x1, k / (rr - 1)), lerp(y0, y1, k / (rr - 1)); v.append((x, face(x, y).y + lift, y)); t.append(k / (rr - 1))
        v += [(x0, face(x0, y0).y - 2, y0), (x1, face(x1, y1).y - 2, y1)]; t += [0, 1]
    W = rr + 2
    for i in range(len(top) - 1):
        a, b = i * W, i * W + W; f += [[a + k, a + k + 1, b + k + 1, b + k] for k in range(rr - 1)] + [[a, b, b + rr, a + rr], [a + rr - 1, a + rr + 1, b + rr + 1, b + rr - 1]]
    piece("Smooth", v, f, r, t)
low = lambda x: 307 + 21 * max(0, 1 - (abs(x) / 41) ** 2.1)
xs = [-41 + 82 * i / 14 for i in range(15)]; strip([(x, 306) for x in xs], [(x, low(x)) for x in xs], 1.0, MO)
xt = [-27 + 54 * i / 10 for i in range(11)]; strip([(x, low(x) - 1.5 - 9 * max(0, 1 - (x / 27) ** 2)) for x in xt], [(x, low(x) - 1.2) for x in xt], 1.9, TG)
for sg in (1, -1):
    xc = [sg * (38 + 12 * i / 3) for i in range(4)]; strip([(x, 303.5 + (abs(x) - 38) * .55) for x in xc], [(x, 308 + (abs(x) - 38) * .28) for x in xc], 1.3, ED, rr=2)
# painted squares
bs = Skin(body); K = "EE8FA6"; sd = ((-1, 0, 0), (0, 1, 0))
for L, y, r in [(693, 277, 5.5), (718, 274, 7), (748, 271, 9.5), (783, 269, 12), (824, 270, 12)]: mark(bs, (200, L, y), *sd, r, K, 2.6, .62)
for L, y, r in [(951, 222, 5.5), (971, 224, 6), (949, 250, 8), (972, 251, 7.5), (944, 302, 7), (971, 296, 7.5), (970, 317, 7), (969, 341, 6)]: mark(hs, (200, L, y), *sd, r, K, 2, .55)
for x, y, r in [(26, 229, 7.5), (48, 228, 7), (69, 226, 6), (70, 312, 7.5)]: mark(hs, (x, 1100, y), (0, -1, 0), (1, 0, 0), r, K, 2, .55)
mark(hs, (0, 1100, 229), (0, -1, 0), (1, 0, 0), 6, K, 2, .4, mirror=False)
for x, L, r in [(26, 955, 6.5), (54, 950, 6.5), (40, 975, 6)]: mark(hs, (x, L, 100), (0, 0, 1), (1, 0, 0), r, K, 2, .5)
for L, y, r in [(728, 342, 7), (712, 366, 7), (893, 356, 6), (903, 372, 7.5)]: mark(Skin(*parts["Smooth"]), (200, L, y), *sd, r, K, 2.2, .5, part="Smooth")
export(OUT, "axolotl", bake=dict(Body="body", Gills="leaves", Smooth="plain"), soft=dict(Body=.13, Gills=-36))
