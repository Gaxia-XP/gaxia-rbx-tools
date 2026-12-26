# Ice dragon template: playbook

A finished, animated game creature: the owner passed version 5 on 2026-12-25. Reuse it as it is, recolour it, or build another winged or four-legged creature from its scripts. What to do right and wrong is in [dos-and-donts.md](dos-and-donts.md); how each step works is in [guide.md](guide.md).

| Part | Where |
|---|---|
| The approved look | `ref/` (the pictures it was built from), `review/` (Studio stills, a 46 s film without sound, the tail hit frame by frame, version 3 beside version 5) |
| Assets | `assets/`: `IceDragonPreview.rbxm` (the model, rig, texture and clips, shown without an upload), `IceDragonClips.rbxm` (16 KeyframeSequences), `IceDragon.fbx` (skinned mesh with its texture), `IceDragonCrystal.fbx` (the ice the breath leaves, 98 triangles, same texture), `Dragon_Color.png`, `textures/` (9 effect pictures), `sounds/` (3 oggs made here; the other sounds are Roblox library ids in `Cues`) |
| Drop-in code | the kit `ice-dragon` (`../kit/IceDragon`): controller, effects engine, and `Cues`, the one file of numbers to tune |
| The scripts that make all of it | `source/`, run by `make.py` |

There is no `svg`: `source/fxart.py` draws the effect pictures, so change them there.

**Numbers:** 4,638 triangles, 3,059 vertices, 64 bones, at most 4 weights per vertex, one 1024 texture, 31.2 × 24.5 × 13.6 studs with the wings spread. 32 emitters, 6 trails, 26 pooled parts and 37 sounds per dragon, switched off beyond 400 studs from the camera (`Cues.range`).

**Clips:** Idle, Walk, Run, TakeOff, Hover, Fly, Glide, Land, Roar, IceBreath, Claw, Bite, TailSwipe, Hurt, Sleep, Death.

**Tried once on another creature** (2026-12-25, one run each, the same brief for a black and orange fire dragon with 2 clips): without the template 13 minutes for a mesh, clips and effect data that nothing plays yet; with it 17 minutes for a dragon that breathes fire in Studio, once the review place was fixed for fewer clips. Pictures: `review/without-with.jpg`. It keeps the ice dragon's body, so change `shape.py` when the creature must look like a different animal.

**Not proven yet.** Tell the user, and check it the first time:
- Nothing has been uploaded, so the import steps below are a plan, not a test.
- It ran at 110 fps and more on a PC. No phone has measured it, and one dragon has 32 emitters: measure before you put several on screen.
- The owner chose the low, soft `Step` and `Thud` by ear on 2026-12-26, out of three versions. Their body for phone speakers was measured through a filter that stands in for one, not on a phone. Nobody has judged the other sounds by ear.
- Which way the mesh faces after the import (step B.4).

## A. See it first (10 minutes, nothing uploaded)
```
python make.py new C:/work/ice-dragon
cd C:/work/ice-dragon
python make.py all
powershell -ExecutionPolicy Bypass -File place/open.ps1
```
`make.py new` copies the template to a folder of your own: never build inside the skill. `all` takes about two minutes and names any program that is missing. `open.ps1` copies the pictures and sounds into Studio's content folder and opens the review place (it closes that place's old window first). Press Play: every clip has a button, the camera has six views, and the attacks have a practice post.

The preview is for Studio on this PC only. Don't publish it: `IceDragonPreview` builds the mesh in memory, and `rbxasset://` pictures don't exist for players.

## B. Put it in a game
1. **Ask the user for the uploads first**, as one list: 2 meshes with one texture, 9 effect pictures, 16 animations, 3 sounds, and which account or group owns them. A group game can't use a user's animations.
2. **Code:** `script install_gaxia` (the kit needs Gaxia), then `script install kit="ice-dragon"` → `ReplicatedStorage.IceDragon`.
3. **Mesh:** the user imports `assets/IceDragon.fbx` with Studio's 3D Importer (skinned meshes are a manual step). Then make this model, which is what the controller expects (`source/place/src/Preview.luau` builds the same one):
   - Model `IceDragon`, PrimaryPart `RootPart`: an invisible part of 4.5 × 5 × 12 studs, its middle 5 studs above the feet (attribute `HipHeight` = 5);
   - MeshPart `Dragon` with the 64 bones, joined to `RootPart` by a Motor6D that is also called `Dragon`, looking along −Z. Its `C0` is `CFrame.new(0, 1.79, 2.70)`: the mesh's middle is not over the feet (another creature: `center` in `build/clips_rbx.json`, less the `HipHeight` in Y);
   - `RootPart` anchored, because a script moves the dragon; the mesh unanchored; collision, touch and query off on both (add your own hit boxes);
   - an `AnimationController` with an `Animator`;
   - a Folder `Animations` with one `Animation` per clip, named after the clip;
   - `ModelStreamingMode` = `Atomic`, so that a client gets the dragon whole.

   Import `assets/IceDragonCrystal.fbx` too, give it the dragon's texture, name the MeshPart `Crystal` and put it inside the module `ReplicatedStorage.IceDragon`: every dragon then uses it. Without it the breath leaves frost but no crystals.
