---
name: roblox-dev
description: "The owner's accumulated Roblox development playbook, learned on real projects (Fable Runners / tales-runner, Free UGC Obby + AFK, Cooking Battle, Last Letter). Use for ANY Roblox Studio work with gaxia-rbx-tools or Blender: it is the entry point that routes each request to a lane (game design, world, models, UI, systems, motion/FX, UGC/store, fix/performance), asks only the missing questions, and then loads the matching plugin or rbx-* skill and references. Covers the owner's gated production flow (blockout, Placeholder backlog, MAP-Design.md, vertical slice, systems review, UI-Design.md, which tool animates what), building maps, race/obby courses, persistent custom meshes (Blender → Open Cloud or CreateAssetAsync → Studio), McpMesh boxes after restart, water/waterfall/stream VFX with Beams, fixing buried or overlapping props, race and obby gameplay systems, anti-cheat, HUD layout, quality gates (z-fighting, flush joints, smooth meshes), making and pricing UGC items (accessories, classic clothing, in-game status effects), a step-by-step feature/defect workflow, and Studio/MCP gotchas. Also the place to RECORD new Roblox lessons. Thai triggers: ขั้นตอนทำเกม, เริ่มเกมใหม่, บล็อกเอาต์, ทำแมพ, ทำด่าน, โมเดล Blender, อัปโหลด mesh, น้ำตก, น้ำไหล, กล่องหลังรีสตาร์ท, กระพริบ, จุดต่อไม่ชิด, ทำ UGC, ปีก, เสื้อ classic, บทเรียน Roblox, แต่ง ui, ทำปุ่ม, ทำหน้าต่าง, ทำโมเดล, Soft Facet, เหลี่ยมพาสเทล, ทำอนิเมชัน, ใส่เสียง, เอฟเฟกต์, ทำระบบ, เศรษฐกิจเกม, ตั้งราคา, game pass, บั๊ก, แลค, ทำ event, โซนใหม่."
---

# roblox-dev: the owner's Roblox playbook

This skill sits on top of the gaxia-rbx-tools plugin skills: orchestrator, building, modeling, blender-modeling, audio-vfx, scripting and ui-kit. Those skills cover the tools. This one covers **what this owner wants** and **what already broke once**. Read the matching reference before you act.

## Route first: lane → intake → deeper skill
This skill is the single entry point for Roblox work. It routes every request to build or change something in the game. A question, a log or data read, or an offline run (Lune training, simulation, analysis) needs no lane, intake or plan: answer it or do it directly, reading only the references it needs. Standing rule 15 still applies before any edit or file write.
1. **Pick one lane** from the table below.
2. **Open the lane file.** It says what to ask the owner, but only what isn't known yet: at most 3 questions per AskUserQuestion round, with the recommended option first. Skip intake only when the request passes the clarity check (standing rule 15).
3. **Follow the lane's deeper route:** load the plugin or rbx-* skill it names, and read the references it names.
4. **Still unclear after the answers? Ask another round.** Repeat until the clarity check passes. **Never start work on an unclear scope.**
5. **State a 2–4 line plan, then build.**

Rules for all lanes are in `references/routes/README.md`:
- one lane owns the task;
- switch lanes out loud;
- the design gate still applies;
- the standing rules below beat any other skill.

| Lane | Open | When the request is about |
|---|---|---|
| Game design | `references/routes/game-design.md` | a new game, zone, mode or event; retention; a feature spanning world + code + UI |
| World | `references/routes/world.md` | maps, levels, obby stages, islands, lobby, terrain, lighting, water, prop placement |
| Models | `references/routes/models.md` | props, creatures, meshes, Blender, Soft Facet, replacing blockout art, free models |
| UI | `references/routes/ui.md` | HUD, buttons, menus, shop and popups, signs and boards, phone layout, restyles |
| Systems | `references/routes/systems.md` | gameplay code, saves, economy, anti-cheat, receipts, analytics |
| Motion and FX | `references/routes/motion-fx.md` | animation, rigs, emotes, sound, music, particles, VFX |
| UGC and store | `references/routes/ugc-store.md` | UGC items, passes, products, prices, badges, icon, thumbnails, content rating questionnaire |
| Fix and performance | `references/routes/fix-perf.md` | bugs, errors, flicker, lag, memory, tests, reviews, anti-cheat false positives |

