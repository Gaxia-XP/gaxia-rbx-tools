---
name: audio-vfx
description: Sound effects, music, and visual effects for Roblox games. Finding and verifying sound ids, mixing with SoundGroups, 2D vs 3D sound, one-shot variation, VFX presets and tuning, effect templates, performance budgets, and scripts that sync sounds and effects to animation markers and gameplay events. Use for any audio or VFX work; the roblox-fx and roblox-animator agents preload it.
user-invocable: false
---

# Audio and VFX

Sound and effects are done when every cue on the agreed list plays at the right moment and place, the mix is balanced by group, ids are verified, and the effects stay inside the performance budget.

## 1. Start from a cue sheet

Agree on the feel first (a reference game, "cozy", "punchy arcade"); for a pixel, 8-bit, retro or voxel game, read `references/style-pixel.md` (square pieces, palette colors, motion in steps, 8-bit sound cues); for anime-style combat effects (impacts, slashes, explosions, auras), read `references/style-anime.md` (layer roles, black twin layers, the LightEmission × Brightness table, three timing stages, recipes, frozen-frame checks). For a measured, pro-grade effect (a starter card per effect type, placement and timing gates, a lint, a 3D preview) or a texture of its own, the main session loads `roblox-vfx-compose` and `roblox-vfx-art`: they run Python tools, so a subagent without a shell gets their result, not the skill. Then list every cue:

| Cue | Trigger | Where | Sound | VFX |
|---|---|---|---|---|
| Coin pickup | touch a Coin | at the coin | bright ding | sparkles burst |
| Sword hit | `Hit` marker | the sword tip | metal clang | hit burst |
| Rain | always, outdoors | map area | rain loop (Ambience) | rain |

The sheet goes in your report and drives the scripts.

## 2. Sound ids: find, verify, never invent

- Sources: ids the user gives; the Creator Store via `asset search category=Audio` (`audio_type` SoundEffect or Music, `duration` [min, max] seconds), with the `asset-vetting` gates; the user's own files via `asset upload` (.mp3/.ogg/.wav/.flac, needs Open Cloud keys).
- Verify every id with `audio preview sound_id=…`: it reports `loaded`, `length`, and the asset `name`, and plays it for the user. A load error usually means the audio isn't shared with this experience; pick another or ask the user.
- You can't hear. Say which sounds you chose and ask the user to listen when the choice matters.

## 3. Mix with groups

Create the groups once and route every Sound into one:

```json
{ "groups": [
  { "name": "Music", "volume": 0.35 },
  { "name": "SFX", "volume": 0.8 },
  { "name": "UI", "volume": 0.5 },
  { "name": "Ambience", "volume": 0.45 } ] }
```

- Balance with group volumes, not per-sound volumes. Music sits under effects; UI clicks are short and quiet.
- Group effects for places: `{name: "Cave", effects: [{type: "Reverb", DecayTime: 2.5}]}`, `Equalizer` to thin out distant ambience, `Compressor` on SFX so explosions don't clip.

## 4. 2D vs 3D

- A Sound inside a Part or Attachment is **3D**: it pans and fades with distance. `rolloff {min: 10, max: 80}` in studs; bigger for loud things (explosions 30/300).
- A Sound in SoundService (the default parent) or a GUI is **2D**: music, UI, global stingers.
- Ambience beds: 3D sounds on invisible parts in each area with a large `max`, so they cross-fade as players walk.

`audio create items=[{sound_id, name, parent, group, volume, looped, playback_speed, rolloff, effects}]` builds them; `audio inspect` lists everything with ids, groups, and 2D/3D.

## 5. Sound patterns

