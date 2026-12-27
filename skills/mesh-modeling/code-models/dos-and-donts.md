# Models sculpted in code: do, don't, pitfalls

Every line comes from a fault that a review or a measurement found while the cat, the tuk-tuk, the cactus and the toaster were made.

## Do
- **Show the user a reference picture first**, and keep it open beside every render.
- **Get the big shapes right before any detail:** the outline from the front and the side, then parts, then rivets.
- **Exaggerate.** Thick rims, fat tyres, big eyes: a true-to-life proportion looks thin in a game.
- **Give every edge a small radius.** The rounded edge catches the light; a sharp one looks unfinished.
- **Always add `Ground`.** Without it the model seems to float: Edit mode and many phones draw no shadow.
- **Look from behind and from above** too, in the bake's picture and in Studio.
- **Upload the finished model for a real game**, after the user's yes, and ship no modelling code.
- **Say what nobody has checked** (phone, published game).

## Don't
- Don't build shapes at run time because it is easier: every player pays for it each time they join, and it needs a permission.
- Don't upload before the model is approved. An upload can't be taken back.
- Don't call `Workshop.upload` to see whether it works. That is an upload.
- Don't switch Studio's security settings for the user.
- Don't edit `Shade.luau`, and don't type it by hand without comparing the checksum.
- Don't copy someone's model. A reference gives proportions, not geometry.
- Don't work inside the skill folder.

## Pitfalls: how it looks

| Symptom | Cause | Fix |
|---|---|---|
| A curved panel caves in between two points | the outline's points are unevenly spaced | space every outline with `Sculpt.even`; put points on long straight edges too |
| Black teeth where two pieces meet | the points inside the other piece are baked black | `bake.py` gives them their neighbours' light; if some stay, sink the piece deeper |
| Dirty smudges or streaks round a plate, a dial or spines | a small thing close to a wall with few points: only some of them catch its shadow | more bands there, with the nearest points on a ring just outside it; or, for a part of its own, leave it out of `bake` |
| Ragged light on a cheek in Studio, smooth in the picture | the light used the faces' directions | use `blob` (it stores exact ones), and upload the mesh itself, not a copy made with `mesh create from=` |
| The model floats | no shadow on the floor | `Ground` |
| Chrome looks like grey plastic or white icing | one flat colour, or tones close to white | `Sculpt.metal` with darker tones and `reflectance = 0.2` (guide). It stays a painted look, not a mirror |
| Thin ears or fins have holes | thinner than two cells of the skin | their own shape, sunk into the body |
| Ribs, stripes or spots look blurred | narrower than 2.5 cells | fewer and wider, or a smaller `cell`; a sharp border needs an edge or a `ribbon` |
| A plate floats in front of the wall, or sinks into it, by its own thickness | its x and y are the wrong way round, so it grew outwards | the directions in `slab`'s comment; for a `sheet` or `panel`, outside is du × dv: turn u round on the other side of the model |
| The floor shadow is a solid black sheet | its part is fully opaque | `CodeMesh.dress` sets Transparency 0.02; keep it |
| Details are lost at game distance | modelled at true size | 12 to 15 % of the width of what they sit on |

## Pitfalls: Studio and upload

| Symptom | Cause | Fix |
|---|---|---|
| `Body: 4384 points but 4380 shadow values; bake again` | the shape changed after the bake, or letters got lost on the way | bake again, or compare the checksum and write `Shade` again |
| Studio shows the old version after a change | it keeps the first version of a module that was required | go through `Workshop`: it works on a fresh copy |
| `can only be used from local plugins when "Allow Local Plugins To Create Assets" is enabled` | the setting is off | the user's step, see the playbook, B2; it works at once, without a restart |
| `HTTP 401 … User is not authenticated`, or `Failed to load mesh asset` for the owner's own mesh | the Studio window was open for hours and its sign-in ran out | the user opens a new Studio window and signs in; copy the kit there |
| The model is there in Edit but empty in Play | it is the preview | upload, then `Workshop.finished` |
| An uploaded part sits a little too low | its box was measured with unused points | `CodeMesh.bounds` |
| Anyone can use the mesh | uploads are Open Use unless Asset Privacy was on before | can't be undone for this mesh; ask about it first |
| The upload stops half way | the call is limited to about 18 seconds | call `upload` again while `left` is above 0 |
| The guard stops a script that sets `Source` from a variable | code built at run time isn't checked | `script write` and `script edit` |
| `bake.py: Lune is missing`, or `lune` refuses to run in your folder | rokit and aftman only run a tool in folders that list it | set `LUNE` to the full path of `lune` |
| `pip` finds no `bpy` | each version is built for one version of Python | use the Python version that `bpy`'s page on PyPI names |

## Still weak
- The tabby coat's stripes stay soft, because a pattern can't be sharper than a cell.
- Polished metal: it reads as satin silver.
- The tuk-tuk has 39,000 triangles: fine for one, too heavy to fill a street on phones.
- Two independent looks gave the cat 6.5 and the tuk-tuk 7.5 of 10. The faults they named were fixed afterwards, but nobody has scored the final versions.