## Standing rules for working with this owner
1. Reply in the user's language (usually Thai), directly. After a turn that changed the game or the project, end with what changed, what to look at in Studio (only if the place changed) and one recommended next step. A question, a log read or an offline run gets its answer directly, with no fixed closing. No fixed closing lines such as a save reminder (owner 2026-11-03).
2. **The owner playtests personally.** Don't dispatch roblox-tester. At most one `playtest run` smoke test. Never start a playtest while another agent edits the same Studio.
3. **Respect the phase.** "Map only" means no systems and no UI. A prototype only has to answer go/no-go, so skip polish.
4. **Run a design gate before any new visual area**: references, then 2–3 options, then the owner picks. Afterwards, follow the ref style.
5. **Archive, never delete**: replaced objects go to `ServerStorage.Assets.Unused.Old<Name>`. Record every uploaded asset id in the project's `models/asset-ids.md`.
6. **Never see secrets.** Keys live in env vars that the user sets. Check only that each is present (length), and never print the value.
7. **Verify visually**: camera + screenshot after every visible change. Measure (raycasts or an AABB scan) before you move anything, and report the numbers.
8. **Don't overreach silently.** When a fix forces a change the owner didn't ask for, make the change and say so plainly. Example: raising a pool so a stream connects.
9. **Run the plausibility check before reporting any visible change**: where does it come from, where does it go, what holds it up, which way does it face, is it the right size, and does it obey its own physics. A waterfall with no source or a chair turned away from its table counts as a bug. See `references/plausibility.md`.
10. **Follow the production flow** (`references/production-flow.md`): gated phases with written pass criteria, `Placeholder = true` on blockout pieces, MAP-Design.md and a vertical slice before mass-producing models, production models in Blender (Studio part-builds are blockout only), and a fresh-context review of the systems plan before code.
11. **Follow the working rules on every task** (`references/working-rules.md`): recall memory, read the matching references, turn the owner's lists and mid-turn messages into a checklist, gate the design, never delete without looking. Then verify what the turn touched (overlaps, lint, plausibility, screenshots, numbers), report, and record (commit, lessons, memory) when the turn produced something to record. The owner wants thoroughness over saving credits: never skip an applicable check to save tokens; say so when one can't run. Checks that don't fit the turn (Studio checks on an offline Lune run, a log read or a question) are not run and get no report line.
12. **Money and publishing need the owner's OK, item by item.** Never promise or give Robux. Ask before any upload, `mesh publish`, `monetize create/update`, UGC publish or other spending (one exception, owner 2026-12-28: the yes to a mockup page covers uploading the pictures cut from it, so don't ask again; `mocking-up-game-ui/converting.md`); quote the fee and check the balance first (`references/ugc-items.md`). Never Publish the game (Alt+P); save with File → Save to Roblox (`references/quality-gates.md` §7).
13. **Quality bar.** Decor is sculpted meshes, never stacked basic Parts; shapes are smooth, not faceted; no z-fighting; joints are flush; full-screen GUIs set `IgnoreGuiInset`; **never put a fake reflection on a button** (no gloss/shine Frame, white top band, `::after` highlight or light-to-base UIGradient imitating a reflection; owner hard rule 2026-11-01). Texture a button with its approved halftone instead. Run the gates in `references/quality-gates.md` on what you touched before you call it done.
14. **Leave the owner's game alone.** Never start Play while the owner is playing, and never click or type in their game window.
15. **No work starts on an unclear scope (hard rule, owner 2026-10-22).** Before the first edit, build or file write, you must know all four:
    - **What:** the deliverable;
    - **Where:** which game, map, area, GUI or script;
    - **Bounds:** what is out of scope and what must not change;
    - **Done:** how the owner will judge it finished.
    
    Fill each one from the request, memory or the design docs. Ask the owner for anything still missing, and keep asking, round after round, until all four are clear. Never fill a gap with your own interpretation ("ผมตีความเอง" is a violation).
    
    **Unattended runs** (ship-it-and-shutdown, overnight): the owner can't answer. Do only the parts that are already clear. Park every unclear part as a written question in the report, and don't start it.
16. **Gaxia Packages in every game (hard rule, owner 2026-12-31).** It is the main library, and a reusable system it lacks is added to it. A plan or GDD that doesn't name Gaxia is no reason to skip it; only the owner's own words are, and then you say so. Load `gaxia-rbx-tools:gaxia-packages` ("The two rules") before you plan systems or write the first script.

