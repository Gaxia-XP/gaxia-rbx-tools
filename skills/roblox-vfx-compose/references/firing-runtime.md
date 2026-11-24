# Firing, the FxPlayer runtime, and the build into Studio

How an effect fires (attributes and beats), who sees it, and how a recipe becomes instances in
Studio (`recipe2luau.py`) that the client runtime (`runtime/FxPlayer.luau`) plays.

## Contents

1. Bursts, loops and spurts (U10.1-U10.4)
2. The attribute convention
3. Beats and timing (U10.3, TM1-TM4)
4. Loops and holds (U10.4, TM5, TM6)
5. Who sees what: viewers, the dim and reduced motion (X3, X4)
6. The FxPlayer runtime
7. Building into Studio with recipe2luau
8. Wiring a game event to an effect
9. Checks for this stage

## 1. Bursts, loops and spurts

| Mode | Setup | Library share |
|---|---|---|
| burst | `Enabled = false`; the runtime calls `:Emit(EmitCount)` after `EmitDelay` | EmitCount on 59 % of layers (median 4.5) [M] |
| loop | Rate + Enabled, no attributes; live = Rate x Lifetime | 425 loop layers: Rate 20, overlap 12.5, Lifetime 0.8 s, Br 3 [M] |
| spurt | `fire.mode: "spurt"`: Enabled for `EmitDuration` s after `EmitDelay`, Rate x EmitDuration ~ 12 particles; no script | 25 layers [M] |
| window | a beam or trail on at `StartDelay`, off at `EndDelay` | the one timed beam set |
| tween, ui, light | mesh tweens, UI tracks, a PointLight on for `Duration` | FxPlayer reads their Fx* attributes |

- **U10.2 switch the editor preview off first**: 55 % of library EmitCount layers ship Enabled (so
  they preview in Studio) [M]. The contract's first step sets Enabled = false on every burst layer;
  recipe2luau builds every emitter, beam, trail and light Enabled = false, and FxPlayer switches on.
