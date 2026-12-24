---
name: previewing-game-scenes
description: "Use when a new place in a game (map, level, zone, island, boss room, lobby, cutscene, ride or flight route) is planned and the owner wants to see it, or must approve it, before anything is built in Studio: \"อยากเห็นภาพก่อน\", \"ทำภาพตัวอย่างฉาก\", \"ขอดูผัง\", \"concept art for the map\", \"show me what it will look like\", \"map layout picture\". Also when a level idea exists only as text and building it would take hours. Not for UI looks (mocking-up-game-ui), images from an image generator (reference-design), single props (modeling) or store art."
---

# Previewing Game Scenes

## Overview
Show the place before building it: low-poly pictures **from the camera the player will have**, and a plan from above, both rendered from one scene file. The owner answers yes, no, or "change picture 3" in minutes instead of after hours of building.

Why the player's camera: a flattering angle the player never gets sells a place that then feels small or empty in the game.

You write one Python file with a function per picture. The kit does materials, fog, sky, figures, cameras, labels in any language, rendering and sheets. Read the docstrings in `scripts/kit.py` (it is the whole API) and copy `example/scene.py`.

Needs on this machine: Blender 4.2+, Python with Pillow and numpy, Chrome or Edge. No MCP server and no Studio. If Blender is missing, say so and offer a drawn plan (HTML/SVG) instead.

## Steps

1. **Take the facts from the game.** Where it connects, the real distance between its ends, walk speed (default 16 studs/s), camera (zoom, FOV, shoulder offset), what stands beside it, the art style and colours. Measure in Studio if the place exists; otherwise write down what you assumed and say it in the reply. Check that the idea works with the game's own numbers (a jump at that speed and gravity, a lap at that length): a picture of something impossible wins a yes you cannot keep. Pictures of a route that does not fit the real distance have to be redesigned after approval.
2. **List the pictures.** The owner named them: make exactly those. Otherwise 3 to 6: the first frame on arrival, the moment the owner will remember, each distinct mood, and the plan. One picture answers one question; note which.
3. **Model the place once**, in a function that every picture calls (`desert()` in the example). Views then cannot disagree. A view may leave out only what a real camera could not see or a plan must open (a roof): name each thing you leave out, because hidden overlaps are real overlaps.
4. **Draft, look, fix.** `python <skill>/scripts/render.py scene.py` writes `out/draft.jpg` (10 to 60 s per picture; `--final` takes two to three times that, so run it in the background or with a long timeout). Open it and go through the table below. Two or three rounds are normal. Before the finals look once from a free camera, `--view="x,y,z>x,y,z"` (camera, then what it looks at): the player's camera hides rocks that poke into a hall.
5. **Compute what you will claim.** Walking time with `walk()`, ride length at its speed, turn rate, room size in studs. A number in the reply comes from the scene file, not from the eye.
6. **Final and sheet.** `render.py scene.py --final`, then `render.py --sheet sheet.json` for one captioned picture in the owner's language. Look at the finals too: full size shows what the draft hid.
7. **Reply and stop.** Nothing is built until the owner says yes. Keep the scene file with the project's concept art: it is the reference for the builder.

## Look at every draft for

| Check | Fix |
|---|---|
| The main thing is readable in one second, not hidden by the figure's head | Move it to a third of the picture, `down=`, `turn=` |
| A figure in every player view, and the place looks the intended size beside it | Resize the place, never the figure |
| Something overlaps, floats or has a gap (ship and gangway, roof and hill, two rooms) | Fix it in the place function, so all pictures change |
| The near side is black, or coloured light is white | Light from behind the camera; `sunset()` when the player looks at a low sun; lower `point` watts |
| The horizon ends in an edge | Larger `water` or `ground`; fog end nearer; horizon colour = fog colour |
| A cave or room is needed | `dome(doors=…, open_above=…)`, `carve()` |
| The figure covers the thing that matters (a gap, a door) | Another moment or camera height, or say so in the reply |
| The walls or trees the camera would pass through | Keep scenery outside the camera's reach: zoom distance plus how far it can turn |
| Labels cover what they name | `label(text, at, pin=point)`; nothing moves them for you |
| All pictures have the same light | One mood per place: time of day, fog colour, accent colour |

## The reply

- The sheet, then one line per picture: what it shows and what the player does there.
- The plan's numbers: size, walking or riding time.
- **What I added** that was not asked for, so it can be cut.
- **What will differ in the game:** the pictures come from Blender, so Roblox light and water look different and phone performance is not tested. Name every known conflict in the model.
- One question with two answers: yes, or change it (by picture number).

## Common mistakes

- **Writing shapes, cameras and render code again.** That is most of the work, and it is done. Extend the kit's shapes with small functions in your scene file.
- **A long scene pasted into a shell command.** Save the file with the Write tool.
- **`fog()` after the first `mat()`** (the kit stops you), or fog in a plan, which hides everything. A plan still needs `sky()` and `sun()`.
- **Detail before composition.** Big shapes, light and camera first. Barrels cannot save a picture whose subject is off to the side.
- **Promising the picture.** Part budget, streaming and phones come later: mark it as a direction, not a spec.
- **Using the game's real players or other games' assets.** The figures are plain on purpose.