4. **Check the import before you animate:** size 31.2 × 13.6 × 24.5 studs (the FBX is written at scale 0.01, like the Blender add-on's; nobody has imported it yet, so correct the scale in the importer if the size differs), every bone's rest `CFrame` without rotation, and the nose along −Z: in the MeshPart's own axes the bone `Head` is at −Z and `ArmL` at −X. In the FBX the nose points along +Z, so it may arrive backwards. Then import it again with the other direction under File Transform > World Forward (`Front` is the default); don't turn the model by hand, because every clip and effect would still point the other way. The clips assume bones that rest unrotated, and Blender's FBX turns the axes. If a bone carries a rotation, the clips play twisted: stop and fix the rig (or the clips in `export.py`), not the poses.
5. **Clips:** put `assets/IceDragonClips.rbxm` in `ServerStorage.RBX_ANIMSAVES`, then `animation publish` one clip (`Idle`), play it on the imported rig, and publish the other 15 only when it looks right. Set each id as the `AnimationId` of the `Animation` with that name in the model's folder `Animations`: the controller knows the clips by these ids.
6. **Pictures and sounds:** `asset upload`, then set the image ids in `Cues.textures` (`Shard`, `Chip`, `Puff`, `Flake`, `Ring`, `Streak`, `Sweep`, `Frost`, `Wave`) and the three `rbxasset://` ids in `Cues.sounds` (`BreathLoop.ogg` for `Breath`, `Step.ogg`, `Thud.ogg`). While `Cues.textures` is empty the kit warns and no particle shows.
7. **Use it**, in a LocalScript:

```luau
--!strict
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const IceDragon = require(ReplicatedStorage:WaitForChild("IceDragon")) :: any

const dragon = IceDragon.new(workspace:WaitForChild("IceDragon"))
dragon:play("Idle")
-- `hit` fires on the frame an attack should touch: look for a target there, and show the burst only on a real touch
dragon.hit:Connect(function(clip: string, at: CFrame): ()
	const params = OverlapParams.new()
	params.FilterDescendantsInstances = { dragon.model }
	for _, part in workspace:GetPartBoundsInRadius(at.Position, 3, params) do
		const target = part:FindFirstAncestorWhichIsA("Model")
		if target and target:FindFirstChildWhichIsA("Humanoid") then -- not the floor or a wall
			dragon:impact(at.Position)
			return
		end
	end
end)
dragon:play("TailSwipe")
```

The server moves the dragon and decides the damage; it can play the clips too, because the controller listens to the `Animator`, knows each clip by its `AnimationId` and adds the effects on each client. The clips stay in place: move the model at 2.4 studs/s for Walk, 15.5 for Run, 30 for Fly and 26 for Glide, or the feet slide.

- **Stun or interrupt:** `dragon.tracks.IceBreath:Stop()`. Its effects and sound stop with it.
- **Death:** `dragon:play("Death")` stops every other clip and keeps the dragon down until the next `play`. When the server plays Death, the server must hold it: stop the other tracks, and `track:AdjustSpeed(0)` about 0.5 s before the end.
- **Leaving:** the effects pause while the model is out of the workspace (streamed out) and go on when it is back. They clean themselves up when the model is destroyed; `dragon:destroy()` does it while the model stays.

## C. Make another creature
1. `python make.py new <folder> EmberDragon`: everything is renamed, so both can live in one place.
2. Put the new approved pictures in `ref/`. No picture yet: [reference design](../../reference-design/SKILL.md) first. If nobody can approve one, list the look you chose from the brief in your report.
3. A name that the template's own scripts use (`Demo`, `Effects`, `Frost`) is refused. Run `new` from the plugin's `source/`, not from a copy.
4. Change as little as the pictures allow, in this order:

| What differs | Change | Cost |
|---|---|---|
| Colours | see [Recolour](#recolour): five places in `build.py`, not only the palette | half an hour |
| Element (fire, poison) | see [Change the element](#change-the-element) | under an hour |
| Proportions, same anatomy | the numbers in `shape.py`, measured on the picture (see the guide, step 1), then `mesh` **and** `clips`: the clips are solved on the skeleton | an hour, then look at every clip |
| Horns, crest, plates, claws | the pieces in `build.py`. The ice crystals are cut from the spikes on the last tail bone: with a plain tail, name another piece in `export.py` (the line under "Ice crystals") | an hour or more |
| Fewer clips | keep the ones you need: after the `CLIPS` table in `anim.py`, `CLIPS = {n: CLIPS[n] for n in ("Idle", "IceBreath")}`. `look` and the review buttons follow. Keep `Idle`, and `Hover` when you keep `TakeOff`: the clips return to them | a minute |
| Folded wings at rest | `stand(2)` leaves them half open. Tighter: in `WING[2]` of `anim.py`, Arm `(.50, .72, .42)`, Fore `(.10, -.72, .66)`, Hand `(-.04, .94, -.30), (.16, 0, -1)`; then look from above too | minutes |
| A clip's feel | its function in `anim.py`: seconds, curve keys, markers | minutes each |
| No wings, two legs, another number of tail bones | `bones()` in `shape.py`, then every clip that names a removed bone in `anim.py`, the points and trails in `Cues.luau`, `LOOK` in `make.py`, `Tail6` in `export.py` | treat it as new work: the anatomy is not a parameter |

5. After each change run only the steps it touches: `mesh` then `clips` (`shape.py`), `mesh` (`body.py`, `build.py`), `clips` (`anim.py`), `fx` (`fxart.py`, `sfx.py`), then `look`. `look` and `place` stop when a mesh or pose script is newer than what was made from it, `place` also for the pictures and sounds. **Open `renders/look.jpg` beside the reference every time**: it shows the poses that went wrong before, from the cameras that showed it.
6. `python make.py place`, `open.ps1`, press Play, watch every button, and read the console.
7. Get an independent look: `roblox-visual-reviewer` with the references and the stills only, at most three rounds, then the user.
8. **Into a game:** follow part B with your folder's files. `script install` only knows the ice dragon, so in step B.2 write the three files of `place/src/EmberDragon/` with `script write` instead: `init.luau` as the ModuleScript `ReplicatedStorage.EmberDragon`, `Effects.luau` and `Cues.luau` inside it. The rest: `build/EmberDragon.fbx`, `build/EmberDragonCrystal.fbx`, `build/EmberDragonClips.rbxm`, `tex/` and `sfx/`.

### Recolour
Everything the ice look depends on. Search for these names:
- `build.py`: `PAL` (one line of colours per surface class), `DEEP` (how much each class is darkened) with its saturation boost of 1.24, the bluish shadow colour, the edge lines that blend towards white (on a dark creature blend towards a lighter tone of its own colour, or it gets a white wire frame), and the `hx("b0cfe0")` that fills the empty texture.
- `Cues.luau`: `SNOW`, `MIST` and `DEEP`. They also tint the steps, the landing, the aura and the snoring.
- `fxart.py`: `PAL`, and the colours written into the canvas, the puffs, the streak, the sweep and the frost.
- `render.py`: the world and ground colours suit a pale creature. Darken the ground for a dark one, or you judge it against white.

One colour texture can't glow. For glowing parts say so to the user, and use strong contrast, a light, or a second Neon mesh.

### Change the element
- `Cues.luau`: the layers of `Inhale`, `Breath`, `BreathHit`, `Impact` and `Step`; `colors` for a flame that goes from yellow to smoke; `light`; the sounds of the breath. `crystalPool = 0` when nothing should grow out of the ground.
- `init.luau`: `BreathStart` also plays `IceCrack`; take that line out.
- **Keep the names when you can.** Renaming the clip `IceBreath` touches `anim.py`, `init.luau` (`streamsOf`, `Stopped`) and the demo's labels. Renaming a picture touches `fxart.py`, `Cues.luau` (also `flipbooks`, if it is a 2 × 2 sheet), `Effects.luau` (`Sweep`, `Frost`) and the list at the end of `Preview.luau`.
- Check how far the breath reaches: at a steep head angle it hits the floor right in front of the feet. Aim with the `Head` angle in `breath()`.

## D. Done when
- `make.py clips` ends without an error, and in its table no grounded clip goes lower than about −0.6 (tail and claws sink a little), Sleep about −0.2, and the head in Death ends within 0.1 of the floor. Airborne clips are measured from the floor under the body, so TakeOff, Hover, Land and Fly may be lower: look at them in Studio.
- `renders/look.jpg` holds up next to the references.
- In Play: 16 clips play, looping ones loop, attacks burst only on a touch, no error in the console.
- The user watched it move, listened to it, and said it passes. Report what was not checked (phone, sound).
