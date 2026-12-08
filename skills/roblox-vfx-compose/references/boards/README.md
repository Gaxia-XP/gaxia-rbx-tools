# Boards: internal reference, never shipped

> **In gaxia-rbx-tools:** the board images are not shipped (they hold crops of the reference library, which is not ours). Only `roblox-vfx-art/references/boards/ours-g2r2.png` is included. The tables below say what each board taught.

Capture strips of library units from the reference study, relabelled for this skill. Every image
carries the banner "INTERNAL REFERENCE, NEVER SHIPPED". They show how pros set and place effects;
they are for looking only. Never copy, trace, crop or ship any pixel of them, never upload them, and
never paste them into a texture (the user's rule). They name no asset ids.

Each board is 12 timed tiles from the unit's camera, on the dark booth plate or (file names ending
in `-sky`) on the pastel sky plate. Cite a board by its file name.

## Contents

1. The boards
2. Limits

## 1. The boards

| File | Unit | What it teaches |
|---|---|---|
| `01-shield-break-four-layers-sky.png` | Shield break, sky | 4 layers at EmitCount 1; the wobble is in the Size curve. On the pastel sky the Br 25 ring whites out (R1 fail). |
| `02-slash-beam-crescents.png` | Slash VFX | Two beam crescent sets, a blade-shaped rod host, glints popping 85-450 ms (TM3). |
| `03-limb-aura-behind-body.png` | Limb aura, as placed | One emitter inside each body Part; Z <= -1 keeps the body clear (U5.4). |
| `04-fire-aura-minimal.png` | Fire aura | One layer per part, Z -2 head and torso, -1 limbs: 0 % of the body covered. |
| `05-explosion-z-ladder-sky.png` | Explosion, sky | The Z ladder in one unit; random-plane ring arcs. A showcase finisher: too big for gameplay (K4). |
| `06-disc-rim-streaks.png` | Leveling Up | A 5 x 0.5 x 5 plate with Disc, Surface, ShapePartial 1: streaks rise from a rim ring (U8.3). |
| `07-ball-group-placement.png` | Ball, left horizontal group | Opaque cards at fixed Rotation and hard-stop Drag sprays. An ink impact frame: banned in Candy (X3). |
| `08-slash-swing-then-hit.png` | Slash (swing and hit) | Swing and hit split by attachment position and one 100 ms delay (U9.2, U10.3). |
| `09-dark-core-orb-sky.png` | Love Orb, sky | A dark-core disc inside a saturated body; Z steps of 0.05; a steady plateau loop that reads on the sky. |
| `10-reward-beats-sky.png` | Golden sparks, sky | Beats from EmitDelay, reward-band timing; additive gold reads as a white smudge on the sky (R1 fail). |
| `11-small-hit-sky.png` | Small hit, sky | A small hit: 6 layers, 61 particles, gone by about 330 ms. |
| `12-growing-dark-twin.png` | Fire burst | A dark twin that grows 0.97 -> 1.25x over its life reads as a rim, not a second shape (U7). |
| `13-beam-stack-caps.png` | Waterfall | A beam stack with cap sprites hiding the ends (`beams-trails.md` 4). |
| `14-gather-negative-speed.png` | Ball gather | A gather by negative Speed on a Part surface (U3.4b); the specks overshoot the far side. |
| `15-facing-trio-and-overfill.png` | Gravity | One ring drawn three ways (the facing trio, U8.6). Also an overfill: 81 % of the frame at gameplay (K4 fail). |
| `16-charge-converge.png` | Charging | Anticipation as its own effect: streaks converge by Size -> 0 at a point (TM4, U3.4b). |
| `17-grey-puff-mud-sky.png` | Smoke puff, sky | A pro toon puff in a grey tint turns to mud on the pastel sky (R1 fail, anti-pattern 7). |

## 2. Limits

At most 40 boards and 30 MB in this folder (17 boards, about 6 MB now). A new board keeps the banner
and names no asset id.
