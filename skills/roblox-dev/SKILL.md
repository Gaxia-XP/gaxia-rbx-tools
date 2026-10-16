---
name: roblox-dev
description: "The owner's accumulated Roblox development playbook, learned on real projects (Fable Runners / tales-runner, Free UGC Obby + AFK). Use for ANY Roblox Studio work with roblox-mcp or Blender. Covers building maps, race/obby courses, persistent custom meshes (Blender → Open Cloud or CreateAssetAsync → Studio), McpMesh boxes after restart, water/waterfall/stream VFX with Beams, fixing buried or overlapping props, race and obby gameplay systems, anti-cheat, HUD layout, quality gates (z-fighting, flush joints, smooth meshes), making and pricing UGC items (accessories, classic clothing), a step-by-step feature/defect workflow, and Studio/MCP gotchas. Also the place to RECORD new Roblox lessons. Thai triggers: ทำแมพ, ทำด่าน, โมเดล Blender, อัปโหลด mesh, น้ำตก, น้ำไหล, กล่องหลังรีสตาร์ท, กระพริบ, จุดต่อไม่ชิด, ทำ UGC, ปีก, เสื้อ classic, บทเรียน Roblox."
---

# roblox-dev: the owner's Roblox playbook

This skill sits on top of the roblox-mcp plugin skills: orchestrator, building, modeling, blender-modeling, audio-vfx, scripting and ui-kit. Those skills cover the tools. This one covers **what this owner wants** and **what already broke once**. Read the matching reference before you act.

## Standing rules for working with this owner
1. Reply in the user's language (usually Thai), directly. End each report with what changed, what to look at in Studio, one recommended next step, and **"อย่าลืมกด Save place (Ctrl+S)"**.
2. **The owner playtests personally.** Don't dispatch roblox-tester. At most one `playtest run` smoke test. Never start a playtest while another agent edits the same Studio.
3. **Respect the phase.** "Map only" means no systems and no UI. A prototype only has to answer go/no-go, so skip polish.
4. **Run a design gate before any new visual area**: references, then 2–3 options, then the owner picks. Afterwards, follow the ref style.
5. **Archive, never delete**: replaced objects go to `ServerStorage.Assets.Unused.Old<Name>`. Record every uploaded asset id in the project's `models/asset-ids.md`.
6. **Never see secrets.** Keys live in env vars that the user sets. Check only that each is present (length), and never print the value.
7. **Verify visually**: camera + screenshot after every visible change. Measure (raycasts or an AABB scan) before you move anything, and report the numbers.
8. **Don't overreach silently.** When a fix forces a change the owner didn't ask for, make the change and say so plainly. Example: raising a pool so a stream connects.
9. **Run the plausibility check before reporting any visible change**: where does it come from, where does it go, what holds it up, which way does it face, is it the right size, and does it obey its own physics. A waterfall with no source or a chair turned away from its table counts as a bug. See `references/plausibility.md`.
10. **Money and publishing need the owner's OK, item by item.** Never promise or give Robux. Ask before any upload, `mesh publish`, `monetize create/update`, UGC publish or other spending; quote the fee and check the balance first (`references/ugc-items.md`). Never Publish the game (Alt+P); save with File → Save to Roblox (`references/quality-gates.md` §7).
11. **Quality bar.** Decor is sculpted meshes, never stacked basic Parts; shapes are smooth, not faceted; no z-fighting; joints are flush; full-screen GUIs set `IgnoreGuiInset`. Run the gates in `references/quality-gates.md` on what you touched before you call it done.
12. **Leave the owner's game alone.** Never start Play while the owner is playing, and never click or type in their game window.

## References: read the one that matches the task
| Task | File |
|---|---|
| Smooth or organic props, McpMesh → boxes after restart, Blender, Open Cloud upload, swapping meshes, textures black or grey | `references/persistent-meshes.md` |
| Waterfalls, streams, flowing water, spouts, splash, Terrain-vs-Part water | `references/water-vfx.md` |
| A prop buried or floating, measuring ground, raising or tilting, berms, finding what's inside an area | `references/map-fixes.md` |
| Course and level design, colours, lighting, part budgets, mobile performance (triangles, LOD, shadows, particles), route safety, the tag contract | `references/race-level-design.md` |
| Checkpoints, rank, moving obstacles, knockback, pads, animations, HUD | `references/gameplay-and-ui.md` |
| Does it make sense? Sources and destinations of water, support, facing, scale, physics; checking a build before reporting | `references/plausibility.md` |
| Tool limits, timeouts, API traps, CanQuery, ZonePlus+Trove, `py` | `references/studio-gotchas.md` |
| A full feature or defect pass: scout, design gate, briefs, build, code, gates, report | `references/workflow.md` |
| Flicker (z-fighting), untidy joints, faceted shapes, mesh publish checks, UI inset, saving the place; check scripts in `references/scripts/` | `references/quality-gates.md` |
| Obby + AFK + UGC-reward games: points economy, anti-cheat (redeem lock), gap table, water stages, LaunchPad/Updraft, shop stalls | `references/obby-ugc-patterns.md` |
| Making UGC items: fees and limits, Blender accessories with textures, group uploads without Open Cloud, accessory handles, classic shirts/pants, backgrounds | `references/ugc-items.md` |
| Roblox's own Assistant skills (rbx-*): which to load when, with Edit-mode adaptations; scene health and draw-call budgets, receipt audit, streaming-safe client code, Edit unit tests, device-simulator layout checks, analytics and config plans, logpoints, memory hygiene, API doc URLs | `references/roblox-official-skills.md` |
| Floating islands with organic outlines, curved fences with bridge gaps, Terrain water below the bank, lobby hubs, hiding the course behind a cloud ring, mangroves and boardwalks | `references/islands-and-hubs.md` |

## Keep this skill growing (required)
The owner wants every lesson from Roblox work to end up here.
- **When**: after each task, each correction from the owner ("ไม่ใช่", "แก้", a rejected result), and each new gotcha.
- **Where**: the source of truth is `skills/roblox-dev/` in the Roblox-MCP repo (`Gaxia-XP/Roblox-MCP-v6`), not the installed plugin cache.
  - Use the machine's local checkout, e.g. `C:\dev\Roblox\Roblox-MCP`. Work in a git worktree on a branch off `origin/main`, never on the checkout's `main`, which may be pinned to a release tag.
  - Commit, push and open a PR. Lessons reach other machines after the merge, a release, and a plugin update.
- **An owner complaint a gate missed**: add a check for it, as a script in `references/scripts/` or a step in `references/quality-gates.md`. Test it on the old (bad) geometry with throwaway unparented parts and on the fixed scene before relying on it. A false positive: tighten the script and note the legitimate case in its header.
- **What to change**:
  1. Append a dated bullet to `LESSONS.md` in the form `rule → why (incident) → how`.
  2. If the lesson changes a technique, update the matching `references/*.md` too. Create a new reference file when a new topic appears, and add it to the table above.
- **Style**: keep entries short and concrete: numbers, API names, paths. Code blocks are fenced as `lua`. A `luau` fence would be compiled and strict-type-checked by CI (`plugin/test/skill-examples.mjs`).
- **Never** put keys, tokens or asset-owner secrets in these files.
- **No checkout on this machine**: save the lesson to shared memory with the tag `roblox-dev-skill`, then merge it into the repo from a machine that has one.
