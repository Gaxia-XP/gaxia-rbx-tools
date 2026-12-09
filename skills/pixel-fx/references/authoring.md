Adapted from pixelfx (https://github.com/patch-gg/pixelfx, commit 5294518) skills/pixelfx/SKILL.md and docs/AUTHORING.md, MIT © 2026 Patch and Hugo Duprez.

# Writing a new pixel-fx effect

Use this when no library effect fits and the owner wants one written for the game. Read `SKILL.md` first for the CLI (`$PX` below is the same `node …/pixelfx-rbx.mjs` alias it defines), then export the effect as usual (`export <file> --target …`). The quality bar and method are Hugo Duprez's ([How to make (good) pixel art effects with Claude](https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)): code is clay, trust your eyes, feed your references. A one-shot prompt makes a mediocre effect; drafts you render, look at and refine make a good one.

## 1. Where a custom effect lives

- In the game's repo: `art/pixel-fx/effects/<category>/<name>.js`, kebab-case both (the CLI refuses anything else).
- It is written exactly like an upstream effect, with upstream's relative imports, as if it sat in pixelfx's `src/fx/<category>/`: `import ... from "../../core/index.js"`.
- **The category must not be a library category** (`find` lists them; `new` and every command refuse a clash). Pick a game-specific one such as `obby` or `bossfx`.
- The CLI copies the **whole category folder** into the disposable stage before it loads the effect. So `./_lib.js` and sibling effects of your category import fine, and a game's `_lib.js` can never overwrite a library one. A library category's helpers stay reachable as `../<libcat>/_lib.js`.
- The stage is disposable: nothing in it is the source of truth, and the CLI never writes inside the pinned pixelfx checkout.

## 2. The loop, mapped to our commands

1. **Say it in one line** with the art direction: what it is, how it moves, its palette, its timing. "A frost nova: crystals erupt in a ring from the feet outward, a white flash at the centre, shards spin off, the floor stays frosted and fades."
2. **Find references.** `$PX find <words>`, then read the two or three closest effect files in the pinned checkout (`<dataRoot>/Roblox-MCP/pixelfx/<sha>/src/fx/<cat>/`, read only) and borrow their techniques. The three written to the bar: `melee/sword-slash.js`, `ice/frost-nova.js`, `explosions/small-explosion.js`. Look at the closest of [Hugo Duprez's effects](https://www.spritefusion.com/pixel-art-vfx) too. If his has more detail, light or life at the same size on screen, yours is not done.
3. **Draft.** `$PX new art/pixel-fx/effects/<category>/<name> [--loop]` writes a working file from pixelfx's template. When the direction is open, write 3 to 5 genuinely different drafts (`<name>-a.js`, `-b.js`, ...) and preview every one.
4. **Look, judge, fix.** `$PX preview art/pixel-fx/effects/<category>/<name>.js [--gif]` writes `art/pixel-fx/preview/<name>.contact.png` (a GIF too when ffmpeg exists). Open the PNG with the image reader and judge like a picky pixel artist. Fix the worst thing, preview again. Three rounds minimum; a showpiece takes more. Show the owner the strongest two or three.
5. **Check.** `$PX check art/pixel-fx/effects/<category>/<name>.js` runs pixelfx's `check.mjs`: drawing outside the canvas, one-shots that do not end empty, loop seams, unseeded randomness, slow frames. Fix until it passes clean, and delete the drafts you did not keep.
6. **Export.** `$PX export art/pixel-fx/effects/<category>/<name>.js --target sprite|flipbook|both`. The manifest records the file path and its sha256, so a changed effect marks its old upload stale.

What to look for, and the usual fix:

| you see | fix |
|---|---|
| it reads as mush at 1x | fewer colours, a clear silhouette, one focal point, bigger shapes |
| speckle: lone noise pixels inside shapes | threshold noise less, quantise with `at()`, no noise on small shapes |
| floaty, no punch | fast in, slow out (`ease.outQuart` or `outExpo`), a 1 to 2 frame white hero frame, a shorter total time |
| stiff or mechanical | vary every particle (size, speed, delay, life), add secondary motion (sparks, smoke, debris) |
| washed out | less glow (k 0.2 to 0.5), darker edge steps, keep white for the hottest core only |
| flat | light from one side: brighter top-left, darker bottom-right; a darker ramp step at the base |
| smooth gradients, vector look | hard ramp steps in colour; softness only in light and in translucent smoke |
| a checkerboard where smoke should be | `SMOKE`, `VAPOUR` or `DUST` particles, or `p.disc`: truly translucent, lit on top |
| seam when a loop wraps | `cycle`, `loopNoise(phase)`, whole-cell `tileNoise` scrolls, `sin(phase * TAU * n)` |
| a one-shot that pops off | let it shrink, dither out or fall away before `t = duration` |

## 3. The contract

An effect is one file drawing pixel art over time into two buffers: **colour** (pixels: opaque, dithered or truly translucent) and **light** (additive glow). It has no images and no dependencies beyond `src/core`.

- **Simulated** (most one-shots: impacts, explosions, spells, anything with debris, sparks, smoke or fire): export `meta` and `create(o)` returning `{ update(dt), draw(p), drawBack?(p) }`. Spawn particles, debris and lights in `create` and `update`, keep your own `t`. The runtime steps at 120 Hz or finer, so motion looks the same at any frame rate (which is why the CLI can re-time an effect with `--fps`). Use the seeded `Rng` from `o.seed` for every random number.
- **Pure** (loops and shapes that are a function of time: auras, portals, waterfalls, beams): export `meta` and `draw(p, t, o)` (and `drawBack`), the frame at `t` from `t` alone, so it loops with no seam.
- **Scale.** The stock character is 24 x 38 px: draw at that scale, detail at the 1 px level. Canvases are as big as the effect needs, often 96 to 320 px wide. For a **flipbook** keep the effect small (the trimmed art must scale at least x2 into a 1024 sheet), or it is refused; see `carriers.md`.
- **Local coordinates.** (0, 0) is the anchor: the feet, the point of impact, the base of a torch. x right, y down, 1 unit = 1 px. Directional effects face right. Ground effects stand on y = 0. `meta.origin` becomes the sprite's pivot.
- **Time.** One-shots run 0 to `duration` and draw **nothing at `t = duration`**. Loops are seamless.
- **Options** `o`: `meta.options` merged with the caller's (`--opts`, `--palette`, `--seed`). Honour `o.palette` (main ramp, dark to bright; `fit(o.palette, n)` makes any length work) and `o.seed`.
- **Deterministic.** Never `Math.random()` or `Date`.
- **Do not read `o.actor`** unless you want pixelfx's stock dummy in your frames: an effect that reads it is a body effect and needs `--allow-body`.
- **Credit.** If you adapt a recipe from one of Hugo's files, put a two-line credit at the top of yours: `// ... adapted from Sprite Fusion's open-source <name> (https://www.spritefusion.com/pixel-art-vfx/<name>),` and `// MIT License, Copyright (c) 2026 Hugo Duprez.`

Not part of this path: pixelfx's acts (a character's wind-up and recovery around an effect), `createAct`, `tools/act.mjs`, the engine-porting sections and its gallery. Roblox games draw the effect only.

## 4. The toolkit, in short

Exported from `src/core/index.js`; the pinned tree's `src/core/sim.js` and the effect files show each in use.

- **Particles** `new Particles({ rng, ground, sparks, haze, onLand })`, `ps.spawn(kind, x, y, vx, vy, life, color, size, delay, flags)`: kinds `SPARK` (streak with gravity, bounces), `MOTE`, `STREAK`, `FLAKE`, `VAPOUR` and `DUST` (soft translucent puffs), `SMOKE`, `FIRE` (cools down `FIRE_RAMP` as it rises; `PF.SMOKES` turns it to smoke), `BRAND`, `GRIT`, `EMBER`, `STAR`. `PF.BACK` draws a particle behind.
- **Bits** (tumbling debris), **Lights** (`lights.add(x, y, r, color, k, life)`: flare and die), **Blazes** (small fires), `sparkle`, `flare`, `band` (a ring on a tilted plane), `crystal`.
- **Painter** (local coordinates, floats fine; `c` a colour number, `a` alpha 0 to 1, dithered unless said): `p.px`, `p.dot`, `p.blend` (truly translucent), `p.disc`, `p.line`, `p.polyline`, `p.beam`, `p.circle`, `p.ellipse`, `p.ring`, `p.rect`, `p.poly`, `p.tri`, `p.arc`, `p.shade` (per-pixel shader), `p.glow`, `p.glowLine`, `p.glowRing`, `p.light`, `p.sprite`, `p.text`, `p.mask`, `p.outline`, `p.get`.
- **Helpers:** `clamp lerp seg smooth bump ease.* TAU`, `Rng`, `noise fbm loopNoise tileNoise tileFbm`, `fly burst cycle stream`, `bolt forks star ngon trail`, `PAL RAMP ramp fit at blend mix scale hex rgb luma WHITE`. Ramps in `PAL`: fire ember lava smoke dust ice water electric volt poison holy heal arcane shadow blood earth stone gold leaf wood metal bone neon cyber matrix candy night. Hugo's code uses world units (2 per pixel): halve his speeds, distances and gravity (`GRAVITY` = 950 px/s²).

## 5. The bar

1. **Lines and light, not fills.** 1 px rims, rings, trails and sparks, with light carrying the brightness. White-hot cores and edges, tinted middles, deep colour only in shadow.
2. **Light everywhere.** A big soft pool at low k, a tight hot one at the core, a light on every spark, `Lights` that flare at impact and fall away.
3. **Translucent volumes.** Smoke, vapour, dust and mist are soft, lit on top, swelling and thinning, never a dithered checkerboard.
4. **Real motion.** Sparks stretch with speed, fall and bounce. Debris tumbles and settles. Fire rises and cools into smoke. Use drag: fast burst, slow drift.
5. **Choreography in phases.** Charge, release (a 1 to 2 frame white hero frame, a flare, light, a burst), spread, hold, break or melt, a long decay. Many small events, each varied.
6. **Depth.** Rings on the floor are flat ellipses with the far half behind. Back rows are dimmer.
7. **Timing.** Fast attack, slow release. Hits are snappy (0.3 to 0.8 s) with follow-through; big effects linger 2 to 4 s.
8. **Reads at 1x** with one focal point, no speckle.
9. **Original.** Generic motifs are fine; never a specific game's sprite, character or logo, and never one of Hugo's effects wholesale.
10. **Clean.** Fits its canvas, ends empty or loops clean, deterministic, under 2 ms a frame (`check`).
