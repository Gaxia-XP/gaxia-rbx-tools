# Playbook

## A. See it (nothing uploaded)
Needs rojo and `pip install numpy pillow opencv-python`; for parts drawn as `.svg`, like the dragon's, also `pip install playwright` and Google Chrome.
```
python source/make.py new C:/work/swamp-frog SwampFrog
cd C:/work/swamp-frog
python make.py all
powershell -ExecutionPolicy Bypass -File place/open.ps1
```
`new` copies the template and the kit to a folder of your own; run it from this skill's folder and never build inside the skill. `all` checks the parts, packs the picture, writes the character's module and builds the review place. `open.ps1` copies the picture into this PC's Studio and opens the place: press Play. There is a button for every clip, `Left` turns the character round and `x30` shows a crowd.

## B. Put it in a game
1. **Ask the user before the upload**: one picture (`out/<Name>.png`; `assets/RedDragon.png` or `assets/FoxHero.png` for the ready-made ones), and who owns it. A group's game needs a picture that the group owns: open its place first, then `asset upload` and check `owner` in the result. Use the image id, not the decal id.
2. `script install kit="rig-2d"` → `ReplicatedStorage.Rig2D`. The dragon and the fox are in it; delete the one the game doesn't use. For a character of your own also `script write` `place/src/Rig2D/<Name>.luau` as the ModuleScript `ReplicatedStorage.Rig2D.<Name>`. In a Rojo project copy the folder into it instead: the skill's `kit/Rig2D` for the dragon or the fox, your working folder's `place/src/Rig2D` for your own. The module holds the layout of the picture, so after every `pack` both go into the game together.
3. Give each character a Frame and call `Rig2D.new` on it (example in [SKILL.md](SKILL.md)). In Idle it fills the frame as large as fits, in the middle, on the bottom edge; `CENTER` stays in the middle so it can turn round, so a long tail on one side needs a wide frame (`pack` prints the shape). Other clips may reach out of the frame: `pack` prints how far (the dragon's flame goes 38 % of the height past the right edge). Leave that room, and don't clip there.
4. One `PreRender` connection steps all characters. Skip the ones that are off screen or in a closed window.
5. Game events belong to the game's clock, not to the picture: start the hit after the same delay as the clip's key (the dragon's flame comes at 0.53 s), and let the server decide the damage.
6. **Phone:** put the characters and buttons in a ScreenGui with `ScreenInsets = CoreUISafeInsets`, and the background in a second one with `ScreenInsets = None` and a lower `DisplayOrder`. Test on a small phone and on one with a notch.

## C. Make another character
1. `make.py new <folder> <Name>`. A module of the game that wraps the character needs another name than `<Name>`. Then agree on the look with the user. No picture yet: `reference-design` first. A tool that can edit pictures is at hand: section D is faster than drawing.
2. **Draw the parts** into `parts/`, one `.svg` or `.png` each, all on the same canvas ([guide](guide.md), step 1). Delete the dragon's.
3. **Describe them** in `character.py`: `CANVAS`, `CENTER`, `BONES` from back to front, `CLIPS`. Keep a looping `Idle`.
4. `python make.py pack`. It stops with a list when a joint has nothing painted under it, a parent is missing, a key is out of order or a loop jumps. Fix the drawing or the numbers, not the check.
5. **Look at `out/look.jpg`** beside the reference: every clip in six moments; `python make.py clip Walk` draws one clip larger, in 18. Repair what looks wrong with [pitfalls](pitfalls.md).
6. `python make.py place`, `open.ps1`, press Play, and watch every clip, the changes between them, `Left` and `x30`.

| What differs | Change |
|---|---|
| Colours only | the colours in `parts/*.svg`: each file has its own copy of the gradients, so replace a colour in all of them. A darker or tinted variant needs no new picture: `tint` on every bone |
| Another clip | one more entry in `CLIPS`; the picture stays the same, so no new upload |
| Another body | parts, bones and clips. `gait` works for two legs (landing at 0 and .5) and four (0, .25, .5, .75) |
| Parts from an image tool | section D |
| The game's own module around it | a wrapper beside the kit folder. Keep the kit's files together: they require each other |

## D. Make a character from generated pictures
Only for a look with a dark outline all round; for any other look draw the parts (C). The image tool draws the whole character once, then hands over each limb on its own, already complete where it was covered. Only the joints are cut, from one rough point each. The fox took 9 pictures (about 25 minutes) and 8 points.
1. `make.py new <folder> <Name> generated`. The template is the fox: its `cuts.py`, `character.py` and `prompts.md`. Delete the fox's `parts/*.png`.
2. **Pictures** into `layers/`, with [prompts.md](source/generated/prompts.md): `full` first; show it to the user; then one edit per limb. A limb = what hangs on the body by one joint. The tool must edit a given picture, and it must be on a plan the user already pays for; none at hand: tell the user, then draw (C).
3. **Look at every layer** before you cut. Ask again when a limb is cut off, doubled, or has no closed round end where it was covered.
4. Set `CANVAS` and `CENTER` in `character.py`: the shape of the pictures, about 0.6 of 2336x1752. Then `python make.py rulers`, and read from `out/rulers-*.jpg` one point per joint (a number stands to the right of its upright line and above its level line), plus one where the thigh should start: the leg is drawn too long on purpose. Put that hip high enough to stay hidden under the clothes in every clip, and low enough that the round end doesn't come out beside the waist. Rewrite the calls in `cuts.py` for your limbs: the points with the direction outwards along the limb (at a bend, halfway between its two pieces), the thigh's as `root=`.
5. `python make.py cut` checks that no layer has moved, writes `parts/` and prints the exact joints. Act on every line that says `LOOK`. `cut`, `pack` and `seams` take up to a minute each: run them one by one.
6. Joints, bones and clips in `character.py`. `cut` printed the joints inside the limbs and the hip; you read the others from the rulers: shoulder and top of the tail = the middle of the round end, head = the middle of the neck's round end in `torso`, torso = the middle between the hips. **List each outer piece before the piece it hangs on** (tail4, tail3, tail2, tail1; foot, shin, thigh). The other leg uses the same pictures with an `offset`: the distance between the legs in `full`, measured where they come out of the clothes, not at the feet. In the walk, an `x` of half that distance on each thigh brings both hips under the body. Then clips as in C, `python make.py all`, and look at `out/look.jpg`.
7. `python make.py seams`: look at every joint in `out/seams.jpg`, at both ends of its range. The rim without outline should be 0 %, but that number sees no step, no crumb and no dark arc across a joint: your eyes must. A part without a dark outline on purpose, such as a flame, counts as bare: judge it in `out/rim.jpg`.
8. Review place, as in C.

## E. Done when
- `pack` ends without a list, and `look.jpg` holds up next to the reference. Generated parts: `cut` prints no `LOOK`, and no step or gap in `seams.jpg`.
- In Play on a small and a notched phone: every clip plays, a one-shot goes on to the next clip, nothing comes apart while clips blend, the buttons work by touch, no error in the console.
- The report gives the phone result first, and says that a real phone has not measured the cost, unless one has.