- **Music**: from a client script, `Gaxia.Sound.PlayMusic("rbxassetid://<id>", 1, { volume = 0.4, PlaybackSpeed = 1.1 })` loops the track, fades the old one out and the new one in, and keeps this track's own volume (for a file that is louder than the others) and speed. Add `SoundGroup = game:GetService("SoundService").Music` to the table to keep it in the Music group of §3. The player's setting is `Gaxia.Sound.SetCategoryVolume("music", v)`. A Gaxia older than bundle `1.0.0+2c57923` ignores the third argument without an error: check first (`gaxia-packages` §1). By hand: looped, in SoundService, group Music; switch tracks by tweening `Volume` down/up over 1–2 s.
- **One-shots**: clone the sound a few times once, then play the clones in turn with a small pitch change, so rapid repeats overlap and never sound identical, and nothing is created per play:
  ```luau
  local nextVoice = 1
  local function play(voices: { Sound }): ()
  	const sound = voices[nextVoice]
  	nextVoice = nextVoice % #voices + 1
  	sound.PlaybackSpeed = 0.95 + math.random() * 0.1
  	sound:Play()
  end
  ```
  With 2–3 variants of a sound, make the voices from all of them. The scripting skill's `references/performance.md` has the full pattern.
- **UI**: click (quiet, short), hover (quieter), open/close whoosh, success chime. Group UI.
- **Footsteps and swings**: from animation markers (the animation skill's example).

## 6. VFX presets and tuning

`vfx presets` lists them. Pick by role:

| Role | Presets |
|---|---|
| Environment, continuous | fire, smoke, embers, bubbles, magic_aura |
| Weather (80×80 area, place it above the play area) | rain, snow |
| Pickups and buffs | sparkles, heal, magic_aura |
| Events (bursts) | explosion, hit, dust, confetti, light_flash |
| Links and motion | beam (`from`/`to`), trail (on the moving part) |

- `properties` overrides every emitter, light, beam, or trail in the effect that has the property: `Color` (use the game's palette: `"#FFD54A"` or `["#FFF6C8", "#FFD54A"]`), `Rate`, `Lifetime`, `Speed`, `LightEmission` (1 = glow), `LightInfluence` (0 = ignores scene light), plus `scale` to resize sizes and speeds together.
- Presets use Roblox's built-in particle textures. For a distinctive look, set `Texture` to an image id from the user, the Creator Store, or your own sprite (draw it with `design sketch`, then `asset upload`).
- **Pixel-art effects from the pixelfx library, or written in its style (a sprite sheet on an `ImageLabel` or a particle flipbook):** the main session loads `pixel-fx` and runs its CLI; you place and tune the result (its `references/carriers.md` has the recipe and sizes). Hand-drawn or protex textures go to `roblox-vfx-art`, multi-layer composed effects to `roblox-vfx-compose` (a pixel-fx flipbook can be one layer via `--compose-manifest`, which carries only the texture id: copy the rest of the recipe and set `FlipbookBlendFrames` false as pixel-fx `SKILL.md` §4 says).
- **Words and landing rings** (no preset, no asset): `Gaxia.Effects.ShowWord("BONK!", head)` pops up, floats and fades; `Gaxia.Effects.ShowLanding(point, seconds, { Radius = 5 })` is a ring on the ground that closes at the moment of landing. Client only, for smooth cartoon styles; the example is `gaxia-packages/playbooks/game/dash-and-cartoon-effects.md`. A Gaxia older than bundle `1.0.0+2c57923` lacks both (`gaxia-packages` §1): build a BillboardGui, or a flat ring that shrinks over the same `seconds`.
- **Bursts show nothing until emitted.** Preview: `vfx emit paths=[…]`, then `view screenshot` immediately.
- **Templates**: `template: true` stores the effect in `ReplicatedStorage.VFX.<Name>` for scripts to clone; burst emitters carry an `EmitCount` attribute.

## 7. Performance

- Live particles ≈ Rate × Lifetime. Aim under ~300 per effect and ~1,500 on screen. Prefer bursts to continuous emitters.
- Disable or remove continuous effects far from players; don't leave hundreds of emitters in the map.
- Keep lights few: a PointLight per torch is fine, 50 flickering lights are not. Shadows only where they matter.

## 8. Sync to gameplay

- **Animation markers** drive per-animation cues (footsteps, swings, hits): see the animation skill.
- **Gameplay events** go server → clients, and each client plays the cosmetics locally:

```luau
--!strict
-- ============================================================
-- Effects (ModuleScript)
-- Location : ReplicatedStorage/Modules/Effects
-- Purpose  : Plays named effect templates (ReplicatedStorage.VFX) and sounds at world
--            positions, for the LocalScript that listens to
--            ReplicatedStorage.Events.PlayEffect:OnClientEvent(name, position).
-- API      : Effects.play(name, position, sound?)
-- Cost     : holders are pooled per effect; playing moves one, emits, and plays.
-- ============================================================

const ReplicatedStorage = game:GetService("ReplicatedStorage")

const LIFETIME = 3 -- seconds a holder stays busy (the longest particle lifetime)
const PARKED = CFrame.new(0, 10_000, 0) -- where idle holders wait

--- One pooled effect: an invisible anchored part carrying the effect and a sound.
type Holder = { part: BasePart, emitters: { ParticleEmitter }, sound: Sound }

const templates = ReplicatedStorage:WaitForChild("VFX")
const folder = Instance.new("Folder")
folder.Name = "EffectHolders"
folder.Parent = workspace

const idle: { [string]: { Holder } } = {} -- free holders per effect name

local function build(name: string): Holder?
	const template = templates:FindFirstChild(name)
	if not template then
		return nil
	end
	const part: BasePart = Instance.new("Part")
	part.Anchored, part.CanCollide, part.CanQuery, part.CanTouch = true, false, false, false
	part.Transparency = 1
	part.Size = Vector3.one
	part.CFrame = PARKED
	const fx = template:Clone()
	fx.Parent = part
	const emitters: { ParticleEmitter } = {}
	for _, d in fx:GetDescendants() do
		if d:IsA("ParticleEmitter") then
			d.Enabled = false
			emitters[#emitters + 1] = d
		end
	end
	const sound = Instance.new("Sound")
	sound.Parent = part
	part.Parent = folder -- parent last
	return { part = part, emitters = emitters, sound = sound }
end

local function release(name: string, holder: Holder): ()
	holder.part.CFrame = PARKED
	const list = idle[name]
	list[#list + 1] = holder
end

const Effects = {}

--- Plays effect `name` at `position`. `sound`, if given, lends its SoundId and Volume.
function Effects.play(name: string, position: Vector3, sound: Sound?): ()
	local list = idle[name]
	if not list then
		list = {}
		idle[name] = list
	end
	const holder = table.remove(list) or build(name)
	if not holder then
		return
	end
	holder.part.CFrame = CFrame.new(position)
	for _, emitter in holder.emitters do
		emitter:Emit(emitter:GetAttribute("EmitCount") :: number? or 10)
	end
	if sound then
		holder.sound.SoundId = sound.SoundId
		holder.sound.Volume = sound.Volume
		holder.sound:Play()
	end
	task.delay(LIFETIME, release, name, holder) -- arguments, not a closure
end

return Effects
```

- **Sequencing**: fire the flash and the boom at 0 s, smoke at 0.05 s, debris at 0.1 s (`task.delay`). Light flash: tween a PointLight's Brightness 0 → 6 → 0 over ~0.15 s. Camera shake: tween the local Humanoid's `CameraOffset` for 0.2 s.
- **A hit effect plays on the target.** Look the target up again when the shot lands, never at a position saved when it was fired: a walking enemy has moved on by then and the burst pops beside it. Any shot with a flight time follows `references/projectile-hits.md` (a homing loop, pooled and dead targets).
- **Damage lands at the contact, too.** Damage and every other effect start when the shot or the weapon reaches the target, never at the click, the release or the wind-up: the server waits the same flight time the client draws (part 1 of the same file), or until the swing's `Hit` marker for melee (part 3).
- **Keep it cosmetic on clients.** The server decides that something happened and fires the event; it never waits on effects.

## 9. Check

- `audio inspect` for ids, groups, and 2D/3D; every sound belongs to a group.
- `vfx emit` + `view screenshot` for each burst; a screenshot of each continuous effect in place.
- A playtest (or `playtest run` checking that the events fire) for timing, and ask the user to listen to the mix.

## 10. Done checklist

- [ ] Cue sheet written and every cue implemented.
- [ ] Every sound id verified with `audio preview`; none invented.
- [ ] Every Sound routed to a SoundGroup; music under SFX.
- [ ] Bursts are templates emitted by scripts; continuous effects within budget.
- [ ] Synced cues fire on markers or events, cosmetics on the client.
- [ ] Hit effects land on the body of a target that is walking, not only on a standing dummy.