## References: read the one that matches the task
| Task | File |
|---|---|
| **Every task** (a question, log read or offline run uses only §0 recall, §1 and §8): start-up, reading the request, design gate, Blender rules, destructive actions, uploads, verification, report format, recording, definition of done | `references/working-rules.md` |
| Replacing part-built zone art with uploaded meshes: staging, placing an inserted glTF Model, facing, FX kept, rides, glow tints, overlap sweep | `references/art-swap.md` |
| Smooth or organic props, McpMesh → boxes after restart, Blender, Open Cloud upload, swapping meshes, textures black or grey | `references/persistent-meshes.md` |
| Waterfalls, streams, flowing water, spouts, splash, Terrain-vs-Part water | `references/water-vfx.md` |
| A prop buried or floating, measuring ground, raising or tilting, berms, finding what's inside an area | `references/map-fixes.md` |
| Course and level design, colours, lighting, part budgets, mobile performance (triangles, LOD, shadows, particles), route safety, the tag contract | `references/race-level-design.md` |
| Checkpoints, rank, moving obstacles, knockback, pads, animations, HUD | `references/gameplay-and-ui.md` |
| Does it make sense? Sources and destinations of water, support, facing, scale, physics; checking a build before reporting | `references/plausibility.md` |
| Tool limits, timeouts, API traps, CanQuery, ZonePlus+Trove, `py` | `references/studio-gotchas.md` |
| Starting a game or a big area; phase gates and sign-off; the blockout and its Placeholder backlog; MAP-Design.md and UI-Design.md (templates in `templates/`); the vertical slice; systems plan and review; which tool animates what | `references/production-flow.md` |
| Faceted meshes with baked soft edge lines (Soft Facet): when a mesh suits it, geometry rules, building or rebuilding it in code, the bake and its checks, triangle budget, the batch gate loop | `references/soft-facet.md` |
| A full feature or defect pass: scout, design gate, briefs, build, code, gates, report | `references/workflow.md` |
| Flicker (z-fighting), untidy joints, faceted shapes, mesh publish checks, UI inset, saving the place; check scripts in `references/scripts/` | `references/quality-gates.md` |
| Obby + AFK + UGC-reward games: points economy, anti-cheat (redeem lock), gap table, water stages, LaunchPad/Updraft, shop stalls | `references/obby-ugc-patterns.md` |
| Making UGC items: fees and limits, Blender accessories with textures, group uploads without Open Cloud, accessory handles, classic shirts/pants, backgrounds | `references/ugc-items.md` |
| Hair UGC at the owner-approved quality: best-seller research, style JSON, A clumps + opaque cut-card hybrid, physics drape on a head + neck/back proxy, mullet back, grey highlights and reverse-ombre dye, Hair box and contrast checks, what failed, knobs for new styles (scripts in `references/scripts/hair/`) | `references/hair-ugc.md` |
| Aura UGC with rendering tricks at the owner-approved quality: flicker hearts (coplanar z-fight + GAP003 fallback), see-through bubbles (inverted shells), half-flipped crystal wings; DoubleSided=false handoff, bounds/hair/coplanar gates, upload risks (scripts in `references/scripts/aura/`) | `references/aura-ugc.md` |
| Roblox's own Assistant skills (rbx-*): which to load when, with Edit-mode adaptations; scene health and draw-call budgets, receipt audit, streaming-safe client code, Edit unit tests, device-simulator layout checks, analytics and config plans, logpoints, memory hygiene, API doc URLs | `references/roblox-official-skills.md` |
| Terrain ground: flat Terrain grass and where its surface really sits (occupancy vs height), FillRegion vs FillBlock, Water over part-filled grass, wind grass (Decoration, GlobalWind), Ground under thin floors | `references/terrain-meadows.md` |
| Side-view 2.5D games: asymmetric 1v4 chase (Wind-Up Panic), 2-player co-op obby (Polar Pals) | `references/side-view-games.md` |
| Floating islands with organic outlines, curved fences with bridge gaps, Terrain water below the bank, lobby hubs, hiding the course behind a cloud ring, mangroves and boardwalks | `references/islands-and-hubs.md` |
| Two teams facing each other, cameras from opposite sides, point-symmetric layouts, mirroring the opponent's half on each client | `references/two-team-arena.md` |
| Base-building + raid games (Boom Beach-style): grid and zones, one shared placement-rules module, ghost placing on touch and mouse, home island streaming, fleet from Landing Crafts (only the fallen retrained), ProfileStore release hooks, edge-to-edge ranges, flares, HQ indirect damage, smoke tests with API access on | `references/base-raid-games.md` |
| Testing a game service without Play (the owner is in the live game, a timing race, 2+ players): the real file run in Lune with a virtual clock, mocks that only record, old file must fail, race sweeps, fuzz + invariants + mutation, limits | `references/offline-sim.md` |
| Something you are about to write by hand that Gaxia lacks: is it already on the list, and what went wrong last time; how it gets into Gaxia | `references/backlog-gaxia-packages.md`, `gaxia-packages/references/add-to-gaxia.md` |
| What the owner keeps sending back (combat VFX, animation, camera, HUD input) and which tools give wrong or noisy answers: read before work in those areas; adding to the list | `references/backlog-tools-and-skills.md` |
| Offline sims and bot AI: running Studio modules in Lune, worker pools, bit-exact Studio ↔ Lune parity, anchoring a GA on its champion, Expert Iteration, weight transplant, frame time of AI caches, training displays, Edit-mode balance sims | `references/lune-sims-and-bot-ai.md` |
| Content Ratings Questionnaire: read-only Studio checks per question (camera, weapons, blood particles, text and links, sounds, gambling decor, image creators, purchases, chat), usual answers, gotchas (snowball = Direct violence, hangout words, background-music autoplay, Free Limited resale, disabled scripts in the published build), Preview and "re-answer when" | `references/content-rating.md` |
| Routing: the lane files, intake questions, deeper routes, plan lines and done criteria | `references/routes/` |

