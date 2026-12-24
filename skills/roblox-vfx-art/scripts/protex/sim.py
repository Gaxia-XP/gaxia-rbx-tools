#!/usr/bin/env python3
"""protex/sim.py - frame-by-frame 3D preview of a schema-v2 effect (gaxia.vfx.recipe/2), so an agent can judge
its property settings and its placement offline.

  python sim.py RECIPE.json [MORE.json ...] --out-dir DIR [--tier T] [--viewer spectator|owner] [--dim]
         [--view recipe|gameplay|close] [--camera NAME] [--cam-pos X,Y,Z --cam-look X,Y,Z] [--fov 70]
         [--res 1280x720] [--crop-top N] [--backdrop sky|dim|dark|PLATE.png] [--frames frames.json --frame NAME]
         [--size-mult 2] [--compare] [--assume E1=half,E3=point,...] [--fps 30] [--engine-fps 60] [--seed 1]
         [--duration S] [--at MS,MS] [--textures DIR] [--scene SCENE.json] [--body auto|none|r6|pet]
         [--pop-scale S] [--place NAME] [--reduced] [--mp4] [--tiles 12] [--times S,S,...] [--json]

Writes NAME_strip.png (12 timestamped tiles, the energy peak marked), NAME_peak.png, NAME_phone.png (the peak at
phone_small 640x360), NAME.mp4 (--mp4) and NAME_metrics.json. With --compare it renders the drawn width at 1x and
2x Size (NAME_x1_*, NAME_x2_*, NAME_compare.png) until PLAYBOOK item 7.2 is read in Studio. Several recipes play
as one moment (--at gives each a start offset in ms); a recipe's `existing` kept layers with a v2 `recipe` file are
drawn with it, and every layer or kept layer it cannot draw is listed under `notDrawn` in the metrics.

What it models (the engine facts are Roblox's; [I] marks our reading of an open engine question, PROPS 4.2):
  placement  host and parts from `host`/`parts` cframe (YXZ Orientation degrees), `facing: camera` hosts turned by
             the camera rotation, attachments with Axis/SecondaryAxis (`world: true` = model frame), anchors from
             fxcommon (U9.4 altar anchors), part `motion` {axis, omega_dps | speed, t0_ms, t1_ms, velocity}.
  emission   Shape Box/Sphere/Cylinder/Disc, ShapeStyle Volume/Surface, ShapeInOut, ShapePartial, EmissionDirection
             in the attachment frame (E13), relative to the host Part's size and rotation. On an Attachment the
             shape is a point (E3=point) or uses the parent Part's size (E3=part). Negative Speed launches backwards.
  motion     Speed, SpreadAngle {x, y} (E18: sphere reading, or cone = half angles), Drag under E1=half
             (v0 2^-Dt) or E1=exp (v0 e^-Dt) (DRAGACC=on also brakes the Acceleration gain), Acceleration (world),
             Rotation, RotSpeed, Lifetime ranges, TimeScale (particle time; emission stays real time, E8),
             LockedToPart (rigid with the parent) and VelocityInheritance on moving hosts.
  look       Size, Transparency, Color, Squash sequences with envelopes; drawn width = size-mult x Size (U0.1, default
             2); flipbooks (Grid2x2/4x4/8x8; OneShot over the life (E9=life) or at FlipbookFramerate (E9=rate); Loop,
             PingPong, Random, StartRandom) with the frame cross-fade (extra.FlipbookBlendFrames false turns it off);
             LightEmission/Brightness blend dst*(1 - a(1 - LE)) + tex*tint*Br*a in sRGB values, clipped by the display
             at the end of the frame; LightInfluence treated as 1 = unlit; ZOffset moves the depth toward the camera
             without changing the screen size (sort order and occlusion by solids, E11); Orientation FacingCamera,
             FacingCameraWorldUp, VelocityParallel (the sprite's V axis along the velocity, E2=v; E2=u puts U along
             it), VelocityPerpendicular (a flat card, foreshortened by the real camera); Squash: s >= 0 scales the
             height by 1 + s and the width by 1 / (1 + s), s < 0 the other way [I, E5].
  beams      cubic Bezier P1 = P0 + A0.Axis x CurveSize0, P2 = P3 - A1.Axis x CurveSize1 (E19=minus; plus flips it),
             Segments, Width0/1, Transparency and Color along the length, TextureMode Stretch (TextureLength repeats,
             E6=repeats; E6=length: one repeat per TextureLength studs) / Wrap / Static, TextureSpeed (repeats/s),
             FaceCamera true (twisted to the camera) or false (the ribbon lies in the plane whose normal is the
             attachments' SecondaryAxis [I], BEAMN=z uses their Z axis).
  trails     points laid at the engine rate when the pair moved >= MinLength, living Lifetime s; WidthScale,
             Transparency and Color by age; MaxLength; Stretch/Wrap/Static; FaceCamera; sampled at --engine-fps.
  firing     mirrors FxPlayer: :Emit(EmitCount) at EmitDelay; Rate layers on (fire mode loop/spurt or no EmitCount;
             copy i of n of one such layer starts i / n of an emission period late, as FxPhase does)
             for EmitDuration or Duration or forever; beams and trails on at StartDelay, off at EndDelay (FxPlayer's
             default 0.25 s) or StartDelay + Duration; mesh tweens (Size, Transparency, Orientation, Decal.Transparency,
             Color, Position) with Roblox easing; UI tracks (FxUi: size keys in H, transparency keys, start rotation,
             spin, hold, pulse). Loops (meta.kind loop/ambient/hold) are warmed up so t = 0 is the steady state.
  viewers    layer Viewers or meta.viewers against --viewer; --viewer owner --dim draws CandyDim (#16123A at 0.7) over
             the world and skips a world effect not built with meta.dim (X4); --reduced applies reduced_motion.
  camera     a pinhole camera: FOV vertical over the viewport height (1280x720 default, the booth's viewport), from the
             recipe's camera (fxcommon.CAMERAS: CameraRoll, booth_wide, booth_close), or --view gameplay (22.5 studs)
             / close (8.9 studs) along the same direction, or a Candy capture (--frames/--frame: the anchor pixel,
             px_per_stud and ground_squash fix the camera). Backdrops: sky = the skill's plates/plate_sky.png (our
             Candy lobby sky at CameraRoll, 1280x706, kept at its aspect as the top of the viewport; its HUD is
             drawn UNDER the effect here, while the client draws the HUD over it), dim = plates/plate_dim.png
             (CandyDim over the sky), sky-model / dim-model = the 16x9 block-median model of the same sky (no
             HUD), dark = the booth dark plate model, or any PNG (kept at its aspect as the top of the viewport:
             a 1280x706 booth still under --res 1280x720 --crop-top 706).
  solids     `solids` (altar_dice: the 5-stud dice tilted 22 deg; sphere; box), an R6 stand-in body for character
             anchors and a pet sphere for PetRoot (--body), and --scene boxes/spheres (world or anchor frame): drawn
             on plates; opaque ones hide what is behind them, a see-through part (Transparency > 0) never hides a
             particle (the transparent pass; booth p02u0055). Lights and Highlights are not drawn (notDrawn).
  textures   a layer's texture.file, or --textures DIR (ROLE.png or the role without "kit."), else a stand-in drawn
             here from the role (soft glow, hard dot, thinning ring, puff, candy star, needle twinkle, streak along X,
             bits, rays, strip along V, crescent, crackle): metrics list `standIns`. Never a library texture.

Metrics (per frame against the same view without the effect; PLAYBOOK 0.4 and refstudy fxmeasure definitions):
coverage (|delta| summed over RGB > 40), white (changed pixels with all channels > 235, whole-frame share), darker
(changed pixels with L < L_plate - 10), dark3 (WCAG >= 3:1 darker), energy (mean |delta| RGB) and energyBooth (the
booth watcher's grey-level energy), live particles, beams/trails/meshes on, vanished (changed pixels gone in one frame,
share of the peak area: the U2.3 pop), extent at the peak and extentMax over the life (K4; studs and H = 5 studs
at the anchor depth), outline (R1 mode B at the peak),
keep-out overlap and gap in px (recipe keepouts, frames.json keep-outs). Summary: peak, t50, t10 (ms, first frames
under 50 % / 10 % of the peak excess energy), peak coverage, max white, darker at the peak, max live, loop CV.

Calibration (2026-09-28, three library units rebuilt as v2 recipes with our stand-in textures, against their booth
captures; the calibration run is not part of the skill): placement within 0.1 stud of the capture at the anchor, silhouette
IoU 0.78-0.91 through the peak of the burst unit, beam ends within 3 px, and only the 2x-Size reading reaches the
measured extents (1x falls short by half). Energy timing follows the texture cells, so stand-ins drift (+0.07 s t50).
The red b1 fixture reproduces the judges' K4 numbers within 5 %.

Exit codes: 0 done, 2 bad input. Deterministic for a seed. Pure numpy/Pillow/scipy/cv2. Negative --times need the
`--times=-0.1,0,0.1` form.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
import zlib
from pathlib import Path

sys.dont_write_bytecode = True       # the skill folder syncs over Google Drive: no __pycache__

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402
from scipy import ndimage  # noqa: E402

HERE = Path(__file__).resolve().parent
ART_SCRIPTS = HERE.parent
PLATES_DIR = ART_SCRIPTS / "plates"          # plate_sky.png / plate_dim.png: the default backdrops (README there)
SKILLS = ART_SCRIPTS.parent.parent
COMP_SCRIPTS = SKILLS / "roblox-vfx-compose" / "scripts"
SCHEMA_ID = "gaxia.vfx.recipe/2"
FFMPEG = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
PHONE = (640, 360)
H_STUDS = 5.0
DIM_RGB = (0x16 / 255.0, 0x12 / 255.0, 0x3A / 255.0)
DIM_ALPHA = 0.7                       # CandyDim Frame at Transparency 0.3 (ROLL-SPEC)
INK = "#0B0820"
DEFAULT_ASSUME = {"E1": "half", "E2": "v", "E3": "point", "E6": "repeats", "E9": "life", "E13": "attachment",
                  "E18": "sphere", "E19": "minus", "BEAMN": "secondary", "DRAGACC": "on"}
ASSUME_CHOICES = {"E1": ("half", "exp"), "E2": ("v", "u"), "E3": ("point", "part"), "E6": ("repeats", "length"),
                  "E9": ("life", "rate"), "E13": ("attachment", "parent"), "E18": ("sphere", "cone"),
                  "E19": ("minus", "plus"), "BEAMN": ("secondary", "z"), "DRAGACC": ("on", "off")}
VIEW_DIST = {"gameplay": 22.5, "close": 8.9}          # PLAYBOOK 0.4 (CameraRoll 22.5 studs; booth close 8.9)

# The Candy sky plate and the booth dark plate as 16 x 9 block medians (HUD remnants removed); upsampled bicubic.
_SKY = ("74BFF7 6EBDF9 68BBF9 62B9FB 5EB7FC 59B5FC 55B4FD 54B3FD 54B2FD 55B3FD 59B5FC 5EB7FC 62B8FB 67BAF9 6DBCF9 "
        "72BDF8 9AC2F1 96C2F1 91C2F2 8CC1F3 88C1F4 84C1F5 81C0F5 80C0F5 7FBFF5 80BFF5 83BFF4 87BFF4 8ABFF3 85B8F3 "
        "85BCF0 97BEF1 D9C0F2 D6BFF1 D6BEF2 D5BCF2 D2BAF1 D0B8F1 CFB5F1 CDB2F1 CDAFF1 CDABF1 CEA8F1 CFA4F2 C2AAEF "
        "C296F2 CB92F1 D496F3 DDBBF2 DDB9F2 DDB9F4 DDB7F4 DDB4F4 DDB0F4 DCACF4 DCA7F5 DCA1F5 DB9DF5 DA99F5 D995F5 "
        "D895F5 D48FF3 D78EF4 D78DF4 DDB7F3 DDB4F3 DDB4F3 DDB1F3 DDAEF4 DCAAF4 DCA5F4 DB9FF4 DB9BF4 DA96F4 D992F4 "
        "D88FF4 D78FF1 D68DF1 D68BF3 D58AF3 DDB4F3 DDB1F3 DDAEF3 DCABF2 DCA6F2 DCA2F2 DB9CF2 DB97F2 DA92F2 D98EF1 "
        "D78BF1 D689F1 D587F1 D487EF D386EF D386F0 DDAFF2 DDACF2 DCA8F1 DCA4F1 DC9FF0 DB99F0 DA93EF DA8EEE D889EE "
        "D785ED D684EE D483EE D382EE D282EE D182EF D182EF DCA9F1 DCA5F0 DCA1EF DC9CEF DB96EE DB91ED DA8BEC D88CE9 "
        "D585E9 D57FE9 D47DE9 D27DE9 D17DEA CF7EEA CF7FEB CE7FEC DCA3EF DC9FEE DC9AED DB95EC DB8FEA DA88E8 D88FE8 "
        "D683E6 D280E5 D07DE3 D175E3 D078E4 CE78E5 CD79E6 CC7BE7 CB7CE8")
_DARK = ("131236 121033 100F30 0F0E2D 0E0D2B 0D0C29 0C0C28 0C0B28 0C0B27 0C0B28 0D0C29 0E0C2B 0F0D2C 100D2E 110E31 "
         "121034 151236 131133 121030 100E2D 0F0D2A 0E0D29 0D0C27 0D0B27 0E0B27 0E0B27 0E0C28 0F0C2A 100D2C 120E31 "
         "130F32 141034 171337 151234 141030 120F2D 110D2B 100C29 0F0C27 0F0B26 0F0B26 0F0B27 100B28 110C29 120D2C "
         "150F32 150F32 161034 1A153A 1A1542 161031 140F2E 130E2B 120D29 110C27 110B26 110B26 110B26 120B28 120C2A "
         "171131 171034 170F32 181035 222144 1C1744 1C1B39 1A1936 171632 14142F 12122D 11112C 11102B 11102B 11102C "
         "12102E 17102E 181132 191538 191539 202038 1C1C33 18182E 14142A 111126 0E0E22 0C0C20 0B0B1E 0A0A1E 0A0A1D "
         "0A0A1E 0B0B20 0B0B21 100F28 100F29 100F29 212133 1C1C2E 181829 141324 101020 0D0D1C 0B0B19 090918 080817 "
         "080716 070716 070718 080819 08081B 09091D 0A0A1F 262534 21202F 1C1B29 171624 13121F 0F0E1B 0C0B18 0F0E1C "
         "0B0B18 070713 070613 060613 060614 070615 070717 080719 2F2E3B 2A2835 24232F 1E1D28 181722 14131E 110F1B "
         "0E0D19 0B0A16 080814 060611 060511 060512 060512 060513 060615")


class InputError(ValueError):
    """A usage or input problem: the CLI prints it and exits 2."""


# ---------------------------------------------------------------------------------------------------------------
# fxcommon (the effect-setup toolkit): placement conventions shared with the linter and the builder
# ---------------------------------------------------------------------------------------------------------------
def _load_fxcommon():
    path = COMP_SCRIPTS / "fxcommon.py"
    if not path.exists():
        raise InputError(f"fxcommon.py not found at {path}: the roblox-vfx-compose skill is needed for v2 placement")
    if "fxcommon" in sys.modules:
        return sys.modules["fxcommon"]
    spec = importlib.util.spec_from_file_location("fxcommon", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["fxcommon"] = mod
    spec.loader.exec_module(mod)
    return mod


F = _load_fxcommon()


# ---------------------------------------------------------------------------------------------------------------
# small math
# ---------------------------------------------------------------------------------------------------------------
def v3(v, default=(0.0, 0.0, 0.0)):
    if v is None:
        return np.array(default, float)
    if isinstance(v, (int, float)):
        return np.array([v, v, v], float)
    v = list(v) + [0, 0, 0]
    return np.array(v[:3], float)


def mat(m):
    return np.array(m, float)


def unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else np.zeros(3)


def rot_axis(axis, ang):
    """Rotation matrix about a unit axis by ang radians (Rodrigues)."""
    a = unit(np.asarray(axis, float))
    if not a.any():
        return np.eye(3)
    x, y, z = a
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def orientation(rot):
    return mat(F.from_orientation(list(rot) if rot is not None else None))


def any_perp(d):
    a = np.array([1.0, 0.0, 0.0]) if abs(d[0]) < 0.9 else np.array([0.0, 0.0, 1.0])
    p1 = unit(a - d * float(a @ d))
    return p1, np.cross(d, p1)


def hex_rgb(h):
    h = str(h).lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


def parse_hex_grid(s, gx=16, gy=9):
    vals = [hex_rgb(x) for x in s.split()]
    return np.array(vals, np.float32).reshape(gy, gx, 3)


# ---------------------------------------------------------------------------------------------------------------
# property encodings (PROPS 6.5)
# ---------------------------------------------------------------------------------------------------------------
def nrange(v, default=(0.0, 0.0)):
    return F.rng(v, default)


def seq(v, default=0.0):
    """NumberSequence -> (ts, vals, envs) arrays."""
    ks = F.seq_keys(v, default)
    return (np.array([k[0] for k in ks]), np.array([k[1] for k in ks]), np.array([k[2] for k in ks]))


def seq_at(s, u, r=0.0):
    ts, vs, es = s
    return np.interp(u, ts, vs) + r * np.interp(u, ts, es)


def cseq(v):
    """ColorSequence (or '#hex' / [r, g, b]) -> (ts, rgb Nx3)."""
    if v is None:
        return np.array([0.0, 1.0]), np.ones((2, 3), np.float32)
    if isinstance(v, str):
        c = hex_rgb(v)
        return np.array([0.0, 1.0]), np.stack([c, c])
    if isinstance(v, (list, tuple)) and len(v) == 3 and all(isinstance(x, (int, float)) for x in v):
        c = np.array(v, np.float32)
        c = c / 255.0 if c.max() > 1.0 else c
        return np.array([0.0, 1.0]), np.stack([c, c])
    ks = F.colour_keys(v)
    return np.array([k[0] for k in ks]), np.stack([hex_rgb(k[1]) for k in ks])


def cseq_at(c, u):
    ts, cs = c
    u = np.asarray(u, float)
    return np.stack([np.interp(u, ts, cs[:, i]) for i in range(3)], -1).astype(np.float32)


def spread_xy(v):
    if isinstance(v, dict):
        return abs(float(v.get("x", 0))), abs(float(v.get("y", 0)))
    if isinstance(v, (list, tuple)) and len(v) >= 2:
        return abs(float(v[0])), abs(float(v[1]))
    if isinstance(v, (int, float)):
        return abs(float(v)), abs(float(v))
    return 0.0, 0.0


NORMALS = {k: np.array(v, float) for k, v in F.NORMAL_VEC.items()}
SPREAD_AXES = {"Top": ((1, 0, 0), (0, 0, 1)), "Bottom": ((1, 0, 0), (0, 0, 1)), "Front": ((1, 0, 0), (0, 1, 0)),
               "Back": ((1, 0, 0), (0, 1, 0)), "Left": ((0, 0, 1), (0, 1, 0)), "Right": ((0, 0, 1), (0, 1, 0))}


# ---------------------------------------------------------------------------------------------------------------
# easing (Roblox EasingStyle / EasingDirection)
# ---------------------------------------------------------------------------------------------------------------
def _ease_in(style, x):
    if style == "Linear":
        return x
    if style == "Sine":
        return 1 - math.cos(x * math.pi / 2)
    if style in ("Quad", "Cubic", "Quart", "Quint"):
        return x ** {"Quad": 2, "Cubic": 3, "Quart": 4, "Quint": 5}[style]
    if style == "Exponential":
        return 0.0 if x <= 0 else 2 ** (10 * (x - 1))
    if style == "Circular":
        return 1 - math.sqrt(max(0.0, 1 - x * x))
    if style == "Back":
        s = 1.70158
        return x * x * ((s + 1) * x - s)
    if style == "Elastic":
        if x <= 0 or x >= 1:
            return x
        return -(2 ** (10 * (x - 1))) * math.sin((x - 1.075) * 2 * math.pi / 0.3)
    if style == "Bounce":
        return 1 - _bounce_out(1 - x)
    return x


def _bounce_out(x):
    if x < 1 / 2.75:
        return 7.5625 * x * x
    if x < 2 / 2.75:
        x -= 1.5 / 2.75
        return 7.5625 * x * x + 0.75
    if x < 2.5 / 2.75:
        x -= 2.25 / 2.75
        return 7.5625 * x * x + 0.9375
    x -= 2.625 / 2.75
    return 7.5625 * x * x + 0.984375


def ease(name, x):
    """'Back Out', 'Quint Out', 'Linear', 'Sine InOut', ... (no direction = Out, TweenInfo's default)."""
    x = min(1.0, max(0.0, float(x)))
    parts = str(name or "Linear").replace("-", " ").split()
    style = parts[0].capitalize() if parts else "Linear"
    style = {"Quadratic": "Quad", "Expo": "Exponential", "Circ": "Circular"}.get(style, style)
    d = parts[1].lower() if len(parts) > 1 else "out"
    if d == "in":
        return _ease_in(style, x)
    if d == "inout":
        return _ease_in(style, 2 * x) / 2 if x < 0.5 else 1 - _ease_in(style, 2 - 2 * x) / 2
    return 1 - _ease_in(style, 1 - x)


# ---------------------------------------------------------------------------------------------------------------
# textures: files, and stand-ins drawn here (never library pixels)
# ---------------------------------------------------------------------------------------------------------------
GRIDS = {"None": 1, "Grid2x2": 2, "Grid4x4": 4, "Grid8x8": 8}


def _grid_of(L, tspec):
    lay = (L.get("props") or {}).get("FlipbookLayout")
    if lay in GRIDS:
        return GRIDS[lay]
    g = str((tspec or {}).get("grid") or "")
    m = re.search(r"(\d)x(\d)", g)
    return int(m.group(1)) if m else 1


def standin_kind(L):
    t = L.get("texture") or {}
    text = " ".join(str(x) for x in (t.get("role"), t.get("kind"), L.get("role"), L.get("name")) if x).lower()
    cls = L.get("class")
    if cls in ("Beam", "Trail"):
        return "crackle" if re.search(r"crackle|lightning|bolt", text) else "strip"
    rules = [("crackle", r"crackle|lightning|bolt|electric"), ("rays", r"ray|stripe|flare|sunburst"),
             ("ring", r"ring|shock|wave|ripple|frosting"), ("crescent", r"swoosh|slash|crescent|arc|sweep"),
             ("puff", r"puff|smoke|poof|floss|cloud|boil|fire|flame|steam|billow|wisp"),
             ("star", r"candy_star|sticker|heart|symbol|emblem|icon|star"),
             ("twinkle", r"twinkle|needle|glint|sparkle|shine"), ("streak", r"streak|spark|comet|line|speed"),
             ("bits", r"bits|confetti|sprinkle|debris|shard|candy|cube|coin"),
             ("dot", r"sugar_dot|dot|speck|mote|dust|ember|core"),
             ("soft", r"halo|glow|soft|orb|flash|wash|light|aura")]
    for kind, pat in rules:
        if re.search(pat, text):
            return kind
    return "soft"


def _field(n):
    c = (np.arange(n) + 0.5) / n - 0.5
    y, x = np.meshgrid(c, c, indexing="ij")
    return x, -y


def _aa(d, px):
    """Anti-aliased coverage of a signed distance field (negative inside), d in cell units."""
    return np.clip(0.5 - d * px, 0.0, 1.0)


def _star_sdf(x, y, points=5, r_out=0.42, r_in=0.22, round_=0.04):
    ang = np.arctan2(y, x) + math.pi / 2
    r = np.hypot(x, y)
    k = (ang % (2 * math.pi / points)) / (2 * math.pi / points)
    rr = r_in + (r_out - r_in) * np.abs(1 - 2 * k) ** 1.6
    return r - rr + round_


def standin_cell(kind, k, n, px):
    """RGBA (straight alpha, float) of frame k of n for a stand-in texture kind, px square."""
    x, y = _field(px)
    u = k / max(n - 1, 1)
    rgb = np.ones((px, px, 3), np.float32)
    ink = hex_rgb(INK)
    if kind == "soft":
        a = np.exp(-(np.hypot(x, y) / 0.2) ** 2 * 1.2) * np.clip(1 - np.hypot(x, y) / 0.5, 0, 1)
    elif kind == "dot":
        a = _aa(np.hypot(x, y) - 0.38, px)
    elif kind == "ring":
        rad = 0.24 + 0.2 * (1 - (1 - u) ** 2)
        band = 0.11 * (1 - u) + 0.015
        d = np.abs(np.hypot(x, y) - rad) - band / 2
        a = _aa(d, px) * (1.0 if u < 0.75 else max(0.0, 1 - (u - 0.75) / 0.25))
    elif kind == "puff":
        grow = min(1.0, u / 0.3)
        erode = max(0.0, (u - 0.3) / 0.7)
        d = np.full((px, px), 9.0)
        for i in range(6):
            t = i * 1.047
            cx, cy = 0.13 * math.cos(t), 0.13 * math.sin(t)
            d = np.minimum(d, np.hypot(x - cx, y - cy) - (0.16 + 0.03 * math.sin(3 * t)) * (0.5 + 0.5 * grow))
        d = np.minimum(d, np.hypot(x, y) - 0.2 * (0.5 + 0.5 * grow))
        noise = 0.04 * np.sin(x * 37 + y * 23) * np.cos(y * 29 - x * 11)
        a = _aa(d + erode * 0.28 + noise * erode, px) * (1.0 if u < 0.95 else 0.0)
        shade = np.clip(0.8 + 0.5 * y, 0.6, 1.0)
        rgb = rgb * shade[..., None]
    elif kind == "star":
        d = _star_sdf(x, y)
        a = _aa(d - 0.02, px)
        rim = np.clip(_aa(d + 0.035, px) - _aa(d + 0.0, px), 0, 1)
        body = _aa(d + 0.035, px)
        rgb = rgb * (1 - rim[..., None]) + ink * rim[..., None]
        a = np.maximum(a, body)
    elif kind == "twinkle":
        s = math.sin(math.pi * min(1.0, max(0.0, u))) if n > 1 else 1.0
        w = 0.012 + 0.02 * s
        arm = np.maximum(np.exp(-np.abs(x) / w) * np.clip(1 - np.abs(y) / (0.46 * max(s, 0.2)), 0, 1),
                         np.exp(-np.abs(y) / w) * np.clip(1 - np.abs(x) / (0.46 * max(s, 0.2)), 0, 1))
        a = np.clip(arm + np.exp(-(np.hypot(x, y) / (0.05 + 0.04 * s)) ** 2), 0, 1)
    elif kind == "streak":
        a = np.clip(1 - (np.abs(x) / 0.48) ** 2, 0, 1) * np.exp(-(y / (0.07 * np.clip(1 - np.abs(x) / 0.5, 0.05, 1))) ** 2)
    elif kind == "bits":
        variant = k % 4
        if variant == 0:
            d = np.maximum(np.abs(x) - 0.3, np.abs(y) - 0.12) - 0.05
        elif variant == 1:
            d = np.hypot(x, y) - 0.3
        elif variant == 2:
            d = _star_sdf(x, y, 5, 0.38, 0.2)
        else:
            d = np.maximum(np.abs(x + y) / 1.4 - 0.28, np.abs(x - y) / 1.4 - 0.1) - 0.04
        body = _aa(d + 0.05, px)
        rim = np.clip(_aa(d, px) - body, 0, 1)
        rgb = rgb * (1 - rim[..., None]) + ink * rim[..., None]
        a = _aa(d, px)
    elif kind == "rays":
        ang = np.arctan2(y, x)
        r = np.hypot(x, y)
        bars = (np.cos(ang * 12) > 0.35).astype(np.float32)
        a = bars * np.clip(1 - r / 0.5, 0, 1) ** 1.3 * np.clip(r / 0.06, 0, 1)
        a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), max(0.6, px / 256))
    elif kind == "strip":
        yy = np.abs(y) / 0.5
        a = np.clip(1 - yy ** 3, 0, 1) * (0.85 + 0.15 * np.cos(x * 2 * math.pi * 3) ** 2)
        core = np.exp(-(y / 0.12) ** 2)
        rgb = rgb * (0.8 + 0.2 * core[..., None])
    elif kind == "crescent":
        sweep = 0.25 + 0.75 * min(1.0, u / 0.6)
        ang = (np.arctan2(y, x) + math.pi) / (2 * math.pi)
        r = np.hypot(x, y)
        d = np.abs(r - 0.36) - 0.07 * np.clip(np.sin(math.pi * ang / max(sweep, 1e-3)), 0, 1)
        a = _aa(d, px) * (ang < sweep) * (1.0 if u < 0.8 else max(0.0, 1 - (u - 0.8) / 0.2))
    elif kind == "crackle":
        pts = [(-0.46, 0.0), (-0.25, 0.12), (-0.08, -0.1), (0.1, 0.14), (0.28, -0.06), (0.46, 0.05)]
        img = Image.new("L", (px, px), 0)
        dr = ImageDraw.Draw(img)
        dr.line([((p[0] + 0.5) * px, (0.5 - p[1]) * px) for p in pts], fill=255, width=max(2, px // 24))
        a = np.asarray(img, np.float32) / 255.0
    else:
        a = np.exp(-(np.hypot(x, y) / 0.2) ** 2)
    return np.dstack([rgb, np.clip(a, 0, 1).astype(np.float32)]).astype(np.float32)


class Tex:
    """One texture cut into flipbook cells, premultiplied RGBA float32, with a mip chain per cell."""

    def __init__(self, cells, name, standin=False):
        self.name = name
        self.standin = standin
        self.cells = []
        for c in cells:
            pm = c.copy()
            pm[..., :3] *= pm[..., 3:4]
            mips = [pm]
            while min(mips[-1].shape[:2]) > 4:
                h, w = mips[-1].shape[:2]
                mips.append(cv2.resize(mips[-1], (max(1, w // 2), max(1, h // 2)), interpolation=cv2.INTER_AREA))
            self.cells.append(mips)
        self.n = len(self.cells)

    def get(self, idx, target_px):
        mips = self.cells[idx % self.n]
        lvl = 0
        while lvl + 1 < len(mips) and max(mips[lvl + 1].shape[:2]) >= 1.5 * target_px:
            lvl += 1
        return mips[lvl]

    def blended(self, a, b, frac, target_px):
        ca = self.get(a, target_px)
        if frac <= 1e-3 or a == b:
            return ca
        cb = self.get(b, target_px)
        if cb.shape != ca.shape:
            cb = cv2.resize(cb, (ca.shape[1], ca.shape[0]), interpolation=cv2.INTER_AREA)
        return ca * (1 - frac) + cb * frac


class TexLib:
    def __init__(self, textures_dir=None, base_dir=None):
        self.dir = Path(textures_dir) if textures_dir else None
        self.base = Path(base_dir) if base_dir else None
        self.cache = {}
        self.standins = set()
        self.files = set()
        self.layout_notes = set()          # a sheet whose vfx:layout differs from the layer's FlipbookLayout

    def _file_for(self, L):
        t = L.get("texture") or {}
        cands = []
        if t.get("file"):
            if self.dir:
                cands.append(self.dir / t["file"])
            if self.base:
                cands.append(self.base / t["file"])
        role = t.get("role")
        if role and self.dir:
            short = role.split(".", 1)[-1]
            for nm in (role, short):
                cands += [self.dir / f"{nm}.png", self.dir / nm]
        for c in cands:
            if c.is_file():
                return c
        return None

    def for_layer(self, L):
        grid = _grid_of(L, L.get("texture"))
        f = self._file_for(L)
        if f is not None:
            key = (str(f), grid)
            if key not in self.cache:
                pil = Image.open(f)
                lay = (getattr(pil, "text", None) or {}).get("vfx:layout")          # vfxtex / protex PNGs say it
                if lay is not None and GRIDS.get(f"Grid{lay}", 1) != grid:
                    self.layout_notes.add(f"{L.get('name')}: {f.name} is a {lay} sheet but the layer plays "
                                          f"FlipbookLayout {(L.get('props') or {}).get('FlipbookLayout') or 'None'} "
                                          "(the engine shows it as the layer says)")
                im = np.asarray(pil.convert("RGBA"), np.float32) / 255.0
                h, w = im.shape[:2]
                cw, ch = w // grid, h // grid
                cells = [im[r * ch:(r + 1) * ch, q * cw:(q + 1) * cw] for r in range(grid) for q in range(grid)]
                self.cache[key] = Tex(cells, f.name)
            self.files.add(f.name)
            return self.cache[key]
        kind = standin_kind(L)
        key = ("standin", kind, grid)
        if key not in self.cache:
            n = grid * grid
            px = 256 if n == 1 else 128
            if kind == "strip":
                cells = [np.ascontiguousarray(np.swapaxes(cv2.resize(standin_cell(kind, k, n, px), (px * 2, px // 2),
                                                                     interpolation=cv2.INTER_AREA), 0, 1))
                         for k in range(n)]                       # drawn along V, as the engine reads it (Q2)
            else:
                cells = [standin_cell(kind, k, n, px) for k in range(n)]
            self.cache[key] = Tex(cells, f"standin:{kind}", standin=True)
        self.standins.add(f"{L.get('name')}: {kind}" + (f" ({(L.get('texture') or {}).get('role')})"
                                                         if (L.get("texture") or {}).get("role") else ""))
        return self.cache[key]


# ---------------------------------------------------------------------------------------------------------------
# camera
# ---------------------------------------------------------------------------------------------------------------
class Camera:
    """Pinhole camera: pos, rotation R (columns right, up, back), vertical FOV over H px, principal point cx, cy."""

    def __init__(self, pos, R, fov_deg=70.0, W=1280, H=720, cx=None, cy=None, name="camera"):
        self.pos = np.asarray(pos, float)
        self.R = np.asarray(R, float)
        self.fov = float(fov_deg)
        self.W, self.H = int(W), int(H)
        self.f = (H / 2.0) / math.tan(math.radians(fov_deg) / 2.0)
        self.cx = W / 2.0 if cx is None else float(cx)
        self.cy = H / 2.0 if cy is None else float(cy)
        self.name = name

    @classmethod
    def look(cls, pos, target, **kw):
        return cls(pos, mat(F.look_at_matrix(list(pos), list(target))), **kw)

    @property
    def right(self):
        return self.R[:, 0]

    @property
    def up(self):
        return self.R[:, 1]

    @property
    def forward(self):
        return -self.R[:, 2]

    def to_cam(self, P):
        return (np.asarray(P, float) - self.pos) @ self.R

    def depth(self, P):
        return -self.to_cam(P)[..., 2]

    def project(self, P):
        c = self.to_cam(P)
        d = -c[..., 2]
        ds = np.where(np.abs(d) < 1e-6, 1e-6, d)
        u = self.cx + self.f * c[..., 0] / ds
        v = self.cy - self.f * c[..., 1] / ds
        return np.stack([u, v], -1), d

    def ppu(self, depth):
        return self.f / max(depth, 1e-6)


# ---------------------------------------------------------------------------------------------------------------
# solids (depth and stand-in drawing)
# ---------------------------------------------------------------------------------------------------------------
def box_faces(center, R, size):
    h = np.asarray(size, float) / 2
    c = np.asarray(center, float)
    faces = []
    for ax in range(3):
        for s in (-1, 1):
            n = np.zeros(3)
            n[ax] = s
            o1, o2 = [i for i in range(3) if i != ax]
            quad = []
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3)
                p[ax] = s * h[ax]
                p[o1] = a * h[o1]
                p[o2] = b * h[o2]
                quad.append(c + R @ p)
            faces.append((np.array(quad), R @ n))
    return faces


def sphere_faces(center, R, radii, nu=20, nv=12):
    c = np.asarray(center, float)
    r = np.asarray(radii, float)
    faces = []
    for i in range(nu):
        for j in range(nv):
            quad = []
            for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                th = 2 * math.pi * a / nu
                ph = math.pi * b / nv - math.pi / 2
                p = np.array([math.cos(ph) * math.cos(th), math.sin(ph), math.cos(ph) * math.sin(th)])
                quad.append(c + R @ (p * r))
            quad = np.array(quad)
            n = unit(quad.mean(0) - c)
            faces.append((quad, n))
    return faces


def draw_faces(cam, faces, color, rgb, zbuf, alpha=1.0, shade=True, light=(0.35, 0.85, 0.4), cull=True):
    """Painter + z-buffer fill of convex 3D polygons with Lambert shading. Writes rgb/zbuf in place."""
    Ld = unit(np.array(light, float))
    col = np.asarray(color, np.float32)
    H, W = zbuf.shape
    for quad, n in faces:
        uv, d = cam.project(quad)
        if (d <= 0.05).any():
            continue
        facing = float(n @ (cam.pos - quad.mean(0)))
        if cull and facing <= 0:                      # back face
            continue
        if facing < 0:
            n = -n
        x0, y0 = np.floor(uv.min(0)).astype(int)
        x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
        if x0 >= x1 or y0 >= y1:
            continue
        m = np.zeros((y1 - y0, x1 - x0), np.uint8)
        cv2.fillConvexPoly(m, np.round((uv - [x0, y0]) * 16).astype(np.int32), 1, lineType=cv2.LINE_8, shift=4)
        if not m.any():
            continue
        dep = plane_depth(cam, quad[0], n, x0, y0, x1, y1)
        vis = (m > 0) & (dep < zbuf[y0:y1, x0:x1])
        if not vis.any():
            continue
        lam = 0.55 + 0.45 * max(0.0, float(n @ Ld)) if shade else 1.0
        c = np.clip(col * lam, 0, 1)
        reg = rgb[y0:y1, x0:x1]
        reg[vis] = reg[vis] * (1 - alpha) + c * alpha
        if alpha >= 0.99:
            zbuf[y0:y1, x0:x1][vis] = dep[vis]


def plane_depth(cam, p0, n, x0, y0, x1, y1):
    """Per-pixel view depth of the plane (p0, n) over the pixel box."""
    ys, xs = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    dx = (xs + 0.5 - cam.cx) / cam.f
    dy = -(ys + 0.5 - cam.cy) / cam.f
    nc = cam.R.T @ np.asarray(n, float)
    pc = cam.to_cam(p0)
    denom = nc[0] * dx + nc[1] * dy - nc[2]
    num = float(nc @ pc)
    with np.errstate(divide="ignore", invalid="ignore"):
        t = num / denom
    t = np.where(np.isfinite(t) & (t > 0), t, np.inf)
    return t.astype(np.float32)


# ---------------------------------------------------------------------------------------------------------------
# compositing
# ---------------------------------------------------------------------------------------------------------------
def blend_premul(frame, x0, y0, src, alpha_scale, tint, bright, le, depth=None, zbuf=None, count=None):
    """Composites a premultiplied RGBA patch at (x0, y0): dst*(1 - a(1 - LE)) + rgb*tint*Br*alpha. depth is a
    scalar or a per-pixel array compared against zbuf (solids). Returns the drawn alpha patch or None."""
    H, W = frame.shape[:2]
    h, w = src.shape[:2]
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
    if xa >= xb or ya >= yb:
        return None
    s = src[ya - y0:yb - y0, xa - x0:xb - x0]
    a = s[..., 3] * alpha_scale
    rgb = s[..., :3] * alpha_scale
    if zbuf is not None:
        zb = zbuf[ya:yb, xa:xb]
        if np.isfinite(zb).any():
            dz = depth[ya - y0:yb - y0, xa - x0:xb - x0] if isinstance(depth, np.ndarray) else depth
            vis = (dz < zb).astype(np.float32)
            a = a * vis
            rgb = rgb * vis[..., None]
    if isinstance(tint, np.ndarray) and tint.ndim == 3:
        tint = tint[ya - y0:yb - y0, xa - x0:xb - x0]
    d = frame[ya:yb, xa:xb]
    frame[ya:yb, xa:xb] = d * (1.0 - a[..., None] * (1.0 - le)) + rgb * tint * bright
    if count is not None:
        u = count[ya:yb, xa:xb]
        count[ya:yb, xa:xb] = 1 - (1 - u) * (1 - np.clip(a, 0, 1))
    return a


def warp_quad(tex_img, dst_quad, W, H):
    """Warps a premultiplied RGBA image onto a screen quad [TL, TR, BR, BL]; returns (patch, x0, y0) or None."""
    q = np.asarray(dst_quad, np.float32)
    x0, y0 = np.floor(q.min(0)).astype(int)
    x1, y1 = np.ceil(q.max(0)).astype(int) + 1
    if x1 <= 0 or y1 <= 0 or x0 >= W or y0 >= H:
        return None
    if x1 - x0 > 4 * W or y1 - y0 > 4 * H:                 # a card seen almost edge-on through the camera
        return None
    xa, ya = max(x0, -W), max(y0, -H)
    xb, yb = min(x1, 2 * W), min(y1, 2 * H)
    h, w = tex_img.shape[:2]
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32) - 0.5
    try:
        M = cv2.getPerspectiveTransform(src, q - np.array([xa, ya], np.float32) - 0.5)
    except cv2.error:
        return None
    bw, bh = int(xb - xa), int(yb - ya)
    if bw <= 0 or bh <= 0:
        return None
    patch = cv2.warpPerspective(tex_img, M, (bw, bh), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
                                borderValue=(0, 0, 0, 0))
    if patch.ndim == 2:
        patch = patch[..., None]
    return patch, int(xa), int(ya)


# ---------------------------------------------------------------------------------------------------------------
# the effect: placement
# ---------------------------------------------------------------------------------------------------------------
class Placement:
    """World frames of the effect's parts and attachments over time (fxcommon conventions + part motion)."""

    def __init__(self, doc, cam_pair, scale=1.0, anchor_override=None):
        self.doc = doc
        apos, arot = F.anchor_world(doc)
        self.apos = np.array(anchor_override if anchor_override is not None else apos, float)
        self.arot = mat(arot)
        self.scale = scale
        pf = F.part_frames(doc, cam_pair)
        af = F.attachment_frames(doc, cam_pair)
        self.parts = {}
        for p in [doc.get("host") or {}] + list(doc.get("parts") or []):
            nm = p.get("name")
            if not nm or nm not in pf:
                continue
            pos, R = pf[nm]
            self.parts[nm] = {"pos": np.array(pos, float) * scale, "R": mat(R), "spec": p,
                              "size": v3(p.get("size"), (1, 1, 1)) * scale, "motion": p.get("motion")}
        self.atts = {}
        for a in doc.get("attachments") or []:
            nm = a.get("name")
            if nm not in af:
                continue
            pos, R = af[nm]
            pos = np.array(pos, float) * scale
            R = mat(R)
            par = a.get("parent")
            if par in self.parts:
                P = self.parts[par]
                lpos = P["R"].T @ (pos - P["pos"])
                lR = P["R"].T @ R
            else:
                lpos, lR = pos, R
            self.atts[nm] = {"parent": par, "lpos": lpos, "lR": lR, "spec": a}
        for nm, P in self.parts.items():
            mo = P["motion"]
            P["omega"] = 0.0
            if isinstance(mo, dict):
                ax = unit(v3(mo.get("axis"), (0, 1, 0)))
                if mo.get("omega_dps") is not None:
                    P["omega"] = math.radians(float(mo["omega_dps"]))
                elif mo.get("speed"):
                    r = 0.0
                    for A in self.atts.values():
                        if A["parent"] == nm:
                            p = A["lpos"]
                            r = max(r, float(np.linalg.norm(p - ax * float(p @ ax))))
                    P["omega"] = float(mo["speed"]) * scale / r if r > 1e-6 else 0.0
                P["axis"] = ax
                # the motion runs from t0 to t1 (s after the trigger; either may be open) and holds outside
                P["t0"] = float(mo["t0_ms"]) / 1000.0 if mo.get("t0_ms") is not None else None
                P["t1"] = float(mo["t1_ms"]) / 1000.0 if mo.get("t1_ms") is not None else None
                P["vel"] = v3(mo.get("velocity")) * scale

    def part_world(self, name, t):
        P = self.parts[name]
        R = P["R"]
        pos = P["pos"]
        if P.get("omega") or (P.get("vel") is not None and P["vel"].any()):
            t0, t1 = P.get("t0"), P.get("t1")
            tt = t if t0 is None else max(t, t0) - t0
            if t1 is not None:
                tt = min(tt, t1 - (t0 or 0.0))
            if P.get("omega"):
                R = R @ rot_axis(P["axis"], P["omega"] * tt)
            if P.get("vel") is not None:
                pos = pos + P["vel"] * tt
        return self.apos + self.arot @ pos, self.arot @ R

    def frame(self, name, t):
        """(world pos, world R) of a part or an attachment."""
        if name in self.atts:
            A = self.atts[name]
            if A["parent"] in self.parts:
                pp, pR = self.part_world(A["parent"], t)
                return pp + pR @ A["lpos"], pR @ A["lR"]
            return self.apos + self.arot @ A["lpos"], self.arot @ A["lR"]
        if name in self.parts:
            return self.part_world(name, t)
        return self.apos.copy(), self.arot.copy()

    def velocity(self, name, t, h=1 / 120):
        a, _ = self.frame(name, t - h)
        b, _ = self.frame(name, t + h)
        return (b - a) / (2 * h)

    def size_of(self, name):
        if name in self.parts:
            return self.parts[name]["size"]
        return None

    def parent_part(self, name):
        if name in self.atts:
            return self.atts[name]["parent"]
        return name if name in self.parts else None

    def to_world(self, p):
        return self.apos + self.arot @ (np.asarray(p, float) * self.scale)


# ---------------------------------------------------------------------------------------------------------------
# ParticleEmitter
# ---------------------------------------------------------------------------------------------------------------
class Emitter:
    kind = "particles"

    def __init__(self, sim, L, parent, copy_idx):
        self.sim = sim
        self.L = L
        self.name = L["name"]
        self.parent = parent
        p = L.get("props") or {}
        self.p = p
        self.attrs = L.get("attributes") or {}
        sc = sim.scale
        self.rng = np.random.default_rng([sim.seed, zlib.crc32(f"{sim.tag}:{self.name}:{parent}:{copy_idx}".encode())])
        self.life = nrange(p.get("Lifetime"), (5.0, 10.0))
        self.speed = tuple(x * sc for x in nrange(p.get("Speed"), (5.0, 5.0)))
        self.rotr = nrange(p.get("Rotation"), (0.0, 0.0))
        self.rsp = nrange(p.get("RotSpeed"), (0.0, 0.0))
        self.spread = spread_xy(p.get("SpreadAngle"))
        if sim.assume["E18"] == "cone":
            self.spread = (min(self.spread[0], 360.0) / 2.0, min(self.spread[1], 360.0) / 2.0)
        self.drag = float(p.get("Drag") or 0.0)
        self.acc = v3(p.get("Acceleration")) * sc
        self.ts = float(p.get("TimeScale", 1.0) if p.get("TimeScale") is not None else 1.0)
        self.size = seq(p.get("Size"), 1.0)
        self.size = (self.size[0], self.size[1] * sc, self.size[2] * sc)
        self.transp = seq(p.get("Transparency"), 0.0)
        self.squash = seq(p.get("Squash"), 0.0)
        self.color = cseq(p.get("Color"))
        self.le = float(p.get("LightEmission") or 0.0)
        self.br = float(p.get("Brightness") if p.get("Brightness") is not None else 1.0)
        self.z = float(p.get("ZOffset") or 0.0)
        self.orient = p.get("Orientation", "FacingCamera")
        self.shape = p.get("Shape", "Box")
        self.style = p.get("ShapeStyle", "Volume")
        self.inout = p.get("ShapeInOut", "Outward")
        self.partial = float(p.get("ShapePartial") if p.get("ShapePartial") is not None else 1.0)
        self.edir = p.get("EmissionDirection", "Top")
        self.locked = bool(p.get("LockedToPart", False))
        self.vinh = float(p.get("VelocityInheritance") or 0.0)
        self.rate = float(p.get("Rate") or 0.0)
        self.layout = GRIDS.get(p.get("FlipbookLayout", "None"), 1)
        self.fmode = p.get("FlipbookMode", "Loop")
        self.frate = nrange(p.get("FlipbookFramerate"), (1.0, 1.0))
        self.fstart = bool(p.get("FlipbookStartRandom", False))
        self.fblend = (L.get("extra") or {}).get("FlipbookBlendFrames", True) is not False
        self.tex = sim.texlib.for_layer(L)
        if self.layout > 1 and self.tex.n < self.layout * self.layout:
            self.layout = int(math.sqrt(self.tex.n))
        self.on = False
        self.acc_emit = 0.0
        self.n = 0
        self.P = np.zeros((0, 3))
        self.V = np.zeros((0, 3))
        self.age = np.zeros(0)
        self.lf = np.zeros(0)
        self.rot0 = np.zeros(0)
        self.rsv = np.zeros(0)
        self.rS = np.zeros(0)
        self.rT = np.zeros(0)
        self.f0 = np.zeros(0)
        self.fps = np.zeros(0)
        self.dir0 = np.zeros((0, 3))
        self.emitted = 0

    # -- birth ------------------------------------------------------------------------------------
    def _frame(self, t):
        pos, R = self.sim.place.frame(self.parent, t)
        Rdir = R
        if self.sim.assume["E13"] == "parent" and self.parent in self.sim.place.atts:
            par = self.sim.place.parent_part(self.parent)
            if par:
                Rdir = self.sim.place.frame(par, t)[1]
        return pos, R, Rdir

    def _shape_size(self):
        pl = self.sim.place
        if self.parent in pl.parts:
            return pl.size_of(self.parent)
        if self.sim.assume["E3"] == "part":
            par = pl.parent_part(self.parent)
            if par:
                return pl.size_of(par)
        return None

    def _birth(self, rng):
        """(local offset, local base direction, perpendiculars) in the emitter's direction frame."""
        n = NORMALS.get(self.edir, NORMALS["Top"]).copy()
        size = self._shape_size()
        shape = self.shape if size is not None else "Point"
        surface = self.style == "Surface"
        off = np.zeros(3)
        d = n.copy()
        p1, p2 = (np.array(SPREAD_AXES.get(self.edir, SPREAD_AXES["Top"])[0], float),
                  np.array(SPREAD_AXES.get(self.edir, SPREAD_AXES["Top"])[1], float))
        if shape == "Box":
            if surface:
                areas = np.array([size[1] * size[2], size[0] * size[2], size[0] * size[1]]) * 2
                ax = int(rng.choice(3, p=areas / areas.sum()))
                off = (rng.random(3) - 0.5) * size
                off[ax] = (0.5 if rng.random() < 0.5 else -0.5) * size[ax]
            else:
                off = (rng.random(3) - 0.5) * size
        elif shape == "Sphere":
            ct = rng.uniform(math.cos(math.pi * min(max(self.partial, 0.0), 1.0)), 1.0)
            st = math.sqrt(max(0.0, 1 - ct * ct))
            ph = rng.uniform(0, 2 * math.pi)
            q1, q2 = any_perp(n)
            dirr = q1 * st * math.cos(ph) + n * ct + q2 * st * math.sin(ph)
            k = 1.0 if surface else rng.random() ** (1 / 3)
            off = dirr * size / 2 * k
            d = dirr
            p1, p2 = any_perp(d)
        elif shape == "Cylinder":
            a = rng.uniform(0, 2 * math.pi)
            q1, q2 = any_perp(n)
            r1 = float(np.abs(q1) @ size) / 2
            r2 = float(np.abs(q2) @ size) / 2
            hgt = float(np.abs(n) @ size)
            k = 1.0 if surface else math.sqrt(rng.random())
            radial = q1 * math.cos(a) + q2 * math.sin(a)
            off = q1 * r1 * k * math.cos(a) + q2 * r2 * k * math.sin(a) + n * (rng.random() - 0.5) * hgt
            d = radial
            p1, p2 = any_perp(d)
        elif shape == "Disc":
            a = rng.uniform(0, 2 * math.pi)
            q1, q2 = any_perp(n) if self.edir not in SPREAD_AXES else (p1, p2)
            r1 = float(np.abs(q1) @ size) / 2
            r2 = float(np.abs(q2) @ size) / 2
            lo = min(max(self.partial, 0.0), 1.0)
            k = 1.0 if surface else math.sqrt(rng.uniform(lo * lo, 1.0))
            off = q1 * r1 * k * math.cos(a) + q2 * r2 * k * math.sin(a)
        io = self.inout
        if io == "Inward" or (io == "InAndOut" and rng.random() < 0.5):
            d = -d
        return off, d, p1, p2

    def emit(self, count, t):
        count = int(count)
        if count <= 0:
            return
        rng = self.rng
        pos, R, Rdir = self._frame(t)
        vhost = self.sim.place.velocity(self.parent, t) if self.vinh else np.zeros(3)
        newP, newV, dirs = [], [], []
        for _ in range(count):
            off, d, p1, p2 = self._birth(rng)
            ax = math.radians(rng.uniform(-self.spread[0], self.spread[0]))
            ay = math.radians(rng.uniform(-self.spread[1], self.spread[1]))
            d1 = math.cos(ax) * d + math.sin(ax) * p1
            d2 = unit(math.cos(ay) * d1 + math.sin(ay) * p2)
            spd = rng.uniform(*self.speed) if self.speed[1] != self.speed[0] else self.speed[0]
            # offsets live in the host frame (the part's size); directions in the direction frame (E13)
            if self.parent in self.sim.place.parts:
                woff = R @ off
            else:
                par = self.sim.place.parent_part(self.parent)
                woff = (self.sim.place.frame(par, t)[1] if par else R) @ off
            wdir = Rdir @ d2
            wp = pos + woff
            wv = wdir * spd + self.vinh * vhost
            if self.locked:
                newP.append(R.T @ (wp - pos))
                newV.append(R.T @ wv)
            else:
                newP.append(wp)
                newV.append(wv)
            dirs.append(wdir if not self.locked else R.T @ wdir)
        k = count
        self.P = np.vstack([self.P, np.array(newP)])
        self.V = np.vstack([self.V, np.array(newV)])
        self.dir0 = np.vstack([self.dir0, np.array(dirs)])
        self.age = np.concatenate([self.age, np.zeros(k)])
        self.lf = np.concatenate([self.lf, rng.uniform(self.life[0], self.life[1], k)])
        self.rot0 = np.concatenate([self.rot0, rng.uniform(self.rotr[0], self.rotr[1], k)])
        self.rsv = np.concatenate([self.rsv, rng.uniform(self.rsp[0], self.rsp[1], k)])
        self.rS = np.concatenate([self.rS, rng.uniform(-1, 1, k)])
        self.rT = np.concatenate([self.rT, rng.uniform(-1, 1, k)])
        self.f0 = np.concatenate([self.f0, rng.random(k)])
        self.fps = np.concatenate([self.fps, rng.uniform(self.frate[0], self.frate[1], k)])
        self.emitted += k

    # -- time -----------------------------------------------------------------------------------------------
    def step(self, h, t):
        if self.on and self.rate > 0:
            self.acc_emit += self.rate * h
            k = int(self.acc_emit)
            if k:
                self.acc_emit -= k
                self.emit(k, t + h)
        if not len(self.age):
            return
        hp = h * self.ts
        self.age = self.age + hp
        alive = self.age < self.lf
        if not alive.all():
            for nm in ("P", "V", "dir0", "age", "lf", "rot0", "rsv", "rS", "rT", "f0", "fps"):
                setattr(self, nm, getattr(self, nm)[alive])
        if not len(self.age):
            return
        acc = self.acc
        if self.locked and acc.any():
            _, R, _ = self._frame(t)
            acc = R.T @ acc
        if self.drag:
            k = self.drag * hp
            decay = 2.0 ** (-k) if self.sim.assume["E1"] == "half" else math.exp(-k)
            if self.sim.assume["DRAGACC"] == "on":
                self.V = (self.V + acc * hp) * decay
            else:
                self.V = self.V * decay + acc * hp
        else:
            self.V = self.V + acc * hp
        self.P = self.P + self.V * hp

    def live(self):
        return int(len(self.age))

    # -- drawing --------------------------------------------------------------------------------------------
    def _frame_idx(self, i):
        n = self.layout * self.layout
        if n <= 1:
            return 0, 0, 0.0
        u = min(self.age[i] / max(self.lf[i], 1e-6), 0.9999)
        start = self.f0[i] * n if self.fstart else 0.0
        if self.fmode == "OneShot":
            # each cell holds 1/n of the life (the last one included), cross-fading into the next
            if self.sim.assume["E9"] == "rate":
                pos = min(start + self.age[i] * self.fps[i], n - 1e-4)
            else:
                pos = min(start + u * n, n - 1e-4)
            a = int(pos)
            b = min(a + 1, n - 1)
        elif self.fmode == "PingPong":
            span = 2 * (n - 1)
            q = (start + self.age[i] * self.fps[i]) % span
            pos = q if q <= n - 1 else span - q
            a = int(pos)
            b = min(a + 1, n - 1)
        elif self.fmode == "Random":
            kf = int(start + self.age[i] * self.fps[i])
            a = int(np.random.default_rng(kf * 7919 + int(self.f0[i] * 1e6)).integers(n))
            return a, a, 0.0
        else:
            if self.fps[i] == 0:
                a = int(start) % n
                return a, a, 0.0
            pos = (start + self.age[i] * self.fps[i]) % n
            a = int(pos) % n
            b = (a + 1) % n
        return a, b, (pos - math.floor(pos)) if self.fblend else 0.0

    def drawables(self, t, cam):
        if not len(self.age):
            return []
        sim = self.sim
        pos, R, _ = self._frame(t)
        if self.locked:
            WP = pos + self.P @ R.T
            WV = self.V @ R.T
            WD = self.dir0 @ R.T
        else:
            WP, WV, WD = self.P, self.V, self.dir0
        u = np.clip(self.age / np.maximum(self.lf, 1e-6), 0, 1)
        sz = np.maximum(seq_at(self.size, u, self.rS), 0.0) * sim.size_mult
        tr = np.clip(seq_at(self.transp, u, self.rT), 0.0, 1.0)
        sq = seq_at(self.squash, u)
        col = cseq_at(self.color, u)
        rot = self.rot0 + self.rsv * self.age
        depth = cam.depth(WP)
        out = []
        for i in range(len(u)):
            op = 1.0 - tr[i]
            if op <= 0.003 or sz[i] <= 1e-4 or depth[i] <= 0.1:
                continue
            out.append((depth[i] - self.z, self, (WP[i], WV[i], WD[i], sz[i], op, sq[i], col[i], rot[i], i)))
        return out

    def draw(self, item, cam, frame, zbuf, count):
        P, V, D, size, op, sq, col, rotdeg, i = item
        sim = self.sim
        toc = unit(cam.pos - P)
        o = self.orient
        if o == "FacingCameraWorldUp":
            up = np.array([0.0, 1.0, 0.0])
            r = unit(np.cross(up, toc))
            if not r.any():
                r, up = cam.right, cam.up
        elif o == "VelocityParallel":
            vv = V if np.linalg.norm(V) > 1e-6 else D
            up = unit(vv)
            r = unit(np.cross(up, toc))
            if not r.any():
                return None
            if sim.assume["E2"] == "u":
                r, up = up, -r
        elif o == "VelocityPerpendicular":
            nrm = unit(V if np.linalg.norm(V) > 1e-6 else D)
            if not nrm.any():
                nrm = np.array([0.0, 1.0, 0.0])
            ref = np.array([0.0, 0.0, 1.0]) if abs(nrm[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
            r = unit(np.cross(nrm, ref))
            up = np.cross(r, nrm)
        else:
            r, up = cam.right, cam.up
        th = math.radians(rotdeg)
        c, s = math.cos(th), math.sin(th)
        r2 = r * c + up * s
        u2 = -r * s + up * c
        if sq >= 0:
            sx, sy = 1.0 / (1.0 + sq), 1.0 + sq
        else:
            sx, sy = 1.0 - sq, 1.0 / (1.0 - sq)
        hx, hy = size / 2 * sx, size / 2 * sy
        corners = np.array([P - r2 * hx + u2 * hy, P + r2 * hx + u2 * hy, P + r2 * hx - u2 * hy, P - r2 * hx - u2 * hy])
        uv, d = cam.project(corners)
        if (d <= 0.05).any():
            return None
        px = float(max(np.ptp(uv[:, 0]), np.ptp(uv[:, 1])))
        if px < 0.3:
            return None
        a, b, fr = self._frame_idx(i)
        img = self.tex.blended(a, b, fr, px)
        w = warp_quad(img, uv, cam.W, cam.H)
        if w is None:
            return None
        patch, x0, y0 = w
        dep = float(cam.depth(P)) - self.z
        if o in ("VelocityPerpendicular", "FacingCameraWorldUp", "VelocityParallel") and zbuf is not None \
                and np.isfinite(zbuf).any():
            nrm = unit(np.cross(r2, u2))
            dep = plane_depth(cam, P, nrm, x0, y0, x0 + patch.shape[1], y0 + patch.shape[0]) - self.z
        return blend_premul(frame, x0, y0, patch, op, col, self.br, self.le, dep, zbuf, count)


# ---------------------------------------------------------------------------------------------------------------
# Beam
# ---------------------------------------------------------------------------------------------------------------
def _strip_segment(tex_img, u0, u1, cols):
    """Columns of a (wrapped) texture strip from u0 to u1 (texture repeats), resampled to `cols` columns."""
    h, w = tex_img.shape[:2]
    xs = ((u0 + (u1 - u0) * (np.arange(cols) + 0.5) / cols) % 1.0) * w - 0.5
    mapx = np.repeat(xs[None, :].astype(np.float32), h, 0)
    mapy = np.repeat(np.arange(h, dtype=np.float32)[:, None], cols, 1)
    return cv2.remap(tex_img, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def draw_ribbon(sim, cam, frame, zbuf, count, pts, wdirs, widths, ts, us, transp, color, br, le, z, tex):
    """Draws a ribbon through world points `pts` (N), width directions and widths per point, with the length
    parameter ts (for the sequences) and texture coordinates us (repeats) per point."""
    drawn = None
    for i in range(len(pts) - 1):
        a0 = pts[i] - wdirs[i] * widths[i] / 2
        b0 = pts[i] + wdirs[i] * widths[i] / 2
        a1 = pts[i + 1] - wdirs[i + 1] * widths[i + 1] / 2
        b1 = pts[i + 1] + wdirs[i + 1] * widths[i + 1] / 2
        quad = np.array([a0, a1, b1, b0])            # texture: V along the length, U across (Q2, read on a Beam)
        uv, d = cam.project(quad)
        if (d <= 0.05).any():
            continue
        seg_px = float(np.linalg.norm(uv[1] - uv[0]) + np.linalg.norm(uv[2] - uv[3])) / 2
        wid_px = float(np.linalg.norm(uv[3] - uv[0]) + np.linalg.norm(uv[2] - uv[1])) / 2
        if seg_px < 0.05 and wid_px < 0.05:
            continue
        cols = int(min(256, max(4, seg_px)))
        img = np.swapaxes(tex.get(0, max(wid_px, 4)), 0, 1)     # image Y runs along the length (Q2)
        src = _strip_segment(img, us[i], us[i + 1], cols)
        tt = ts[i] + (ts[i + 1] - ts[i]) * (np.arange(cols) + 0.5) / cols
        op = 1.0 - np.clip(np.interp(tt, transp[0], transp[1]), 0, 1)
        cc = cseq_at(color, tt)
        src = src * op[None, :, None]
        src[..., :3] *= cc[None, :, :]
        # image columns run across: column 0 to the a-side (TL = a0, TR = a1, BR = b1, BL = b0). Read in Studio
        # 2026-10-17 (Q2): a Beam has V=0 at Attachment0; a Trail in motion has V=0 at its head (newest point) and
        # U=0 at its Attachment0 edge; both match the ts/us and width sides built by Beam and Trail
        w = warp_quad(src, uv, cam.W, cam.H)
        if w is None:
            continue
        patch, x0, y0 = w
        dep = float(cam.depth(quad.mean(0))) - z
        if zbuf is not None and np.isfinite(zbuf).any():
            nrm = unit(np.cross(quad[1] - quad[0], quad[3] - quad[0]))
            if nrm.any():
                dep = plane_depth(cam, quad[0], nrm, x0, y0, x0 + patch.shape[1], y0 + patch.shape[0]) - z
        r = blend_premul(frame, x0, y0, patch, 1.0, 1.0, br, le, dep, zbuf, count)
        drawn = r if r is not None else drawn
    return drawn


class Beam:
    kind = "beam"

    def __init__(self, sim, L):
        self.sim = sim
        self.L = L
        self.name = L["name"]
        p = L.get("props") or {}
        self.p = p
        self.attrs = L.get("attributes") or {}
        self.a0 = L.get("a0") or (L.get("parent") if isinstance(L.get("parent"), str) else None)
        self.a1 = L.get("a1")
        sc = sim.scale
        self.w0 = float(p.get("Width0", 1.0)) * sc
        self.w1 = float(p.get("Width1", 1.0)) * sc
        self.c0 = float(p.get("CurveSize0") or 0.0) * sc
        self.c1 = float(p.get("CurveSize1") or 0.0) * sc
        self.segs = max(1, int(p.get("Segments", 10)))
        self.mode = p.get("TextureMode", "Stretch")
        self.tlen = float(p.get("TextureLength", 1.0) or 1.0)
        self.tspeed = float(p.get("TextureSpeed") or 0.0)
        self.face = bool(p.get("FaceCamera", False))
        self.transp = seq(p.get("Transparency"), 0.0)
        self.color = cseq(p.get("Color"))
        self.le = float(p.get("LightEmission") or 0.0)
        self.br = float(p.get("Brightness") if p.get("Brightness") is not None else 1.0)
        self.z = float(p.get("ZOffset") or 0.0)
        self.tex = sim.texlib.for_layer(L)
        self.on = False
        self.t_on = 0.0

    def live(self):
        return 0

    def step(self, h, t):
        pass

    def geometry(self, t, cam):
        pl = self.sim.place
        P0, R0 = pl.frame(self.a0, t)
        P3, R1 = pl.frame(self.a1, t)
        ax0, ax1 = R0[:, 0], R1[:, 0]
        P1 = P0 + ax0 * self.c0
        P2 = P3 - ax1 * self.c1 if self.sim.assume["E19"] == "minus" else P3 + ax1 * self.c1
        n = self.segs
        tt = np.linspace(0, 1, n + 1)
        b = ((1 - tt) ** 3)[:, None] * P0 + (3 * (1 - tt) ** 2 * tt)[:, None] * P1 + \
            (3 * (1 - tt) * tt ** 2)[:, None] * P2 + (tt ** 3)[:, None] * P3
        db = (3 * (1 - tt) ** 2)[:, None] * (P1 - P0) + (6 * (1 - tt) * tt)[:, None] * (P2 - P1) + \
             (3 * tt ** 2)[:, None] * (P3 - P2)
        wd = []
        for i in range(n + 1):
            tan = unit(db[i]) if np.linalg.norm(db[i]) > 1e-9 else unit(P3 - P0)
            if self.face:
                w = unit(np.cross(tan, unit(cam.pos - b[i])))
            else:
                k = 1 if self.sim.assume["BEAMN"] == "secondary" else 2
                nrm = unit(R0[:, k] * (1 - tt[i]) + R1[:, k] * tt[i])
                w = unit(np.cross(tan, nrm))
                if not w.any():
                    w = unit(np.cross(tan, R0[:, 0]))
            wd.append(w)
        widths = self.w0 + (self.w1 - self.w0) * tt
        seglen = np.r_[0, np.cumsum(np.linalg.norm(np.diff(b, axis=0), axis=1))]
        if self.mode == "Stretch":
            reps = self.tlen if self.sim.assume["E6"] == "repeats" else max(seglen[-1], 1e-6) / self.tlen
            us = tt * reps
        else:
            us = seglen / self.tlen
        us = us - self.tspeed * (t - self.t_on)
        return b, np.array(wd), widths, tt, us

    def drawables(self, t, cam):
        if not self.on:
            return []
        b, wd, widths, tt, us = self.geometry(t, cam)
        return [(float(cam.depth(b.mean(0))) - self.z, self, (b, wd, widths, tt, us))]

    def draw(self, item, cam, frame, zbuf, count):
        b, wd, widths, tt, us = item
        return draw_ribbon(self.sim, cam, frame, zbuf, count, b, wd, widths, tt, us, (self.transp[0], self.transp[1]),
                           self.color, self.br, self.le, self.z, self.tex)


# ---------------------------------------------------------------------------------------------------------------
# Trail
# ---------------------------------------------------------------------------------------------------------------
class Trail:
    kind = "trail"

    def __init__(self, sim, L):
        self.sim = sim
        self.L = L
        self.name = L["name"]
        p = L.get("props") or {}
        self.attrs = L.get("attributes") or {}
        self.a0 = L.get("a0") or (L.get("parent") if isinstance(L.get("parent"), str) else None)
        self.a1 = L.get("a1")
        self.life = float(p.get("Lifetime", 2.0))
        self.minlen = float(p.get("MinLength", 0.1) if p.get("MinLength") is not None else 0.1)
        self.maxlen = float(p.get("MaxLength") or 0.0)
        self.wscale = seq(p.get("WidthScale"), 1.0)
        self.transp = seq(p.get("Transparency"), 0.0)
        self.color = cseq(p.get("Color"))
        self.le = float(p.get("LightEmission") or 0.0)
        self.br = float(p.get("Brightness") if p.get("Brightness") is not None else 1.0)
        self.face = bool(p.get("FaceCamera", False))
        self.mode = p.get("TextureMode", "Stretch")
        self.tlen = float(p.get("TextureLength", 1.0) or 1.0)
        self.z = 0.0
        self.tex = sim.texlib.for_layer(L)
        self.on = False
        self.pts = []                 # (t, a0, a1, travelled distance at birth)
        self.travel = 0.0
        self.last = None

    def live(self):
        return 0

    def step(self, h, t):
        t2 = t + h
        self.pts = [q for q in self.pts if t2 - q[0] < self.life]
        if not self.on:
            self.last = None
            return
        pl = self.sim.place
        a0 = pl.frame(self.a0, t2)[0]
        a1 = pl.frame(self.a1, t2)[0]
        mid = (a0 + a1) / 2
        if self.last is None or np.linalg.norm(mid - self.last) >= self.minlen:
            if self.last is not None:
                self.travel += float(np.linalg.norm(mid - self.last))
            self.pts.append((t2, a0, a1, self.travel))
            self.last = mid

    def segments(self):
        return max(0, len(self.pts) - 1)

    def drawables(self, t, cam):
        if len(self.pts) < 1:
            return []
        pl = self.sim.place
        chain = []
        if self.on:
            a0 = pl.frame(self.a0, t)[0]
            a1 = pl.frame(self.a1, t)[0]
            head_travel = self.travel + (float(np.linalg.norm((a0 + a1) / 2 - self.last)) if self.last is not None else 0)
            chain.append((t, a0, a1, head_travel))
        chain += list(reversed(self.pts))
        if len(chain) < 2:
            return []
        mids = np.array([(c[1] + c[2]) / 2 for c in chain])
        dist = np.r_[0, np.cumsum(np.linalg.norm(np.diff(mids, axis=0), axis=1))]
        if self.maxlen > 0 and dist[-1] > self.maxlen:
            keep = dist <= self.maxlen
            chain = [c for c, k in zip(chain, keep) if k]
            mids, dist = mids[keep], dist[keep]
            if len(chain) < 2:
                return []
        ages = np.array([t - c[0] for c in chain]) / max(self.life, 1e-6)
        ages = np.clip(ages, 0, 1)
        ws = seq_at(self.wscale, ages)
        pts, wd, widths = [], [], []
        for k, c in enumerate(chain):
            a0, a1 = c[1], c[2]
            m = (a0 + a1) / 2
            full = float(np.linalg.norm(a1 - a0))
            if self.face:
                tan = unit(mids[min(k + 1, len(mids) - 1)] - mids[max(k - 1, 0)])
                w = unit(np.cross(tan, unit(cam.pos - m)))
                if not w.any():
                    w = unit(a1 - a0)
            else:
                w = unit(a1 - a0)
            pts.append(m)
            wd.append(w)
            widths.append(full * max(ws[k], 0.0))
        if self.mode == "Stretch":
            us = ages * 1.0
        elif self.mode == "Static":
            us = np.array([c[3] for c in chain]) / self.tlen
        else:
            us = dist / self.tlen
        return [(float(cam.depth(np.mean(pts, 0))), self, (np.array(pts), np.array(wd), np.array(widths), ages, us))]

    def draw(self, item, cam, frame, zbuf, count):
        pts, wd, widths, ages, us = item
        return draw_ribbon(self.sim, cam, frame, zbuf, count, pts, wd, widths, ages, us,
                           (self.transp[0], self.transp[1]), self.color, self.br, self.le, 0.0, self.tex)


# ---------------------------------------------------------------------------------------------------------------
# Mesh layers (proxy shapes; the timing is exact, the silhouette is a proxy)
# ---------------------------------------------------------------------------------------------------------------
def mesh_proxy_kind(L):
    mb = L.get("mesh") or {}
    sp = (mb.get("special") or {}).get("MeshType")
    text = " ".join(str(x) for x in (mb.get("meshRole"), mb.get("meshKind"), L.get("role"), L.get("name")) if x).lower()
    if L.get("class") == "Part + Decal":
        return "decal"
    if sp in ("Sphere",):
        return "sphere"
    if sp in ("Cylinder",):
        return "cylinder"
    for kind, pat in (("crescent", r"crescent|slash|swoosh|arc"), ("torus", r"ring|shock|wave|crown|halo|donut"),
                      ("cone", r"cone|pillar|swirl|spike|column|tornado"),
                      ("sphere", r"shell|poof|sphere|orb|bubble|dome|ball|gumdrop|drop")):
        if re.search(pat, text):
            return kind
    return "box"


def proxy_faces(kind, center, R, size, nu=36, nv=10):
    s = np.asarray(size, float)
    c = np.asarray(center, float)

    def P(x, y, z):
        return c + R @ (np.array([x, y, z]) * s)
    faces = []
    if kind == "box":
        return box_faces(c, R, s)
    if kind == "sphere":
        return sphere_faces(c, R, s / 2, nu=24, nv=12)
    for i in range(nu):
        for j in range(nv):
            u0, u1 = i / nu, (i + 1) / nu
            v0, v1 = j / nv, (j + 1) / nv
            if kind in ("torus", "crescent"):
                span = 2 * math.pi if kind == "torus" else math.pi

                def pt(u, v):
                    a, b = u * span, v * 2 * math.pi
                    rr = 0.42 + 0.08 * math.cos(b)
                    return (rr * math.cos(a), 0.5 * math.sin(b), rr * math.sin(a))
            elif kind == "cone":
                def pt(u, v):
                    a = u * 2 * math.pi
                    return (0.5 * (1 - v) * math.cos(a), v - 0.5, 0.5 * (1 - v) * math.sin(a))
            else:
                def pt(u, v):
                    a = u * 2 * math.pi
                    return (0.5 * math.cos(a), v - 0.5, 0.5 * math.sin(a))
            quad = np.array([P(*pt(u0, v0)), P(*pt(u1, v0)), P(*pt(u1, v1)), P(*pt(u0, v1))])
            nrm = unit(np.cross(quad[1] - quad[0], quad[3] - quad[0]))
            faces.append((quad, nrm))
    return faces


class Mesh:
    kind = "mesh"

    def __init__(self, sim, L):
        self.sim = sim
        self.L = L
        self.name = L["name"]
        mb = L.get("mesh") or {}
        self.mb = mb
        p = L.get("props") or {}
        self.attrs = L.get("attributes") or {}
        sc = sim.scale
        par = L.get("parent")
        self.parent = par[0] if isinstance(par, list) else (par or mb.get("parentAttachment"))
        self.proxy = mesh_proxy_kind(L)
        s1 = mb.get("size1") or p.get("Size") or [1, 1, 1]
        self.size0 = v3(mb.get("size0") if mb.get("size0") is not None else s1) * sc
        self.t0 = float(mb.get("transparency0", p.get("Transparency", 0)) or 0)
        cf0 = mb.get("cframe0") or {}
        self.pos0 = v3(cf0.get("pos")) * sc
        self.rot0 = v3(cf0.get("rot"))
        self.color = hex_rgb(mb.get("color") or p.get("Color") or "#FFFFFF")
        self.material = mb.get("material") or p.get("Material") or "SmoothPlastic"
        self.tweens = []
        for tw in mb.get("tweens") or []:
            to = tw.get("to")
            if isinstance(to, dict):
                to = to.get("rot") or to.get("pos")
            self.tweens.append({"prop": tw.get("prop"), "to": to, "time": float(tw.get("time", 0) or 0),
                                "delay": float(tw.get("delay", 0) or 0), "easing": tw.get("easing", "Linear"),
                                "loop": bool(tw.get("loop"))})
        self.fire_t = None
        self.tex = sim.texlib.for_layer(L) if self.proxy == "decal" else None
        self.decal_faces = ((mb.get("decal") or {}).get("faces") or ["Top"]) if self.proxy == "decal" else []

    def live(self):
        return 0

    def step(self, h, t):
        pass

    def _value(self, prop, t, v0):
        tws = [tw for tw in self.tweens if tw["prop"] == prop]
        if self.fire_t is None or not tws:
            return v0
        local = t - self.fire_t
        v = np.array(v0, float) if not isinstance(v0, (int, float)) else float(v0)
        for tw in sorted(tws, key=lambda q: q["delay"]):
            if local < tw["delay"]:
                break
            to = tw["to"]
            to = np.array(to, float) if isinstance(to, (list, tuple)) else float(to)
            if to is None:
                continue
            if isinstance(v, np.ndarray) and not isinstance(to, np.ndarray):
                to = np.full_like(v, to)
            if tw["loop"] and prop == "Orientation":
                dps = (to - v) / max(tw["time"], 1e-6)
                v = v + dps * (local - tw["delay"])
                continue
            x = (local - tw["delay"]) / tw["time"] if tw["time"] > 0 else 1.0
            if tw["loop"]:
                x = x % 1.0
            e = ease(tw["easing"], min(x, 1.0))
            v = v + (to - v) * e
        return v

    def state(self, t):
        size = self._value("Size", t, self.size0)
        tr = float(self._value("Transparency", t, self.t0))
        if self.proxy == "decal":
            tr = float(self._value("Decal.Transparency", t, tr))
        rot = self._value("Orientation", t, self.rot0)
        pos = self._value("Position", t, self.pos0)
        col = self._value("Color", t, self.color) if any(tw["prop"] == "Color" for tw in self.tweens) else self.color
        return size, tr, rot, pos, col

    def drawables(self, t, cam):
        size, tr, rot, pos, col = self.state(t)
        if tr >= 0.995 or float(np.min(size)) <= 1e-4 and self.proxy != "decal":
            return []
        base_pos, base_R = self.sim.place.frame(self.parent, t) if self.parent else \
            (self.sim.place.apos, self.sim.place.arot)
        R = base_R @ orientation(rot)
        C = base_pos + base_R @ pos
        return [(float(cam.depth(C)), self, (C, R, size, tr, col))]

    def draw(self, item, cam, frame, zbuf, count):
        C, R, size, tr, col = item
        H, W = frame.shape[:2]
        if self.proxy == "decal":
            faces = box_faces(C, R, size)
            names = {(1, 1): "Top", (1, -1): "Bottom", (2, -1): "Front", (2, 1): "Back", (0, 1): "Right", (0, -1): "Left"}
            drawn = None
            idx = 0
            for ax in range(3):
                for s in (-1, 1):
                    quad, n = faces[idx]
                    idx += 1
                    if names[(ax, s)] not in self.decal_faces:
                        continue
                    uv, d = cam.project(quad)
                    if (d <= 0.05).any():
                        continue
                    img = self.tex.get(0, float(np.ptp(uv, 0).max()))
                    w = warp_quad(img, uv, W, H)
                    if w is None:
                        continue
                    patch, x0, y0 = w
                    drawn = blend_premul(frame, x0, y0, patch, 1.0 - tr, col, 1.0, 0.0,
                                         float(cam.depth(C)), zbuf, count)
            return drawn
        layer = frame.copy()
        lz = np.full(frame.shape[:2], np.inf, np.float32)
        if zbuf is not None:
            lz = zbuf.copy()
        faces = proxy_faces(self.proxy, C, R, size)
        neon = str(self.material).lower() == "neon"
        faces.sort(key=lambda f: -float(cam.depth(f[0].mean(0))))
        draw_faces(cam, faces, np.clip(col * (1.15 if neon else 1.0), 0, 1), layer, lz, 1.0, shade=not neon,
                   cull=self.proxy in ("box", "sphere"))
        mask = (lz < (zbuf if zbuf is not None else np.inf)) if zbuf is not None else np.isfinite(lz)
        a = (1.0 - tr) * mask.astype(np.float32)
        frame[:] = frame * (1 - a[..., None]) + layer * a[..., None]
        if count is not None:
            np.maximum(count, a, out=count)
        return a


# ---------------------------------------------------------------------------------------------------------------
# UI layers (ImageLabel stacks: FxPlayer's UI track)
# ---------------------------------------------------------------------------------------------------------------
class UiLayer:
    kind = "ui"

    def __init__(self, sim, L):
        self.sim = sim
        self.L = L
        self.name = L["name"]
        u = L.get("ui") or {}
        p = L.get("props") or {}
        self.attrs = L.get("attributes") or {}
        self.life = max(float(u.get("lifetime_s", 1.0)), 1e-3)
        self.delay = float(u.get("delay_s", 0.0))
        self.hold = bool(u.get("hold", False))
        self.spin = float(u.get("spin_dps", 0.0))
        self.pulse = float(u.get("pulse_hz", 0.0))
        sk = u.get("sizeKeysH") or [[0, 1], [1, 1]]
        self.sT = np.array([k[0] for k in sk], float)
        self.sV = np.array([k[1] for k in sk], float)
        tk = u.get("transparencyKeys") or [[0, 0], [1, 0]]
        self.tT = np.array([k[0] for k in tk], float)
        self.tV = np.array([k[1] for k in tk], float)
        rr = u.get("startRotation") or [0, 0]
        self.rot0 = float(sim.ui_rng.uniform(rr[0], rr[1])) if rr[1] != rr[0] else float(rr[0])
        self.zi = int(p.get("ZIndex", 1) or 1)
        self.color = hex_rgb(p.get("ImageColor3") or p.get("BackgroundColor3") or "#FFFFFF")
        self.tex = sim.texlib.for_layer(L)
        self.settle = 1.0
        for i in range(len(self.sV) - 1, 0, -1):
            self.settle = self.sT[i]
            if self.sV[i - 1] != self.sV[-1]:
                break
            self.settle = self.sT[i - 1]
        self.fire_t = None

    def live(self):
        return 0

    def step(self, h, t):
        pass

    def visible_at(self, t):
        if self.fire_t is None:
            return None
        lt = t - self.fire_t - self.delay
        if lt < 0:
            return None
        u = lt / self.life
        if u > 1:
            if not self.hold:
                return None
            u = 1.0
        s = float(np.interp(u, self.sT, self.sV))
        held = lt - self.settle * self.life
        if self.pulse > 0 and held > 0:
            s *= 1 + 0.03 * math.sin(2 * math.pi * self.pulse * held)
        tr = float(np.interp(u, self.tT, self.tV))
        return s, tr, self.rot0 + self.spin * lt

    def draw_ui(self, t, frame, anchor_px, h_px):
        st = self.visible_at(t)
        if st is None:
            return None
        s, tr, rot = st
        if tr >= 0.999 or s <= 1e-4:
            return None
        side = s * h_px * self.sim.scale
        cx, cy = anchor_px
        th = math.radians(rot)
        c, sn = math.cos(th), math.sin(th)
        corners = []
        for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            px, py = x * side / 2, y * side / 2
            corners.append((cx + px * c - py * sn, cy + px * sn + py * c))   # GUI Rotation: clockwise on screen
        img = self.tex.get(0, side)
        H, W = frame.shape[:2]
        w = warp_quad(img, np.array(corners), W, H)
        if w is None:
            return None
        patch, x0, y0 = w
        return blend_premul(frame, x0, y0, patch, 1.0 - tr, self.color, 1.0, 0.0)


# ---------------------------------------------------------------------------------------------------------------
# one recipe instance in the scene
# ---------------------------------------------------------------------------------------------------------------
WORLD_CLASSES = ("ParticleEmitter", "Beam", "Trail", "MeshPart", "Part + SpecialMesh", "Part + Decal")
UI_CLASSES = ("ImageLabel", "Frame", "CanvasGroup")


class EffectSim:
    """The layers of one recipe placed in the world, fired like FxPlayer does."""

    def __init__(self, doc, opts, cam, texlib, tag, t_offset=0.0, base_dir=None):
        self.opts = opts
        self.tier = opts.get("tier") or (doc.get("meta") or {}).get("tier") or \
            ((doc.get("meta") or {}).get("tiers") or [None])[0] or doc.get("referenceTier")
        self.doc = F.tier_view(doc, self.tier) if self.tier else doc
        self.meta = self.doc.get("meta") or {}
        self.tag = tag
        self.seed = int(opts.get("seed", 1))
        self.assume = opts["assume"]
        self.size_mult = float(opts.get("size_mult", 2.0))
        self.scale = float(opts.get("pop_scale") or 1.0)
        self.texlib = texlib
        self.t_offset = t_offset
        self.base_dir = base_dir
        self.cam = cam
        cam_pair = (list(cam.pos), list(cam.pos + cam.forward * 10.0))
        self.place = Placement(self.doc, cam_pair, self.scale, opts.get("anchor_override"))
        self.ui_rng = np.random.default_rng([self.seed, 77])
        self.layers = []
        self.not_drawn = []
        self.skipped = []
        self.warnings = []
        self.events = []
        self.is_ui = any(L.get("class") in UI_CLASSES for L in self.doc.get("layers") or [])
        viewer = opts.get("viewer", "spectator")
        dim = bool(opts.get("dim"))
        self.x4_blocked = (not self.is_ui and viewer == "owner" and dim and not self.meta.get("dim"))
        rm = self.meta.get("reduced_motion", "off")
        focal = self.meta.get("focal")
        for L in self.doc.get("layers") or []:
            cls = L.get("class")
            lv = (L.get("attributes") or {}).get("Viewers") or self.meta.get("viewers") or "all"
            if lv in ("owner", "owner_ui") and viewer != "owner" or lv == "spectators" and viewer == "owner":
                self.skipped.append(f"{L['name']}: Viewers {lv}")
                continue
            if self.x4_blocked and cls not in UI_CLASSES:
                self.skipped.append(f"{L['name']}: X4 (CandyDim up on the owner; the effect is not built with dim)")
                continue
            if opts.get("place") and L.get("places") and opts["place"] not in L["places"]:
                self.skipped.append(f"{L['name']}: not in the place {opts['place']} (places {', '.join(L['places'])})")
                continue            # FxPlayer drops it the same way (opts.place against FxPlaces)
            if opts.get("reduced"):
                motion = (L.get("attributes") or {}).get("Motion")
                if rm == "off" or motion in ("flash", "rays", "confetti") or \
                        ((rm == "hero_only" or (rm == "static" and cls not in UI_CLASSES)) and L["name"] != focal):
                    self.skipped.append(f"{L['name']}: reduced motion ({rm})")
                    continue
            parents = L.get("parent")
            parents = parents if isinstance(parents, list) else [parents]
            copies = int(L.get("copies") or 1)
            if cls == "ParticleEmitter":
                insts = []
                for par in parents:
                    if par not in self.place.atts and par not in self.place.parts:
                        self.not_drawn.append(f"{L['name']}: parent {par!r} is not in the recipe")
                        continue
                    for c in range(copies):
                        insts.append(Emitter(self, L, par, c))
                # copies of one loop layer start out of step, as recipe2luau's FxPhase and FxPlayer do (TM5)
                looping = (L.get("fire") or {}).get("mode") in ("loop", "spurt") and                     not (L.get("attributes") or {}).get("EmitCount")
                step = float((L.get("attributes") or {}).get("EmitDelayStep") or 0.0)
                for i, e in enumerate(insts):
                    e.phase = i / len(insts) if looping and len(insts) > 1 else 0.0
                    e.slot_delay = step * i     # TM3: the slots of a stepped glint tail fire one after another
                self.layers.extend(insts)
            elif cls == "Beam":
                b = Beam(self, L)
                if b.a0 not in self.place.atts or b.a1 not in self.place.atts:
                    self.not_drawn.append(f"{L['name']}: beam attachments {b.a0!r}/{b.a1!r} not in the recipe")
                    continue
                self.layers.append(b)
            elif cls == "Trail":
                tr = Trail(self, L)
                if tr.a0 not in self.place.atts or tr.a1 not in self.place.atts:
                    self.not_drawn.append(f"{L['name']}: trail attachments {tr.a0!r}/{tr.a1!r} not in the recipe")
                    continue
                self.layers.append(tr)
            elif cls in ("MeshPart", "Part + SpecialMesh", "Part + Decal"):
                self.layers.append(Mesh(self, L))
            elif cls in UI_CLASSES:
                self.layers.append(UiLayer(self, L))
            else:
                self.not_drawn.append(f"{L['name']}: {cls} is not drawn (lights and highlights have no sprite)")
        self._schedule()

    def _schedule(self):
        """FxPlayer's firing (runtime/FxPlayer.luau fireEmitter / fireWindow / fireTweens / uiTrack)."""
        off = self.t_offset
        for lay in self.layers:
            a = lay.attrs
            mode = (lay.L.get("fire") or {}).get("mode", "burst")
            if lay.kind == "particles":
                delay = float(a.get("EmitDelay") or 0.0) + getattr(lay, "slot_delay", 0.0)
                count = float(a.get("EmitCount") or 0.0)
                window = float(a.get("EmitDuration") or 0.0)
                duration = float(a.get("Duration") or 0.0)
                if count > 0:
                    self.events.append((off + delay, "emit", lay, count))
                on_for = window if window > 0 else duration
                if window > 0 or (lay.rate > 0 and (mode in ("loop", "spurt") or count == 0)):
                    start = delay + (getattr(lay, "phase", 0.0) / lay.rate if lay.rate > 0 else 0.0)
                    self.events.append((off + start, "on", lay, None))
                    if on_for > 0:
                        self.events.append((off + start + on_for, "off", lay, None))
            elif lay.kind in ("beam", "trail"):
                start = float(a.get("StartDelay", a.get("EmitDelay", 0.0)) or 0.0)
                finish = float(a.get("EndDelay", 0.25) if a.get("EndDelay") is not None else 0.25)
                duration = float(a.get("Duration") or 0.0)
                if duration > 0 and a.get("EndDelay") is None:
                    finish = start + duration
                if mode == "loop" and a.get("EndDelay") is None and duration <= 0:
                    self.warnings.append(f"{lay.name}: fire mode loop, but FxPlayer switches a {lay.kind} off at "
                                         "EndDelay (default 0.25 s): set EndDelay or Duration")
                self.events.append((off + start, "on", lay, None))
                self.events.append((off + finish, "off", lay, None))
            elif lay.kind == "mesh":
                self.events.append((off + float(a.get("EmitDelay") or 0.0), "fire", lay, None))
            elif lay.kind == "ui":
                self.events.append((off, "fire", lay, None))
        self.events.sort(key=lambda e: e[0])

    def loop_like(self):
        if self.meta.get("kind") in ("loop", "ambient", "hold"):
            return True
        return False

    def end_time(self):
        """Seconds after the trigger when the effect is finished (FxPlayer layerEnd), capped for loops."""
        cm = ((self.doc.get("firing") or {}).get("contract") or {}).get("cleanup_ms")
        ends = []
        for lay in self.layers:
            a = lay.attrs
            delay = float(a.get("EmitDelay") or 0.0) + getattr(lay, "slot_delay", 0.0)
            if lay.kind == "particles":
                window = float(a.get("EmitDuration") or a.get("Duration") or 0.0)
                mode = (lay.L.get("fire") or {}).get("mode", "burst")
                if mode == "loop" and window <= 0:
                    continue
                ends.append(delay + window + lay.life[1] / max(lay.ts, 1e-3))
            elif lay.kind == "beam":
                ends.append(max(float(a.get("EndDelay", 0.25) or 0.25), float(a.get("Duration") or 0)))
            elif lay.kind == "trail":
                ends.append(max(float(a.get("EndDelay", 0.25) or 0.25), float(a.get("Duration") or 0)) + lay.life)
            elif lay.kind == "mesh":
                e = delay
                for tw in lay.tweens:
                    if not tw["loop"]:
                        e = max(e, delay + tw["delay"] + tw["time"])
                ends.append(e)
            elif lay.kind == "ui":
                if not lay.hold:
                    ends.append(lay.delay + lay.life)
                else:
                    ends.append(lay.delay + lay.life + 0.5)
        end = max(ends) if ends else 1.0
        if isinstance(cm, (int, float)) and cm > 0:
            end = max(end, cm / 1000.0 - 0.2)
        return self.t_offset + end

    def max_life(self):
        m = 0.0
        for lay in self.layers:
            if lay.kind == "particles":
                m = max(m, lay.life[1] / max(lay.ts, 1e-3))
            elif lay.kind == "trail":
                m = max(m, lay.life)
        return m


def fire_event(ev, t):
    _, what, lay, arg = ev
    if what == "emit":
        lay.emit(arg, t)
    elif what == "on":
        lay.on = True
        if lay.kind == "beam":
            lay.t_on = t
    elif what == "off":
        lay.on = False
    elif what == "fire":
        lay.fire_t = t


# ---------------------------------------------------------------------------------------------------------------
# the scene: camera, backdrop, solids, effects; stepping and rendering
# ---------------------------------------------------------------------------------------------------------------
def load_recipe(path):
    path = Path(path)
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise InputError(f"{path}: {e}") from None
    if doc.get("schema") != SCHEMA_ID:
        raise InputError(f"{path.name}: not a {SCHEMA_ID} recipe (the old format runs in vfxpreview.py sim)")
    return doc


def parse_assume(items):
    a = dict(DEFAULT_ASSUME)
    for item in items or []:
        for kv in str(item).split(","):
            if not kv.strip():
                continue
            if "=" not in kv:
                raise InputError(f"--assume {kv!r}: expected ID=VALUE")
            k, v = (x.strip() for x in kv.split("=", 1))
            k = k.upper()
            if k not in ASSUME_CHOICES or v not in ASSUME_CHOICES[k]:
                raise InputError(f"--assume {k}={v}: choices {ASSUME_CHOICES.get(k, 'unknown id')}")
            a[k] = v
    return a


def _xyz(s):
    try:
        v = [float(x) for x in str(s).split(",")]
    except ValueError:
        raise InputError(f"{s!r}: expected X,Y,Z") from None
    if len(v) != 3:
        raise InputError(f"{s!r}: expected X,Y,Z")
    return v


def make_camera(doc, opts):
    W, H = opts.get("res", (1280, 720))
    fov = float(opts.get("fov") or 70.0)
    if opts.get("cam_pos") is not None and opts.get("cam_look") is not None:
        return Camera.look(np.array(opts["cam_pos"], float), np.array(opts["cam_look"], float), fov_deg=fov, W=W, H=H,
                           name="explicit")
    name = opts.get("camera")
    cw = F.camera_world(doc, name) if name else F.camera_world(doc)
    cname = name or (doc.get("camera") or {}).get("name") or "booth_wide"
    if cw is None:
        cw = F.camera_world(doc, "booth_wide")
        cname = f"booth_wide (fallback: camera {cname!r} has no position)"
    pos, look = np.array(cw[0], float), np.array(cw[1], float)
    if opts.get("fov") is None:
        c = F.CAMERAS.get(name or (doc.get("camera") or {}).get("name") or "", {})
        fov = float((doc.get("camera") or {}).get("fovDeg") or c.get("fovDeg") or 70.0)
    view = opts.get("view", "recipe")
    if view in VIEW_DIST:
        apos, _ = F.anchor_world(doc)
        target = np.array(apos, float)
        fwd = unit(look - pos)
        pos = target - fwd * VIEW_DIST[view]
        look = target
        cname += f" at {VIEW_DIST[view]} studs ({view})"
    return Camera.look(pos, look, fov_deg=fov, W=W, H=H, name=cname)


def frame_camera(fr, img_shape, anchor_world):
    """A camera that puts anchor_world at the frame's anchor pixel with its px_per_stud and ground_squash."""
    H, W = img_shape[:2]
    f = (H / 2.0) / math.tan(math.radians(35.0))
    ppu = float(fr.get("px_per_stud") or 22.4)
    d = f / ppu
    pitch = math.asin(min(0.95, float(fr.get("ground_squash", 0.2))))
    fwd = np.array([0.0, -math.sin(pitch), -math.cos(pitch)])
    A = np.array(anchor_world, float)
    pos = A - fwd * d
    ax, ay = fr["anchor"]
    return Camera.look(pos, A, fov_deg=70.0, W=W, H=H, cx=ax, cy=ay, name=f"frame {fr.get('_name')}")


def backdrop_image(kind, W, H):
    if kind in ("sky", "dim") and (PLATES_DIR / f"plate_{kind}.png").is_file():
        return backdrop_image(str(PLATES_DIR / f"plate_{kind}.png"), W, H)      # the skill's own plates (default)
    if kind in ("sky", "dim", "sky-model", "dim-model"):
        g = parse_hex_grid(_SKY)
    elif kind == "dark":
        g = parse_hex_grid(_DARK)
    else:
        # a capture keeps its aspect: scaled to the viewport width, it is the TOP of the viewport (booth stills are
        # the top 706 rows of 720); a shorter image is padded down with its last row, a taller one cropped
        src = Image.open(kind).convert("RGB")
        h = max(1, int(round(src.height * W / src.width)))
        im = np.asarray(src.resize((W, h), Image.LANCZOS) if (W, h) != src.size else src, np.float32) / 255.0
        if h < H:
            im = np.concatenate([im, np.repeat(im[-1:], H - h, 0)], 0)
        return np.ascontiguousarray(im[:H])
    img = cv2.resize(g, (W, H), interpolation=cv2.INTER_CUBIC)
    img = np.clip(img, 0, 1).astype(np.float32)
    if kind in ("dim", "dim-model"):
        img = img * (1 - DIM_ALPHA) + np.array(DIM_RGB, np.float32) * DIM_ALPHA
    return img


R6 = [("Torso", (0, 0, 0), (2, 2, 1)), ("Head", (0, 1.5, 0), (1.2, 1.0, 1.0)), ("LeftArm", (-1.5, 0, 0), (1, 2, 1)),
      ("RightArm", (1.5, 0, 0), (1, 2, 1)), ("LeftLeg", (-0.5, -2, 0), (1, 2, 1)), ("RightLeg", (0.5, -2, 0), (1, 2, 1))]
BODY_RGB = (0.80, 0.78, 0.86)


class Scene:
    def __init__(self, recipes, opts):
        """recipes: [(doc, path, t_offset_s)]"""
        self.opts = opts
        self.assume = opts["assume"]
        doc0, path0, _ = recipes[0]
        self.frames_entry = None
        self.frame_img = None
        base_dir = Path(path0).resolve().parent if path0 else None
        self.texlib = TexLib(opts.get("textures"), base_dir)
        if opts.get("frames"):
            self._frame_backdrop(opts["frames"], opts.get("frame"), doc0)
        else:
            self.cam = make_camera(doc0, opts)
            bd = opts.get("backdrop") or "sky"
            self.backdrop_kind = bd
            self.backdrop = backdrop_image(bd, self.cam.W, self.cam.H)
        self.effects = []
        for k, (doc, path, off) in enumerate(recipes):
            eff = EffectSim(doc, opts, self.cam, self.texlib, tag=f"{k}:{(doc.get('meta') or {}).get('name')}",
                            t_offset=off, base_dir=Path(path).resolve().parent if path else None)
            self.effects.append(eff)
            for ex in doc.get("existing") or []:
                self._existing(ex, eff, path, off, doc)
        self.solids = []
        self._build_solids(doc0)
        self._empty = None
        self.dim_on = opts.get("viewer") == "owner" and bool(opts.get("dim"))

    # -- backdrop from a Candy capture frame ------------------------------------------------------------
    def _frame_backdrop(self, frames_path, name, doc):
        fp = Path(frames_path)
        frames = json.loads(fp.read_text(encoding="utf-8"))
        if not name or name not in frames:
            raise InputError(f"--frame {name!r} not in {fp.name}")
        fr = dict(frames[name], _name=name)
        img = np.asarray(Image.open(fp.parent / fr["image"]).convert("RGB"), np.float32) / 255.0
        if fr.get("crop"):
            x, y, w, h = fr["crop"]
            img = img[y:y + h, x:x + w]
        self.frames_entry = fr
        self.frames_base = fp.parent
        self.frame_img = img
        apos, _ = F.anchor_world(doc)
        if fr.get("units", "studs") == "H":
            self.cam = Camera.look(np.array(apos) + [0, 0, 30.0], np.array(apos, float), W=img.shape[1],
                                   H=img.shape[0], cx=fr["anchor"][0], cy=fr["anchor"][1], name=f"frame {name}")
        else:
            self.cam = frame_camera(fr, img.shape, apos)
        self.backdrop_kind = f"frame:{name}"
        self.backdrop = img.copy()

    def _existing(self, ex, eff, path, off, doc):
        nm = ex.get("name")
        if ex.get("status") != "kept":
            return
        rp = ex.get("recipe")
        if not rp:
            eff.not_drawn.append(f"existing {nm}: no `recipe` file to draw it from")
            return
        cand = [Path(rp)]
        if path:
            cand.insert(0, Path(path).resolve().parent / rp)
        f = next((c for c in cand if c.is_file()), None)
        if f is None:
            eff.not_drawn.append(f"existing {nm}: recipe {rp} not found")
            return
        try:
            sub = json.loads(f.read_text(encoding="utf-8"))
        except ValueError as e:
            eff.not_drawn.append(f"existing {nm}: {e}")
            return
        if sub.get("schema") != SCHEMA_ID:
            try:
                spec = importlib.util.spec_from_file_location("fxconvert", COMP_SCRIPTS / "fxconvert.py")
                fxc = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(fxc)
                sub = fxc.from_old(sub, nm)
                sub["anchor"] = copy.deepcopy(doc.get("anchor"))
                sub["camera"] = copy.deepcopy(doc.get("camera"))
            except Exception as e:     # an old recipe the converter cannot read: report it, never skip silently
                eff.not_drawn.append(f"existing {nm}: old-format recipe not converted ({type(e).__name__}: {e})")
                return
        self.effects.append(EffectSim(sub, self.opts, self.cam, self.texlib, tag=f"existing:{nm}", t_offset=off,
                                      base_dir=f.parent))

    # -- solids --------------------------------------------------------------------------------------------------
    def _build_solids(self, doc):
        pl = self.effects[0].place
        body = self.opts.get("body", "auto")
        anchor = doc.get("anchor") or {}
        if body == "auto":
            ref = str(anchor.get("ref") or "")
            body = "r6" if anchor.get("kind") == "character" else ("pet" if "Pet" in ref else "none")
        if body == "r6":
            ref = str(anchor.get("ref") or "")
            shift = np.array([0.0, -1.5, 0.0]) if "Head" in ref else np.zeros(3)
            for nm, off, size in R6:
                c = pl.apos + pl.arot @ (np.array(off, float) + shift)
                self.solids.append({"name": nm, "kind": "box", "center": c, "R": pl.arot, "size": np.array(size, float),
                                    "color": BODY_RGB, "draw": True})
        elif body == "pet":
            self.solids.append({"name": "Pet", "kind": "sphere", "center": pl.apos.copy(), "R": pl.arot,
                                "size": np.array([2.5, 2.3, 2.5]), "color": (0.98, 0.86, 0.72), "draw": True})
        for s in doc.get("solids") or []:
            c = pl.to_world(s.get("center") or [0, 0, 0])
            if s.get("kind") == "altar_dice":
                R = pl.arot @ mat(F.rot_x(22.0))
                self.solids.append({"name": s.get("name", "Dice"), "kind": "box", "center": c, "R": R,
                                    "size": np.array([4.6, 4.6, 4.6]), "color": (0.97, 0.95, 1.0), "draw": True})
            elif s.get("kind") == "sphere":
                r = float(s.get("radius") or 1.0)
                self.solids.append({"name": s.get("name"), "kind": "sphere", "center": c, "R": pl.arot,
                                    "size": np.array([2 * r] * 3), "color": (0.9, 0.9, 0.95), "draw": True})
            elif s.get("kind") == "box":
                self.solids.append({"name": s.get("name"), "kind": "box", "center": c, "R": pl.arot,
                                    "size": v3(s.get("size"), (1, 1, 1)), "color": (0.9, 0.9, 0.95), "draw": True})
        for p in [doc.get("host") or {}] + list(doc.get("parts") or []):
            tr = p.get("Transparency", 1)
            if isinstance(tr, (int, float)) and tr < 1 and p.get("name") in pl.parts:
                pos, R = pl.part_world(p["name"], 0.0)
                col = tuple(hex_rgb(p["Color"])) if isinstance(p.get("Color"), str) else (0.64, 0.64, 0.65)
                self.solids.append({"name": p["name"], "kind": "sphere" if p.get("Shape") == "Ball" else "box",
                                    "center": pos, "R": R, "size": pl.size_of(p["name"]), "color": col,
                                    "alpha": 1 - float(tr), "draw": True})
        if self.opts.get("scene"):
            sc = json.loads(Path(self.opts["scene"]).read_text(encoding="utf-8"))
            for s in sc.get("solids") or []:
                cf = s.get("cframe") or {}
                pos = v3(cf.get("pos"))
                R = orientation(cf.get("rot"))
                if s.get("frame", "world") == "anchor":
                    pos = pl.apos + pl.arot @ pos
                    R = pl.arot @ R
                col = tuple(hex_rgb(s["color"])) if isinstance(s.get("color"), str) else (0.6, 0.6, 0.62)
                self.solids.append({"name": s.get("name"), "kind": s.get("kind", "box"), "center": pos, "R": R,
                                    "size": v3(s.get("size"), (1, 1, 1)), "color": col,
                                    "alpha": float(s.get("alpha", 1.0)), "draw": s.get("draw", True)})

    def empty(self):
        """(backdrop with the solids drawn, z-buffer) - the same view without the effect."""
        if self._empty is None:
            img = self.backdrop.copy()
            z = np.full(img.shape[:2], np.inf, np.float32)
            on_plate = self.frame_img is None
            for s in sorted(self.solids, key=lambda q: -float(self.cam.depth(q["center"]))):
                faces = box_faces(s["center"], s["R"], s["size"]) if s["kind"] == "box" else \
                    sphere_faces(s["center"], s["R"], s["size"] / 2)
                # a see-through part is drawn in the transparent pass: it never hides particles (booth p02u0055)
                if s.get("draw", True) and on_plate:
                    draw_faces(self.cam, faces, s["color"], img, z, s.get("alpha", 1.0))
                elif s.get("alpha", 1.0) >= 0.99:
                    draw_faces(self.cam, faces, s["color"], np.zeros_like(img), z, 1.0)
            self._empty = (img, z)
        return self._empty

    def reference(self):
        """The same view without the effect, as the viewer sees it (CandyDim included)."""
        img = self.empty()[0]
        if self.dim_on:
            img = img * (1 - DIM_ALPHA) + np.array(DIM_RGB, np.float32) * DIM_ALPHA
        return img

    # -- time ----------------------------------------------------------------------------------------------------
    def timeline(self):
        """(t_start of the pre-roll, t0 of the first recorded frame, t_end)."""
        ends = [e.end_time() for e in self.effects]
        loop = any(e.loop_like() for e in self.effects)
        warm = max((e.max_life() for e in self.effects), default=1.0) + 0.25
        if loop:
            dur = float(self.opts.get("duration") or 2.0)
            return -min(warm, 6.0), 0.0, dur
        end = max(ends) + 0.25
        if self.opts.get("duration"):
            end = float(self.opts["duration"])
        return -0.1, -0.1, min(end, 8.0)

    def run(self, times, want_frames=True):
        """Steps the scene and renders at `times` (seconds, sorted). Returns a list of dicts."""
        eng = float(self.opts.get("engine_fps", 60.0))
        dt = 1.0 / eng
        t_start = min(self.timeline()[0], times[0] if times else 0.0)
        t = t_start
        events = sorted((ev for e in self.effects for ev in e.events), key=lambda q: q[0])
        loop = any(e.loop_like() for e in self.effects)
        if loop:           # loops run from the pre-roll: their "trigger" is the start of the warm-up
            shift = t_start
            events = [(ev[0] + shift, *ev[1:]) for ev in events]
            for e in self.effects:
                for lay in e.layers:
                    if lay.kind == "beam":
                        lay.t_on = t_start
        ei = 0
        out = []
        layers = [lay for e in self.effects for lay in e.layers]
        for T in times:
            while True:
                while ei < len(events) and events[ei][0] <= t + 1e-9:
                    fire_event(events[ei], t)
                    ei += 1
                if t >= T - 1e-9:
                    break
                nxt = T
                if ei < len(events):
                    nxt = min(nxt, events[ei][0])
                h = min(dt, nxt - t)
                if h <= 1e-9:
                    h = min(dt, T - t)
                    if h <= 1e-9:
                        break
                for lay in layers:
                    lay.step(h, t)
                t += h
            out.append(self.render(T) if want_frames else {"t": T})
        return out

    def render(self, t):
        cam = self.cam
        base, zbuf = self.empty()
        frame = base.copy()
        count = np.zeros(frame.shape[:2], np.float32)
        items = []
        live = 0
        on = {"beams": 0, "trails": 0, "meshes": 0}
        for e in self.effects:
            for lay in e.layers:
                if lay.kind == "ui":
                    continue
                live += lay.live()
                ds = lay.drawables(t, cam)
                if ds:
                    if lay.kind == "beam":
                        on["beams"] += 1
                    elif lay.kind == "trail":
                        on["trails"] += 1
                    elif lay.kind == "mesh":
                        on["meshes"] += 1
                items += ds
        items.sort(key=lambda q: -q[0])
        zb = zbuf if np.isfinite(zbuf).any() else None
        for depth, lay, item in items:
            lay.draw(item, cam, frame, zb, count)
        frame = np.clip(frame, 0.0, 1.0)
        if self.frames_entry is not None:
            frame = self._paste_regions(frame, base)
        if self.dim_on:
            frame = frame * (1 - DIM_ALPHA) + np.array(DIM_RGB, np.float32) * DIM_ALPHA
        ui = [lay for e in self.effects for lay in e.layers if lay.kind == "ui"]
        if ui:
            apx, hpx = self.ui_anchor()
            for lay in sorted(ui, key=lambda q: q.zi):
                lay.draw_ui(t, frame, apx, hpx)
            frame = np.clip(frame, 0.0, 1.0)
        return {"t": t, "img": frame, "alpha": count, "live": live, **on}

    def ui_anchor(self):
        fr = self.frames_entry
        if fr is not None and fr.get("units") == "H":
            return tuple(fr["anchor"]), float(fr.get("H", 100))
        if self.opts.get("ui_anchor") is not None:
            return tuple(self.opts["ui_anchor"]), float(self.opts.get("ui_h") or 0.3 * self.cam.H)
        return (self.cam.W / 2.0, self.cam.H / 2.0), float(self.opts.get("ui_h") or 0.3 * self.cam.H)

    def _paste_regions(self, frame, base):
        fr = self.frames_entry
        regs = list(fr.get("front") or []) + list(fr.get("above") or [])
        if not regs:
            return frame
        try:
            import vfxpreview as VP      # noqa: E402  (the old simulator's region masks: rect, round, ink, poly)
        except ImportError:
            sys.path.insert(0, str(ART_SCRIPTS))
            import vfxpreview as VP      # noqa: E402
        m = VP.region_mask(regs, base)
        if m is None:
            return frame
        m = m.astype(np.float32)[..., None]
        return frame * (1 - m) + base * m

    # -- scene facts for metrics ---------------------------------------------------------------------------------
    def anchor_px(self):
        pl = self.effects[0].place
        uv, d = self.cam.project(pl.apos[None, :])
        return uv[0], float(d[0])


# ---------------------------------------------------------------------------------------------------------------
# metrics (PLAYBOOK 0.4; a port of refstudy fxmeasure.frame_metrics)
# ---------------------------------------------------------------------------------------------------------------
def wcag_lum(rgb):
    a = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def frame_metrics(img, plate):
    f = img * 255.0
    p = plate * 255.0
    d = np.abs(f - p).sum(2)
    ch = d > 40
    area = ch.size
    n = int(ch.sum())
    gray = f[::4, ::4].mean(2)
    gp = p[::4, ::4].mean(2)
    m = {"coverage": n / area, "white": float((ch & (f > 235).all(2)).sum() / area), "energy": float(d.mean()),
         "energyBooth": float(np.abs(gray - gp).mean())}
    if n == 0:
        m.update(darker=0.0, dark3=0.0)
        return m, ch
    L, Lp = f.mean(2), p.mean(2)
    m["darker"] = float((L[ch] < Lp[ch] - 10).mean())
    lf, lp = wcag_lum(img), wcag_lum(plate)
    cr = (np.maximum(lf, lp) + 0.05) / (np.minimum(lf, lp) + 0.05)
    m["dark3"] = float((ch & (lf < lp) & (cr >= 3.0))[ch].mean())
    return m, ch


def outline_continuity(img, plate, ch):
    """R1 mode B: share of the changed silhouette's perimeter within 2 px of a dark band >= 2 px wide."""
    if not ch.any():
        return 0.0
    f, p = img * 255.0, plate * 255.0
    L, Lp = f.mean(2), p.mean(2)
    lf, lp = wcag_lum(img), wcag_lum(plate)
    cr = (np.maximum(lf, lp) + 0.05) / (np.minimum(lf, lp) + 0.05)
    dark = ch & (lf < lp) & (cr >= 3.0) & (L <= Lp - 60)
    fill = ndimage.binary_closing(ch, np.ones((3, 3)), iterations=2)
    perim = fill & ~ndimage.binary_erosion(fill, np.ones((3, 3)))
    darkW = ndimage.binary_opening(dark, np.ones((2, 2)))
    near = ndimage.binary_dilation(darkW, np.ones((3, 3)), iterations=2)
    return float((perim & near).sum() / max(perim.sum(), 1))


def keepout_masks(scene, shape):
    """name -> (mask, contain) from the recipe keepouts (projected) and the frames.json keep-outs."""
    out = {}
    cam = scene.cam
    H, W = shape[:2]
    pl = scene.effects[0].place
    for k in (scene.effects[0].doc.get("keepouts") or []):
        c = pl.to_world(k.get("center") or [0, 0, 0])
        m = np.zeros((H, W), np.uint8)
        if k.get("kind") == "box":
            faces = box_faces(c, pl.arot, v3(k.get("size"), (1, 1, 1)))
            for quad, _ in faces:
                uv, d = cam.project(quad)
                if (d > 0.05).all():
                    cv2.fillConvexPoly(m, np.round(uv).astype(np.int32), 1)
        elif k.get("kind") == "disc":
            r = float(k.get("radius") or 1.0)
            ang = np.linspace(0, 2 * math.pi, 64, endpoint=False)
            pts = np.stack([c + pl.arot @ np.array([r * math.cos(a), 0, r * math.sin(a)]) for a in ang])
            uv, d = cam.project(pts)
            if (d > 0.05).all():
                cv2.fillPoly(m, [np.round(uv).astype(np.int32)], 1)
        else:
            r = float(k.get("radius") or 1.0)
            uv, d = cam.project(c[None, :])
            if d[0] > 0.05:
                cv2.circle(m, (int(round(uv[0][0])), int(round(uv[0][1]))), max(1, int(round(cam.ppu(d[0]) * r))), 1, -1)
        out[k.get("name", "keepout")] = (m.astype(bool), bool(k.get("contain")), k.get("layers"))
    fr = scene.frames_entry
    if fr is not None:
        for nm, r in (fr.get("keepout") or {}).items():
            rect = r.get("rect") if isinstance(r, dict) else r
            x, y, w, h = rect[:4]
            m = np.zeros((H, W), bool)
            m[max(0, y):y + h, max(0, x):x + w] = True
            out[f"frame:{nm}"] = (m, False, None)
    return out


def summarize(results, scene, empty_img, extra=None):
    ts = [r["t"] for r in results]
    rows = []
    masks = []
    for r in results:
        m, ch = frame_metrics(r["img"], empty_img)
        m.update(t_ms=round(r["t"] * 1000.0, 1), live=r["live"], beams=r["beams"], trails=r["trails"],
                 meshes=r["meshes"])
        rows.append(m)
        masks.append(ch)
    E = np.array([q["energy"] for q in rows])
    ex = E - E.min() if len(E) else E
    k = int(np.argmax(ex)) if len(ex) else 0
    loop = any(e.loop_like() for e in scene.effects)
    t50 = next((rows[j]["t_ms"] for j in range(k, len(rows)) if ex[j] < 0.5 * ex[k]), None) if len(rows) else None
    t10 = next((rows[j]["t_ms"] for j in range(k, len(rows)) if ex[j] < 0.1 * ex[k]), None) if len(rows) else None
    peak_area = max(int(mm.sum()) for mm in masks) if masks else 0
    vanished = []
    for a, b in zip(masks, masks[1:]):
        vanished.append(float((a & ~b).sum() / max(peak_area, 1)))
    for j, v in enumerate(vanished):
        rows[j + 1]["vanished"] = round(v, 4)
    apx, adepth = scene.anchor_px()
    ppu = scene.cam.ppu(adepth) if adepth > 0 else None
    pk = masks[k] if masks else None
    extent = None
    if pk is not None and pk.any() and ppu:
        ys, xs = np.nonzero(pk)
        w_st, h_st = (xs.max() - xs.min() + 1) / ppu, (ys.max() - ys.min() + 1) / ppu
        extent = {"studs": [round(w_st, 2), round(h_st, 2)], "H": [round(w_st / H_STUDS, 2), round(h_st / H_STUDS, 2)]}
    extent_max = None                         # K4: the widest the effect gets over its whole life (tails included)
    if ppu:
        best = None
        for r, mm in zip(rows, masks):
            if not mm.any():
                continue
            ys, xs = np.nonzero(mm)
            w_st, h_st = (xs.max() - xs.min() + 1) / ppu, (ys.max() - ys.min() + 1) / ppu
            if best is None or max(w_st, h_st) > max(best[0], best[1]):
                best = (w_st, h_st, r["t_ms"])
        if best:
            extent_max = {"studs": [round(best[0], 2), round(best[1], 2)],
                          "H": [round(best[0] / H_STUDS, 2), round(best[1] / H_STUDS, 2)], "t_ms": best[2]}
    keep = keepout_masks(scene, results[0]["img"].shape) if results else {}
    kout = {}
    scale_1080 = 1080.0 / scene.cam.H
    for nm, (km, contain, _layers) in keep.items():
        worst_in, min_gap = 0, None
        for mm in masks:
            if not mm.any():
                continue
            if contain:
                inside = int((mm & ~km).sum())
                worst_in = max(worst_in, inside)
            else:
                inside = int((mm & km).sum())
                worst_in = max(worst_in, inside)
                if not inside and km.any():
                    dist = ndimage.distance_transform_edt(~km)
                    g = float(dist[mm].min())
                    min_gap = g if min_gap is None else min(min_gap, g)
        kout[nm] = {"contain": contain, "pxWorst": worst_in,
                    "gapPx1080": None if min_gap is None else round(min_gap * scale_1080, 1),
                    "gapPxPhone": None if min_gap is None else round(min_gap * PHONE[1] / scene.cam.H, 1)}
    out = {
        "frames": len(rows), "fps": scene.opts.get("fps"), "loop": loop,
        "peakMs": rows[k]["t_ms"] if rows else None, "t50Ms": t50, "t10Ms": t10,
        "peakCoverage": round(max(q["coverage"] for q in rows), 5) if rows else 0,
        "whiteMax": round(max(q["white"] for q in rows), 5) if rows else 0,
        "darkerAtPeak": round(rows[k].get("darker", 0.0), 4) if rows else 0,
        "dark3AtPeak": round(rows[k].get("dark3", 0.0), 4) if rows else 0,
        "outlineAtPeak": round(outline_continuity(results[k]["img"], empty_img, masks[k]), 4) if rows else 0,
        "liveMax": max(q["live"] for q in rows) if rows else 0,
        "vanishedMax": round(max(vanished), 4) if vanished else 0.0,
        "extentAtPeak": extent,
        "extentMax": extent_max,
        "pxPerStudAtAnchor": round(ppu, 2) if ppu else None,
        "anchorPx": [round(float(apx[0]), 1), round(float(apx[1]), 1)],
        "keepouts": kout,
    }
    if loop and rows:
        cov = np.array([q["coverage"] for q in rows])
        out["loopCV"] = round(float(cov.std() / max(cov.mean(), 1e-9)), 4)
    for q in rows:
        for kk in ("coverage", "white", "energy", "energyBooth", "darker", "dark3"):
            if kk in q:
                q[kk] = round(q[kk], 5)
    out["curve"] = rows
    if extra:
        out.update(extra)
    return out, k


# ---------------------------------------------------------------------------------------------------------------
# outputs
# ---------------------------------------------------------------------------------------------------------------
def _font(size):
    for nm in ("arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(nm, size)
        except OSError:
            continue
    return ImageFont.load_default()


def to_u8(img):
    return np.clip(np.round(img * 255.0), 0, 255).astype(np.uint8)


def strip_picks(results, summary_rows, k, n_tiles=12, loop=False):
    n = len(results)
    if n <= n_tiles:
        return list(range(n))
    if loop:
        return sorted(set(int(round(j)) for j in np.linspace(0, n - 1, n_tiles)))
    E = np.array([q["energy"] for q in summary_rows])
    ex = E - E.min()
    t = np.array([q["t_ms"] for q in summary_rows])
    pre = [j for j in range(n) if t[j] < 0]
    first = pre[-1] if pre else 0
    act = [j for j in range(n) if t[j] >= 0 and ex[j] > 0.08 * max(ex[k], 1e-6)]
    a_end = max(act) if act else n - 1
    e0 = next((j for j in range(n) if t[j] >= 0), 0)
    win = list(range(e0, a_end + 1))
    if len(win) <= n_tiles - 2:
        mid = win
        tail = list(range(a_end + 1, n - 1))
        rest = n_tiles - 2 - len(win)
        if rest > 0 and tail:
            mid += [tail[int(round(j))] for j in np.linspace(0, len(tail) - 1, min(rest, len(tail)))]
    else:
        mid = [win[int(round(j))] for j in np.linspace(0, len(win) - 1, n_tiles - 2)]
    return sorted(set([first] + mid + [n - 1]))


def write_strip(results, picks, k, path, title, tile_w=400):
    H, W = results[0]["img"].shape[:2]
    th = int(round(H * tile_w / W))
    cols = 4
    rows_n = int(math.ceil(len(picks) / cols))
    lab, head = 22, 30
    sheet = Image.new("RGB", (tile_w * cols, head + rows_n * (th + lab)), (24, 24, 28))
    dr = ImageDraw.Draw(sheet)
    dr.text((8, 6), title[:160], fill=(230, 230, 235), font=_font(16))
    for s, j in enumerate(picks):
        r, c = divmod(s, cols)
        ox, oy = c * tile_w, head + r * (th + lab)
        tile = Image.fromarray(to_u8(results[j]["img"])).resize((tile_w, th), Image.BILINEAR)
        sheet.paste(tile, (ox, oy + lab))
        mark = "  peak" if j == k else ""
        dr.text((ox + 6, oy + 3), f"t={results[j]['t']:+.2f}s{mark}", fill=(255, 220, 120) if mark else (210, 210, 215),
                font=_font(14))
    sheet.save(path, optimize=True)
    return path


def write_mp4(results, path, fps):
    if not Path(FFMPEG).exists() and not shutil.which("ffmpeg"):
        return None
    H, W = results[0]["img"].shape[:2]
    W2, H2 = W - W % 2, H - H % 2
    cmd = [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W2}x{H2}", "-r",
           str(fps), "-i", "-", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "20", str(path)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for r in results:
        p.stdin.write(to_u8(r["img"][:H2, :W2]).tobytes())
    p.stdin.close()
    p.wait()
    return path if p.returncode == 0 else None


# ---------------------------------------------------------------------------------------------------------------
# the run
# ---------------------------------------------------------------------------------------------------------------
def output_times(scene, fps):
    t_pre, t0, t1 = scene.timeline()
    n = int(math.floor((t1 - t0) * fps + 1e-6)) + 1
    return [round(t0 + j / fps, 6) for j in range(n)]


def simulate(recipes, opts, times=None):
    """recipes: [(doc, path, offset_s)]. Returns (scene, results, empty_img)."""
    scene = Scene(recipes, opts)
    ts = times if times is not None else output_times(scene, float(opts.get("fps", 30)))
    results = scene.run(sorted(ts))
    crop = opts.get("crop_top")
    base = scene.reference()
    if crop:
        for r in results:
            r["img"] = r["img"][:crop]
            r["alpha"] = r["alpha"][:crop]
        base = base[:crop]
    return scene, results, base


def run_one(recipes, opts, out_dir, stem, times=None, write=True):
    scene, results, empty_img = simulate(recipes, opts, times)
    notes = {"notDrawn": [x for e in scene.effects for x in e.not_drawn],
             "skipped": [x for e in scene.effects for x in e.skipped],
             "warnings": [x for e in scene.effects for x in e.warnings] + sorted(scene.texlib.layout_notes),
             "standIns": sorted(scene.texlib.standins), "textureFiles": sorted(scene.texlib.files)}
    settings = {"sizeMult": opts.get("size_mult"), "assume": opts["assume"], "camera": scene.cam.name,
                "camPos": [round(float(x), 3) for x in scene.cam.pos],
                "camForward": [round(float(x), 4) for x in scene.cam.forward], "fovDeg": scene.cam.fov,
                "viewport": [scene.cam.W, scene.cam.H], "backdrop": scene.backdrop_kind, "viewer": opts.get("viewer"),
                "dim": bool(opts.get("dim")), "tier": scene.effects[0].tier, "seed": opts.get("seed"),
                "fps": opts.get("fps"), "engineFps": opts.get("engine_fps"), "popScale": opts.get("pop_scale"), "place": opts.get("place"),
                "recipes": [str(p) for _, p, _ in recipes]}
    summary, k = summarize(results, scene, empty_img, {"settings": settings, **notes})
    if not write:
        return scene, results, summary, k
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    loop = summary["loop"]
    picks = strip_picks(results, summary["curve"], k, int(opts.get("tiles", 12)), loop)
    title = (f"{stem} | {scene.cam.name} | x{opts.get('size_mult')} Size | {scene.backdrop_kind} | "
             f"{opts.get('viewer')}{' +dim' if opts.get('dim') else ''} | " +
             ("steady loop" if loop else "t relative to the trigger"))
    files = {"strip": str(write_strip(results, picks, k, out / f"{stem}_strip.png", title))}
    Image.fromarray(to_u8(results[k]["img"])).save(out / f"{stem}_peak.png")
    files["peak"] = str(out / f"{stem}_peak.png")
    Image.fromarray(to_u8(results[k]["img"])).resize(PHONE, Image.LANCZOS).save(out / f"{stem}_phone.png")
    files["phone"] = str(out / f"{stem}_phone.png")
    if opts.get("mp4"):
        mp = write_mp4(results, out / f"{stem}.mp4", int(opts.get("fps", 30)))
        files["mp4"] = str(mp) if mp else "ffmpeg not found or failed"
    if opts.get("times_out"):
        for r in results:
            fn = out / f"{stem}_t{int(round(r['t'] * 1000)):+05d}.png"
            Image.fromarray(to_u8(r["img"])).save(fn)
    summary["files"] = files
    (out / f"{stem}_metrics.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    return scene, results, summary, k


def compare_sheet(paths, out, labels):
    ims = [Image.open(p) for p in paths]
    W = max(i.width for i in ims)
    lab = 26
    sheet = Image.new("RGB", (W, sum(i.height + lab for i in ims)), (24, 24, 28))
    dr = ImageDraw.Draw(sheet)
    y = 0
    for im, lb in zip(ims, labels):
        dr.text((8, y + 4), lb, fill=(255, 220, 120), font=_font(16))
        sheet.paste(im, (0, y + lab))
        y += im.height + lab
    sheet.save(out, optimize=True)
    return out


def _res(s):
    m = re.match(r"^(\d+)x(\d+)$", str(s))
    if not m:
        raise argparse.ArgumentTypeError(f"{s!r}: expected WxH")
    return int(m.group(1)), int(m.group(2))


def build_opts(a):
    return {"tier": a.tier, "viewer": a.viewer, "dim": a.dim, "view": a.view, "camera": a.camera,
            "cam_pos": _xyz(a.cam_pos) if a.cam_pos else None, "cam_look": _xyz(a.cam_look) if a.cam_look else None,
            "fov": a.fov, "res": a.res, "crop_top": a.crop_top, "backdrop": a.backdrop, "frames": a.frames,
            "frame": a.frame, "size_mult": a.size_mult, "assume": parse_assume(a.assume), "fps": a.fps,
            "engine_fps": a.engine_fps, "seed": a.seed, "duration": a.duration, "textures": a.textures,
            "scene": a.scene, "body": a.body, "pop_scale": a.pop_scale, "place": a.place, "reduced": a.reduced, "mp4": a.mp4,
            "tiles": a.tiles, "ui_h": a.ui_h, "ui_anchor": [float(x) for x in a.ui_anchor.split(",")] if a.ui_anchor
            else None, "times_out": bool(a.times)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("recipes", nargs="+", help="schema-v2 recipe(s); several play as one moment")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--at", help="start offsets in ms per recipe, comma-separated (default 0)")
    ap.add_argument("--tier")
    ap.add_argument("--viewer", choices=("spectator", "owner"), default="spectator")
    ap.add_argument("--dim", action="store_true", help="CandyDim is up on this client (with --viewer owner)")
    ap.add_argument("--view", choices=("recipe", "gameplay", "close"), default="recipe")
    ap.add_argument("--camera", help="a named camera (fxcommon.CAMERAS) instead of the recipe's")
    ap.add_argument("--cam-pos")
    ap.add_argument("--cam-look")
    ap.add_argument("--fov", type=float)
    ap.add_argument("--res", type=_res, default=(1280, 720))
    ap.add_argument("--crop-top", type=int, help="keep the top N rows (the booth images are the top 706 of 720)")
    ap.add_argument("--backdrop", help="sky (default: scripts/plates/plate_sky.png), dim (plate_dim.png), sky-model, "
                    "dim-model (the HUD-free 16x9 model), dark or a PNG path")
    ap.add_argument("--frames", help="a frames.json (Candy captures): the frame fixes the camera and the backdrop")
    ap.add_argument("--frame")
    ap.add_argument("--size-mult", type=float, default=2.0, help="drawn width = N x Size (U0.1, default 2)")
    ap.add_argument("--compare", action="store_true", help="render at 1x and 2x Size side by side")
    ap.add_argument("--assume", action="append", default=[], help="engine readings, e.g. E1=exp,E3=part (see doc)")
    ap.add_argument("--fps", type=float, default=30.0)
    ap.add_argument("--engine-fps", type=float, default=60.0)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--duration", type=float)
    ap.add_argument("--times", help="render only these times (s, comma-separated) and write NAME_t<ms>.png")
    ap.add_argument("--textures")
    ap.add_argument("--scene", help="extra solids: {\"solids\": [{kind, cframe {pos, rot}, size, color, frame}]}")
    ap.add_argument("--body", choices=("auto", "none", "r6", "pet"), default="auto")
    ap.add_argument("--pop-scale", type=float)
    ap.add_argument("--place", help="the place the anchor takes (anchor.modes): layers whose `places` leave it out "
                                    "are skipped, as FxPlayer's opts.place does")
    ap.add_argument("--reduced", action="store_true")
    ap.add_argument("--ui-anchor", help="X,Y px of the UI anchor (default: the frame's, else the screen centre)")
    ap.add_argument("--ui-h", type=float, help="H in px for UI layers")
    ap.add_argument("--mp4", action="store_true")
    ap.add_argument("--tiles", type=int, default=12)
    ap.add_argument("--json", action="store_true", help="print the summary JSON")
    a = ap.parse_args(argv)
    try:
        opts = build_opts(a)
        docs = [load_recipe(p) for p in a.recipes]
        offs = [float(x) / 1000.0 for x in a.at.split(",")] if a.at else []
        offs += [0.0] * (len(docs) - len(offs))
        recipes = [(d, p, o) for d, p, o in zip(docs, a.recipes, offs)]
        stem = (docs[0].get("meta") or {}).get("name") or Path(a.recipes[0]).stem
        times = [float(x) for x in a.times.split(",")] if a.times else None
        mults = [1.0, 2.0] if a.compare else [a.size_mult]
        summaries = []
        for mlt in mults:
            o = dict(opts, size_mult=mlt)
            st = f"{stem}_x{int(mlt) if mlt == int(mlt) else mlt}" if a.compare else stem
            _, _, summary, _ = run_one(recipes, o, a.out_dir, st, times)
            summaries.append((st, summary))
        if a.compare:
            out = Path(a.out_dir) / f"{stem}_compare.png"
            compare_sheet([s["files"]["strip"] for _, s in summaries], out,
                          [f"x{m:g} Size (drawn width)" for m in mults])
    except InputError as e:
        print(f"sim: {e}", file=sys.stderr)
        return 2
    for st, s in summaries:
        keys = ("peakMs", "t50Ms", "t10Ms", "peakCoverage", "whiteMax", "darkerAtPeak", "outlineAtPeak", "liveMax",
                "vanishedMax", "extentAtPeak", "extentMax", "pxPerStudAtAnchor")
        line = {k: s.get(k) for k in keys}
        if s.get("loopCV") is not None:
            line["loopCV"] = s["loopCV"]
        print(f"{st}: " + json.dumps(line))
        for k in ("warnings", "notDrawn", "skipped"):
            for x in s.get(k) or []:
                print(f"  {k[:-1] if k.endswith('s') else k}: {x}")
        if s.get("standIns"):
            print(f"  stand-in textures: {len(s['standIns'])} ({', '.join(s['standIns'][:6])}"
                  f"{' ...' if len(s['standIns']) > 6 else ''})")
        print(f"  files: {json.dumps(s.get('files'))}")
        if a.json:
            print(json.dumps({k: v for k, v in s.items() if k != "curve"}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