- One `:Emit(n)` per layer per beat. Never a burst made by toggling Enabled for a frame (#17), and
  never a separate script per beat (#18).

## 2. The attribute convention

Per layer, on the built instance (numbers only; library-style zeros kept):

| Attribute | Meaning | Default |
|---|---|---|
| `EmitCount` | n for `:Emit(n)`; with `copies` > 1 it is per copy | 0 (a Rate layer) |
| `EmitDelay` | seconds after the trigger | 0 |
| `EmitDelayStep` | a glint tail on slots only (TM3): copy i fires at EmitDelay + i x EmitDelayStep, in the order of `parent` | 0 |
| `EmitDuration` / `Duration` | a Rate layer's on-time, then Enabled = false; a light's on-time | 0 (0.3 s for a light) |
| `StartDelay`, `EndDelay` | a beam's or trail's on and off | 0, 0.25 |
| `Role` | the role name | required |
| `Viewers` | `all`, `owner`, `spectators`, `owner_ui` | `all` |
| `Motion` | `flash`, `rays` or `confetti`: skipped under reduced motion | none |
| `Priority` | 1 focal, 2 support, 3 ambient: the drop order under the screen budget | 2 |

recipe2luau also writes `Fx*` attributes FxPlayer reads (FxLayer, FxFocal, FxTier / FxTierOf per-tier
variants, FxTiers, FxPlaces, FxDim, FxExisting, FxFacing, FxAnchorKind, FxScale, FxReducedMotion, FxMode, FxUi*,
FxTween*, FxRestSize, FxFrame). The builder turns `EmitDelayStep` into each copy's own `EmitDelay`.
Never hand-edit them; rebuild instead.

## 3. Beats and timing

- **U10.3 one frame, at most two beats.** 85 % of library burst units fire everything on one frame
  (91 of 107) [M]. Visibility is staggered by Size and Transparency windows and by Lifetime spread,
  not by delays. Style rule (Candy [Choice]): <= 2 beats; any delay 50-120 ms; beat 2 at +300-500 ms
  and peaking at <= 75 % of beat 1. A delay under 50 ms is one frame at 30 fps: it reads as a glitch,
  not a beat.
- **TM2 a beat fires on its first frame**: >= 80 % of a beat's layers have `EmitDelay` = the beat's
  start (library: 82 % of burst layers fire at 0) [M]. A look that should show later is a window,
  not a delay. To turn a wait of w seconds into a window on a layer of Lifetime L: set `EmitDelay`
  to the beat start, Lifetime to L + w, move every key time t to (w + t x L) / (L + w), and hold
  Transparency 1 (or Size 0) until w / (L + w). The contract step's `t_ms` moves with it. With few
  layers this is strict on purpose: 1 delayed layer of 3 is 67 %. The stepped slots of a glint tail
  (TM3) are the one exception: they are not counted as a beat or as delayed layers.
- Library beat patterns (ms) [M]: [0, 100], [0, 100, 500], [0, 60], [0, 150], [0, 300], [0, 500].
- **TM1 front-loaded energy**, measured without the glint tail:

  | Band | For | Peak | t50 | t10 |
  |---|---|---|---|---|
  | hit | presses, impacts, taps | <= 120 ms | <= 250 ms | <= 400 ms |
  | reward | every reveal burst, the shop buy | <= 200 ms | <= 400 ms | <= 550 ms |

  For a two-beat effect, measure beat 1 up to beat 2's trigger. Hero, flash and ring layers live
  <= 0.5 s (<= 0.75 s for the two top tiers). The hero's first visible frame is <= 1/3 of its peak
  size (the pin).
- **TM3 the tail is crisp glints, not smoke, and it comes after the hero**: 3-12 glints pop one by
  one between 80 and 700 ms. No continuous twinkle emitter in a burst. Two rows:
  - *it steps*: a tail on slots (one glint per attachment, `EmitCount` 1) sets
    `attributes.EmitDelayStep` to 0.06-0.2 s: slot i fires i steps after the first, in the order of
    `parent`, so the order on screen is the order you list (zigzag left / right, inside out). Its
    Lifetime keeps max / min <= 2. A random Lifetime instead leaves the order to chance: three
    glints then spike inside 33 ms about half the time. Only a thrown tail (one emitter, EmitCount
    >= 3, movers) uses Lifetime max / min 3-4 (0.27-0.9 s keeps a 4x4 sheet <= 60 fps);
  - *it follows the hero*: the tail's last spike (its last key at >= 0.8 x peak Size, on the last
    slot) lands >= 100 ms after the hero starts to leave (the end of its hold at >= 0.8 x peak Size
    and opacity; an eroding sheet leaves from 0.6 of its life at the latest). Glints that spike
    while the hero is at full size blink beside it and are gone with it. Start the steps later
    (`EmitDelay`) or lengthen the life, inside the tier's visible time.
- **TM4 anticipation is its own effect, and it builds.** A wind-up, spin-up, tease or charge is
  classed by its job (`meta.job` holds one of: anticipation, build-up, wind-up, spin-up, tease,
  charge). TM1's band is not its rule; these five are:

  | Gate | Pass | How to set it |
  |---|---|---|
  | lead time | `meta.event.lead_ms` 300-800: the caller plays it at R - lead_ms | per tier with `event.tierLead_ms` (Candy: Epic 300, Legendary 600, Mythic 800); the lint runs once per tier |
  | ends on R | the last particle dies at lead_ms +- 35 ms | burst: EmitDelay + Lifetime.max = lead; spurt: EmitDelay + EmitDuration + Lifetime.max = lead; a loop is not an anticipation (it has no stop): use a spurt |
  | it builds | mass (count x Size^2) in the second half of the lead >= the first half | fire the gathering strands late and thick; let a collapsing ring cover the first half. A reward curve (peak at 130 ms, then decay) fails here |
  | calm | <= 20 live particles; core <= 1 stud drawn | Rate x Lifetime.max <= 20 |
  | it gathers | U3.4b and U3.4c (`properties.md` 5): Size -> 0 at the core, from all round | gates round the core, `placement.md` 6 |
  | the hero has no hole | the next sweep of the hero element starts >= 20 % of the last one's visible time before it ends | two swooshes overlap: a sheet's last frames are thin, so end-to-start leaves the middle empty |
  | a static gather shows | lines that shrink in place over a solid reach >= its face + 0.3 studs from its centre | centre the gather on the solid and size it past it, or use real movers from gates outside it |
  | the tier shows | hero element width >= 1.4 H at Epic, 1.8 H at Legendary, 1.9 H at Mythic (K6, raised 2026-10-03) | the build-up ends before the hop, so its band keeps the full height (`candy.md` 3) |

  With `--metrics` the sim adds three rows: it builds, it ends on R, no hole (coverage never under
  15 % of its peak between the first pixel and lead - 100 ms).

  Contract steps are written from the play time (t = 0 is R - lead_ms); the per-tier timing goes in
  `tierAttributes` (EmitDelay, EmitDuration) and `tierProps` (Lifetime), never in a script.
- **Cleanup**: `cleanup_ms` = max(start + Lifetime.max, tween end, EndDelay); FxPlayer adds 0.2 s.
- **R4 preload is part of the contract**: `firing.contract.preload` says how the effect is loaded
  before its first play (`FxPlayer.preload({ "<name>" })` once at client start). A first play with
  a half-loaded sheet shows grey quads.
- **X1 the scene's own effects are steps too**: an `existing` emitter marked `paused` has a contract
  step that names it (off at the trigger, back on after the cleanup); one marked `replaced` is not
  fired by the caller. The effect is one of the things in the moment, never an addition to them.

## 4. Loops and holds

- **U10.4**: loops carry no attributes; steady cards run Rate 1.5 x life 1 with a plateau (frame
  auras) or Rate 1 x life 1.5-2.2 (object auras) [M]. Blinking loops (overlap <= 1.5 with a constant
  Transparency) pop (#31).
- **TM5 steady, calm, out of step**: steady layers overlap >= 3 with loop coverage CV <= 0.10 over 2 s
  (pro 0.02-0.05); breathing layers overlap 1-2 with a plateau; calm body layers live 0.8-1.2 s;
  within one loop at least 2 different Lifetimes or TimeScales; motes and glints randomise Lifetime by
  >= +-30 % (max / min >= 1.85). Copies of one loop layer (several parents, or `copies`) never pulse
  together: recipe2luau writes `FxPhase` = i / n on copy i of n, and FxPlayer switches that copy on
  FxPhase / Rate seconds later, so the copies share one emission period evenly.
- **TM5b no piles**: a loop glint slot holds one live twinkle (Rate x Lifetime.max <= 1 per slot;
  U10.4 counts the overlap over all slots), or its spawn volume is two sprites wide. Two loop layers
  of small sprites (motes, glints) keep their boxes (spawn volume + travel + half a sprite) <= 25 %
  overlapped: specks that drift through twinkles read as dirt on them.
- **The loop is steady on screen**: coverage CV <= 0.10 in the sim (`--metrics`, row TM5). A loop
  that pulses needs a smaller breath on its hero (<= 5 %), more of the hero showing, or a steadier
  layer under the twinkles. A loop's hero card keeps Rate x Lifetime >= 2 (E10).
- **TM6 hold**: silhouette area CV <= 0.05; the core swells 1-2 times (first at 600-800 ms, the
  second at 30-50 % of it near 1.6-1.8 s), settled by 3 s.
- Style loop caps (Candy: Rate <= 60; inside a reveal Rate x Lifetime <= 20 and peak opacity <= 0.3)
  are in the style file.

## 5. Who sees what: viewers, the dim and reduced motion

- `meta.viewers` and per-layer `Viewers`: `all`, `owner` (the player the moment belongs to),
  `spectators` (everyone else), `owner_ui` (the owner's screen UI).
- **X4**: a world effect never plays on the owner's client while a full-screen dim (the reveal
  cinematic) is up; the owner gets the UI burst instead. FxPlayer skips it when `opts.dimUp` is true,
  unless the recipe was built with `meta.dim: true`.
- **X3 one flash per viewer per moment**: only on the top tiers; it peaks at <= 75 % opacity, is under
  50 % by 150 ms and gone by 500 ms. No black or ink impact frames; no layer changes > 25 % of the
  screen within one frame; nothing flashes more than 3 times a second (Lifetime < 0.1 s at Rate > 3
  fails).
- **Reduced motion** (`meta.reduced_motion`): `off` plays nothing, `hero_only` keeps the focal layer,
  `static` freezes UI motion, `keep` plays everything; `Motion`-tagged layers (flash, rays, confetti)
  are always skipped under reduced motion. Say in the report how it is wired (R16).
- The style's per-viewer matrix (who sees which effect per tier) is in `candy.md` 6.

## 6. The FxPlayer runtime

`runtime/FxPlayer.luau` is a ModuleScript for `ReplicatedStorage`, required by client scripts only.
The server never emits particles: it fires an event (e.g. `Rolled {owner, tier, source, at}`) and
each client plays the effect itself.

```lua
local FxPlayer = require(ReplicatedStorage.FxPlayer)
FxPlayer.reducedMotion = REDUCED_MOTION            -- the client's setting
FxPlayer.preload({ "epic_reward_altar" })          -- once at start (R4: judge only loaded textures)
local handle = FxPlayer.play("epic_reward_altar", CFrame.new(-16, 10.81, -8), {
	tier = "Epic", isOwner = true, dimUp = false,
})
-- a loop or a hold runs until handle:stop()
```

`play(name, anchor, opts)`: anchor is a CFrame, BasePart, Attachment, BillboardGui (its adornee's
position + StudsOffsetWorldSpace + its camera-space StudsOffset: pass the PetPop billboard itself)
or GuiObject. `opts`: `tier`, `isOwner`, `dimUp`, `reduced`, `popScale`, `place` (the place the
anchor takes now: layers built with `places` play only in theirs), `camera`, `follow`, `bind` (real
parts for the recipe's `existing` parts, by name), `parent`, `uiParent`, `uiHeightPx`. Returns a
Handle with `stop()`.

What `play` does, in order:
1. clones `ReplicatedStorage.VFX.<name>` locally (never replicated); keeps the `<Layer>@<Tier>`
   variant for the tier; removes layers whose tiers exclude it;
2. skips layers by Viewers and by place (`FxPlaces` against `opts.place`); applies X4 (`dimUp`);
3. under reduced motion skips Motion layers and applies `reduced_motion`;
4. **budget guard**: a running estimate of live particles on screen (EmitCount + Rate x window);
   over `SCREEN_BUDGET` 1,500 it drops Priority 3 layers, then Priority 2, never the focal layer;
5. scales by `popScale` (the U4.3 list);
6. places the clone at the anchor; `facing: camera` hosts take the camera rotation at fire time; a
   followed anchor is tracked from one RenderStepped connection, disconnected at cleanup. A host
   facing `camera` or `world` follows the anchor's position only (a spinning anchor does not spin
   the effect, U9.4); any other host follows its full CFrame;
7. fires: `:Emit(EmitCount)` after EmitDelay; Rate layers for EmitDuration / Duration (or until
   stop), each copy FxPhase / Rate later than the first; beams and trails StartDelay to EndDelay (default 0.25 s); lights for Duration (default
   0.3 s); mesh tweens; UI tracks;
8. cleans up at max(EmitDelay + Lifetime.Max, EndDelay, Duration, tween ends) + 0.2 s: switches
   every emitter, beam, trail and light off, then destroys the clone. `stop()` on a UI effect fades
   its layers out over `FxPlayer.UI_EXIT_FADE` (0.3 s) first: a held ray sheet never cuts off.

**Slow motion for captures**: `FxPlayer.timeScale = 0.1` (default 1) plays every effect started afterwards
ten times slower: delays, on-times, tweens, UI keys and cleanup stretch by 1 / timeScale, and every
emitter's TimeScale, trail's Lifetime and beam's TextureSpeed follow. A frame grabbed t wall seconds after
`play` shows effect time t x timeScale. It exists because a Studio screenshot tool cannot grab 30 frames a
second; never ship it below 1. Whether TimeScale also slows a Rate layer's emission is E8: count births on
the capture of a loop before trusting its density.

Also: `FxPlayer.liveEstimate()`, `FxPlayer.stopAll()`, and `FxPlayer.setTestHook(fn)`, which receives
`(effect, layer, scheduledSeconds, actualSeconds)` for every `:Emit`: use it to prove emits land
within one frame (1/30 s) of the plan (Studio check S7.9). `runtime/FxPlayerExample.client.luau` shows
the full wiring (preload, the owner at R, spectators at `at + REEL_MS[tier] / 1000`, a followed pet
loop stopped when the pet is removed).

## 7. Building into Studio with recipe2luau

```sh
python $C/scripts/recipe2luau.py RECIPE.json --manifest MANIFEST.json --out build/NAME.luau [--root VFX] --check
```

- It writes an idempotent Luau script that builds `ReplicatedStorage.<root>.<meta.name>` off-tree and
  swaps it in (running it twice gives the same tree): the host and parts with every physics flag,
  attachments with Axis / SecondaryAxis (WorldCFrame for `world: true`), every layer with every listed
  property and envelope, the attributes, Enabled = false everywhere, per-tier variants as
  `<Layer>@<Tier>` siblings, mesh and UI tween data. FlipbookBlendFrames is never sent (E12).
- It writes `build/NAME.readback.json` (every instance path, property and attribute as set) for a
  Studio read-back diff.
- `--check` runs luau-lsp analyze with the Roblox definitions and says which checker ran.
- Exit codes: 0 built, 1 built but the Luau check failed, 2 usage or input error, 3 refused.
- **Refusals (exit 3, nothing written)**: not schema v2, or an old-format proxy; an attachment whose
  parent is not a BasePart in the recipe; a parent, a0 or a1 missing from the tables; a prop that is
  not a property of its class, or wrongly encoded (`ShapeSize` on a ParticleEmitter); a texture or
  mesh role with no id in the manifest, or an `rbxasset://` built-in; a mesh tween target still in
  prose; world and UI layers mixed in one recipe (split the UI into its own `kind: ui` recipe).
- Known gap: the `--out` folder must exist (create it first; a missing folder crashes the run).

**The manifest decides whether it can ship.** Build with the pack's `manifest.json` (roblox-vfx-art
`vfxtex.py pack`, or `protex/cli.py pack`). Until every role's image is uploaded **with the user's
explicit OK, one image at a time**, that build exits 3: that is correct, report it as blocked. For the
Luau check only, build with `scripts/tests/fixtures/test_manifest.json`: it fills every role with a
placeholder id, the builder warns, and that script never ships.

**Into Studio** (DEV place only, never the live place):
1. put `runtime/FxPlayer.luau` in ReplicatedStorage as a ModuleScript named `FxPlayer` (once);
2. run `build/NAME.luau` in edit mode (the command bar, or the project's Studio MCP script tool);
3. read the built tree back and diff it against `build/NAME.readback.json` (every property and
   attribute equal; list any difference as a build gap);
4. wire the client caller (section 8), then capture (`checks.md` 7).

## 8. Wiring a game event to an effect

1. The server fires one event with the facts (`owner`, `tier`, `source`, `at` in server time).
2. Every client decides: `isOwner = owner == LocalPlayer`; the owner plays at its own moment,
   spectators at `at + delay` (the reel time for a reveal) using `Workspace:GetServerTimeNow()`.
3. The owner passes `dimUp = true` while a full-screen dim is up; X4 is then enforced by FxPlayer.
4. Loops and holds keep their Handle and call `stop()` when the moment ends (a pet removed, the
   dismiss).
5. Preload every effect the place can play at client start.

## 9. Checks for this stage

| Check | Pass |
|---|---|
| fxlint U10.1-U10.5, G5, X4, TM2, TM3, R4 rows; TM4 for an anticipation; TM5, TM5b and C2 for a loop | 0 FAIL |
| fxlint `--metrics` SIM rows: TM1 (TM4 for an anticipation), TM5 loop steadiness | 0 FAIL |
| Contract step 1 | `layer "*"`, the switch-off |
| Beats | `beats_ms` has <= 2 values (+ a glint tail inside beat 1 or 2 windows), delays 50-120 ms, beat 2 at +300-500 ms |
| recipe2luau with the real manifest | exit 0, or exit 3 reported as "blocked: uploads waiting for the user's OK" |
| recipe2luau `--check` with the test manifest | exit 0, the checker named |
| Studio read-back | 0 differences from the readback JSON |
| Emit timing (Studio) | every `setTestHook` sample within 1/30 s of the plan |