## Keep this skill growing (required)
The owner wants every lesson from Roblox work to end up here.
- **When**: after a task that taught something new: each correction from the owner ("ไม่ใช่", "แก้", a rejected result), each new gotcha, or a method that worked for the first time. A routine task with nothing new needs no entry and no PR.
- **Where**: the source of truth is `skills/roblox-dev/` in the gaxia-rbx-tools repo (`Gaxia-XP/gaxia-rbx-tools`), not the installed plugin cache. It is the **only** copy: no roblox-dev in `~/.claude/skills`, Codex or Hermes skill folders, and no long-lived lesson branches. Every lesson reaches `main` by PR.
  - Use the machine's local checkout, e.g. `C:\dev\gaxia-rbx-tools`. Work in a git worktree on a branch off `origin/main`, never on the checkout's `main`, which may be pinned to a release tag.
  - Commit, push and open a PR. Lessons reach other machines after the merge, a release, and a plugin update.
- **An owner complaint a gate missed**: add a check for it, as a script in `references/scripts/` or a step in `references/quality-gates.md`. Test it on the old (bad) geometry with throwaway unparented parts and on the fixed scene before relying on it. A false positive: tighten the script and note the legitimate case in its header.
- **What to change**:
  1. Append a dated bullet to `LESSONS.md` in the form `rule → why (incident) → how`.
  2. If the lesson changes a technique, update the matching `references/*.md` too. Create a new reference file when a new topic appears, and add it to the table above.
- **Two running lists** (owner 2026-12-23), filled in the same PR as the lessons:
  - code written by hand that Gaxia has no package for and another game would reuse → goes into Gaxia Packages (standing rule 16); its row in `references/backlog-gaxia-packages.md` says how far it is;
  - work the owner sent back twice or more, or a tool you had to work around → `references/backlog-tools-and-skills.md`.

  Already listed: raise its count and add the evidence. Both are lists of what to build, not permission to build it: to build one, propose it to the owner with the without/with proof (orchestrator skill, "Toolkit proposals").
- **A new skill, style or kit** (not a lesson or a reference note) ships the five parts in the repo's `CLAUDE.md`, "Owner's rules": asset files, a drop-in template, a playbook, pitfalls and a detailed guide.
- **Style**: keep entries short and concrete: numbers, API names, paths. Code blocks are fenced as `lua`. A `luau` fence would be compiled and strict-type-checked by CI (`plugin/test/skill-examples.mjs`).
- **Never** put keys, tokens or asset-owner secrets in these files.
- **No checkout on this machine**: save the lesson to shared memory with the tag `roblox-dev-skill`, then merge it into the repo from a machine that has one. Shared memory is only a queue: on a machine with a checkout, merge every `roblox-dev-skill` memory not yet in `LESSONS.md`, then tag the merged ones `merged-to-repo`.
- **What the specialist agents learned** is in the same queue: their role memories in shared memory (list them with `memory_recent`, `layer: "role"`, `all_layers: true`; only the ones a hook saved carry the tag `role-lesson`). One that shows a skill, tool or agent here is wrong, or a method worth keeping, is checked and merged the same way: fix the file it is about, add the `LESSONS.md` bullet or backlog row, tag it `merged-to-repo`.
- **A lesson branch whose PR merged** gets no more commits: later commits on it never reach `main` (three tales-runner commits sat on `skill/production-flow` after #93 merged). Start each batch on a fresh branch off `origin/main`.
