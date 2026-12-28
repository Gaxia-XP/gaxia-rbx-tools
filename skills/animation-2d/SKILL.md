---
name: animation-2d
description: Use when a Roblox game needs a 2D character, creature or mascot that moves inside a GUI - on a character page, in a 2D or card battle, as a pet, a dialogue portrait - or when choosing between a sprite sheet and a cut-out rig; also when such a character comes apart at the joints, looks blurry on a phone, jumps between clips or costs too much per frame. Triggers - 2D animation, cut-out, skeletal 2D, Spine, Dragon City style, sprite sheet, ImageLabel character, ตัวละคร 2D, แอนิเมชัน 2D, ขยับแยกชิ้น, สไปรต์ชีต. Not for 3D rigs (animation), pixel-art effects (pixel-fx) or menu and button motion (ui-polish).
---

# 2D characters in a GUI

A character is one picture of separate parts, a small skeleton and keyed clips. Roblox has no 2D skeleton, so the kit `rig-2d` moves one `ImageLabel` per part. Start from the kit and its red dragon; don't write a player of your own.

## Choose the kind first

| You need | Use |
|---|---|
| A character seen big, with several clips, or in several sizes | **the rig (this skill)**: one 1024 picture stays sharp, a new clip costs no picture |
| An effect (hit, smoke, explosion), or motion that changes shape in every frame | a sprite sheet: `pixel-fx` for pixel art |
| A crowd of tiny figures that are never seen close | the rig at 15 poses a second; a sprite sheet when even that costs too much (its script cost is a tenth) |
| A character in the 3D world | not this: `animation` and `modeling` |

The same dragon as a sheet (3 clips, 48 frames at 0.24 of the drawing's size) took five 1024 pages and was still enlarged 1.4 to 2.3 times on phones, so it was blurry.

## The five parts

| Part | Where |
|---|---|
| Assets | `assets/RedDragon.png` (the finished picture), `source/parts/*.svg` (its 15 parts); `assets/FoxHero.png`, a fox with a sword made from generated pictures, `source/generated/parts/*.png` (its 15 parts) |
| Drop-in template | kit `rig-2d` (`kit/Rig2D`): it plays any character, and holds `RedDragon` and `FoxHero`; `source/` makes the next one from drawn parts, `source/generated/` from pictures of an image tool |
| [Playbook](playbook.md) | see it, put it in a game, make another character: drawn (C) or generated (D) |
| [Pitfalls](pitfalls.md) | symptom → cause → fix: read it when something looks wrong |
| [Guide](guide.md) | how to cut the parts, place the joints and key the clips |

`review/without-with.jpg` shows the same task done without and with the skill, `review/generated-without-with.jpg` the same generated layers cut by two agents without `source/generated/` and two with it (all four tails swung by the same 20°, more than their own clips do). There is no `rbxm`: the kit builds its labels in code. The picture must be uploaded, and only with the user's OK.

## Use it

```luau
--!strict
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")
const Rig2D = require(ReplicatedStorage:WaitForChild("Rig2D")) :: any
const RedDragon = require(ReplicatedStorage:WaitForChild("Rig2D"):WaitForChild("RedDragon")) :: any

const page = Players.LocalPlayer:WaitForChild("PlayerGui"):WaitForChild("Page"):WaitForChild("Hero") :: Frame
const dragon = Rig2D.new(page, RedDragon, "rbxassetid://0") -- the id of the uploaded picture
RunService.PreRender:Connect(function(dt: number)
	dragon:Step(dt) -- every character of the screen in this one connection
end)
dragon:Play("Attack", "Idle") -- the clip, then what follows it
```

`Rig2D.new(parent, data, image, { fps = 15, left = true })`. Without `fps` it takes 15 poses a second when `parent` is under 120 points tall at that moment, else 30 (also when `parent` isn't on screen yet and has no height: pass `fps` then). `Play` may be called every frame: a loop that is playing goes on (but don't ask for a loop while a one-shot runs, it cuts the one-shot off). `Face(left)` turns the character round, `Destroy()` removes it. Step only the characters on screen. The first character works out all poses, once for each pose rate and direction (18 ms for the dragon at 30, on the PC below): make one of each that the game uses on the loading screen.

## What it costs

Measured in Studio on a PC (Ryzen 5 4600G), the dragon with 21 bones walking, per dragon and frame:

| | script | whole frame |
|---|---|---|
| solving the skeleton every frame | 0.11 ms | 0.28 ms |
| the kit, 30 poses a second | 0.027 ms | 0.11 ms |
| the kit, 15 poses a second | 0.014 ms | 0.08 ms |

**No real phone has measured this.** The layout, touch and sharpness were checked on simulated phones only (Galaxy A06, iPhone 7, iPhone 17 Pro). The cost grows with the number of parts. On a phone that runs at 30 fps, 30 poses a second update every frame, so use 15 for more than a few characters. Say this to the user, and measure on a cheap phone before a screen depends on more than ten characters.
