---
name: audio-vfx
description: Sound effects, music, and visual effects for Roblox games. Finding and verifying sound ids, mixing with SoundGroups, 2D vs 3D sound, one-shot variation, VFX presets and tuning, effect templates, performance budgets, and scripts that sync sounds and effects to animation markers and gameplay events. Use for any audio or VFX work; the roblox-fx and roblox-animator agents preload it.
user-invocable: false
---

# Audio and VFX

Sound and effects are done when every cue on the agreed list plays at the right moment and place, the mix is balanced by group, ids are verified, and the effects stay inside the performance budget.

## 1. Start from a cue sheet

Agree on the feel first (a reference game, "cozy", "punchy arcade"), then list every cue:

| Cue | Trigger | Where | Sound | VFX |
|---|---|---|---|---|
| Coin pickup | touch a Coin | at the coin | bright ding | sparkles burst |
| Sword hit | `Hit` marker | the sword tip | metal clang | hit burst |
| Rain | always, outdoors | map area | rain loop (Ambience) | rain |

The sheet goes in your report and drives the scripts.

## 2. Sound ids: find, verify, never invent

- Sources: ids the user gives; the Creator Store (search the web for "roblox creator store audio <keywords>" or ask the user to pick in Studio's Toolbox); the user's own files via `asset upload` (.mp3/.ogg/.wav/.flac, needs Open Cloud keys).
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

- **Music**: looped, in SoundService, group Music. Switch tracks by tweening `Volume` down/up over 1–2 s.
- **One-shots**: clone, randomize, play, clean up, so rapid repeats overlap and never sound identical:
  ```lua
  local s = template:Clone()
  s.PlaybackSpeed = 0.95 + math.random() * 0.1
  s.Parent = part
  s:Play()
  s.Ended:Once(function() s:Destroy() end)
  ```
  With 2–3 variants of a sound, pick one at random.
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
- **Bursts show nothing until emitted.** Preview: `vfx emit paths=[…]`, then `view screenshot` immediately.
- **Templates**: `template: true` stores the effect in `ReplicatedStorage.VFX.<Name>` for scripts to clone; burst emitters carry an `EmitCount` attribute.

## 7. Performance

- Live particles ≈ Rate × Lifetime. Aim under ~300 per effect and ~1,500 on screen. Prefer bursts to continuous emitters.
- Disable or remove continuous effects far from players; don't leave hundreds of emitters in the map.
- Keep lights few: a PointLight per torch is fine, 50 flickering lights are not. Shadows only where they matter.

## 8. Sync to gameplay

- **Animation markers** drive per-animation cues (footsteps, swings, hits): see the animation skill.
- **Gameplay events** go server → clients, and each client plays the cosmetics locally:

```lua
--!strict
-- ReplicatedStorage/Modules/Effects (ModuleScript), used by a LocalScript that listens to
-- ReplicatedStorage.Events.PlayEffect:OnClientEvent(name, position)
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Debris = game:GetService("Debris")

local Effects = {}

function Effects.play(name: string, position: Vector3, sound: Sound?)
	local template = ReplicatedStorage.VFX:FindFirstChild(name)
	if not template then return end
	local holder = Instance.new("Part")
	holder.Anchored, holder.CanCollide, holder.CanQuery, holder.CanTouch = true, false, false, false
	holder.Transparency = 1
	holder.Size = Vector3.one
	holder.Position = position
	holder.Parent = workspace
	local fx = template:Clone()
	fx.Parent = holder
	for _, e in fx:GetDescendants() do
		if e:IsA("ParticleEmitter") then
			e:Emit(e:GetAttribute("EmitCount") or 10)
		end
	end
	if sound then
		local s = sound:Clone()
		s.Parent = holder
		s:Play()
	end
	Debris:AddItem(holder, 4)
end

return Effects
```

- **Sequencing**: fire the flash and the boom at 0 s, smoke at 0.05 s, debris at 0.1 s (`task.delay`). Light flash: tween a PointLight's Brightness 0 → 6 → 0 over ~0.15 s. Camera shake: tween the local Humanoid's `CameraOffset` for 0.2 s.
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
