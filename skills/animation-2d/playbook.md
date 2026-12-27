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
1. **Ask the user before the upload**: one picture (`out/<Name>.png`, for the dragon `assets/RedDragon.png`), and who owns it. A group's game needs a picture that the group owns: open its place first, then `asset upload` and check `owner` in the result. Use the image id, not the decal id.
2. `script install kit="rig-2d"` → `ReplicatedStorage.Rig2D`. For a character of your own also `script write` `place/src/Rig2D/<Name>.luau` as the ModuleScript `ReplicatedStorage.Rig2D.<Name>`. In a Rojo project copy the folder `place/src/Rig2D` into it instead. The module holds the layout of the picture, so after every `pack` both go into the game together.
3. Give each character a Frame and call `Rig2D.new` on it (example in [SKILL.md](SKILL.md)). In Idle it fills the frame as large as fits, in the middle, on the bottom edge; `CENTER` stays in the middle so it can turn round, so a long tail on one side needs a wide frame (`pack` prints the shape). Other clips may reach out of the frame: `pack` prints how far (the dragon's flame goes 38 % of the height past the right edge). Leave that room, and don't clip there.
4. One `PreRender` connection steps all characters. Skip the ones that are off screen or in a closed window.
5. Game events belong to the game's clock, not to the picture: start the hit after the same delay as the clip's key (the dragon's flame comes at 0.53 s), and let the server decide the damage.
6. **Phone:** put the characters and buttons in a ScreenGui with `ScreenInsets = CoreUISafeInsets`, and the background in a second one with `ScreenInsets = None` and a lower `DisplayOrder`. Test on a small phone and on one with a notch.

## C. Make another character
1. `make.py new <folder> <Name>`. A module of the game that wraps the character needs another name than `<Name>`. Then agree on the look with the user. No picture yet: `reference-design` first.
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
| The game's own module around it | a wrapper beside the kit folder. Keep the kit's files together: they require each other |

## D. Done when
- `pack` ends without a list, and `look.jpg` holds up next to the reference.
- In Play on a small and a notched phone: every clip plays, a one-shot goes on to the next clip, nothing comes apart while clips blend, the buttons work by touch, no error in the console.
- The report gives the phone result first, and says that a real phone has not measured the cost, unless one has.
