# Backlog: tools and skills that are still weak

The owner's list (2026-12-23) of work that comes back for rework: we follow the skill, show the result, and change it again. It says where gaxia-rbx-tools itself has to get better. One-off lessons go to `LESSONS.md`; this list is for what **keeps** happening.

## When to add or raise an entry
- The owner sent the same kind of thing back **twice or more** in one task ("ยังไม่สวย", "ไม่ผ่าน", "ใหญ่ไป", a new pick), or a second game met a problem that already has a lesson. Count rounds: each time the owner asked for another change to work we had called ready.
- A tool made you work around it: a wrong or missing answer, noise that hides the real finding, a script you wrote because no action does it.

The topic is already listed: raise **Rounds** and add the new evidence. Each entry names the **cause** and a **next step in the repo** (a check, a tool action, a preset), not "be more careful". Fixed: move it to **Done** with the PR, and move it back when it returns.

Before you start work in an area listed here, read its row: it says what the owner sends back.

## Skills: results the owner keeps sending back

| Area | Rounds | What came back | Cause | Next step |
|---|---|---|---|---|
| **Combat VFX** (`audio-vfx`, `roblox-vfx-compose`) | 7 and more, tower defence | the first set was rejected outright; then the look (picked from A / B samples), size −30 %, one style for bow and crossbow, colours by level, the hit burst "still not pretty", a pick per weapon; after that the burst played beside the walking target and damage landed before the arrow | built from presets before a look was agreed; judged on standing dummies, not from the game camera at game scale | a VFX gate like the UI one: 2-3 samples per effect (shot, muzzle, hit) on a **moving** target, from the game camera, at the lowest and highest level, before any wiring. Ask style, size and colour rule in that one round |
| **Character animation** (`animation`) | 3 and more, tower defence; many clip lessons from other games | the whole first set was remade from scratch; big zombies dropped, then wanted; then 4 walk and 4 death variants each | poses keyed by numbers without a look at the motion; the number of variants never asked | contact sheet and a looping preview before the owner sees it (`scripted-r6-clips.md` has the method: make it a script in the repo). Intake asks: which bodies, how many variants, does a crowd use it |
| **Camera framing** | 5, tower defence | angle, distance, zoom limit, FOV and panning came one after the other | we guessed a framing and tuned it by words | first question: "set your Studio camera where you want it", read its CFrame and FOV, then build. Ask pan, zoom and rotate limits in the same round |
| **HUD in the engine** (`ui-design`, `ui-handbook`) | the mockup gate worked (one mix per round); the build then had 5 faults, found by our own review and play test | desktop layout ignored, wrong drop spot, a tap on a card bought the item, a dev button over a card, a tap lost | mockups show the look, not the input; the checks run on a still picture | an input checklist for every draggable or tappable HUD element: tap only, drag and return, slide onto it, second finger, release over a panel, shorter than one frame. Run it in the smoke test |
| **Real assets rendering grey or black, floating, facing backwards** (`building`, `blender-modeling`) | about 50 lines of `LESSONS.md` over 7 projects, most in tales-runner | uploads grey until Studio reopens, props buried or floating, fronts turned 180° | each has a fix written down, none is checked by a tool | one `asset` or `build` check after an insert: texture loaded, gap to the ground, front direction against the marker |

## Tools: answers that were wrong, missing or noisy

| Tool | Times | What happened | Next step |
|---|---|---|---|
| `ui style`, container queries | 1 | a rule nested under a query on `.Screen` loses to a plain `#Name` rule whatever the report's priority says: the engine takes the **parent** rule's priority first. The report showed 120003 beating 100037, and lint said nothing. Workaround: give the `.Screen` rule `priority: 300000` | write the parent rule above every `#Name` rule by default, and let `ui lint` flag a query rule that matches but isn't what is shown |
| `ui lint`, spacing codes | every run | 33 to 47 `crowded` / `near_edge` / `lopsided` items on a HUD the owner approved; the real problems were among them | a way to accept an item in the sheet or by an attribute, and a summary with the hard failures (text, 44 px, off screen) first |
| `playtest run` `client_code` in a game with no character | 2 | "no report from the client" after the whole timeout; it waits for `CharacterAdded` | run without a character when `Players.CharacterAutoLoads` is false |
| `view screenshot` during Play | 1 | refused (`CAPTURE_IN_PLAY`); `source: "window"` worked | name `source: "window"` in the error, or fall back to it for a local Studio |
| `playtest input` `gui` click | 1 | "hits CoreGUI" when Studio's stats bar lay over the button | say which CoreGui, and offer x/y inside the free part |
| `script sync` and GUIs | 1 | a StyleSheet, its ScreenGui and the InputActions live only in the place: no diff, no review, lost with the place. We wrote an `.rbxm` backup by hand through `SerializationService` | a `ui export` that writes sheet and tree to files and a sync that puts them back |
| `asset upload` creator | 3 games: two failed uploads, then our own script around it | uploads to the configured creator, not to the place's group; a group place then can't use it. `asset import` and `build texture` already take the place's owner | the same rule for `upload` |
| Offline tests (`script test`) | every task with server code | the Gaxia mock (`Net`, `Pool`) and the fake map were written by hand for the project | a ready mock of `__GaxPkgs` in the repo, next to `references/offline-sim.md` |
| Old Gaxia bundle in a place | 1 | packages that existed in the newer bundle were written by hand | `studio status` or `script write` says once that the place's bundle is older than the bundled one, and which packages are new |

## Done
| Area | Fixed by |
|---|---|
| Hit effect and damage at the contact, not at the release or the click | PR #223, #228, #229 (`audio-vfx/references/projectile-hits.md`) |
