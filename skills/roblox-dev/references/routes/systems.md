# Lane: Systems

Gameplay code, controllers, RemoteEvents, data saving, currencies and economy, rewards, anti-cheat, purchase handling (ProcessReceipt), analytics.

## Intake (ask only what is still unknown)
1. **Rules and numbers:** rates, caps, prices, cooldowns. If the owner gave none, propose first-pass numbers from a quick sim, labelled first-pass. An economy change is the owner's call: ask, don't pick.
2. **Scope:** server-validated (default for anything that pays), or client-only feel?
3. **Interaction with existing systems:** does it pay a currency (stay under the anti-cheat hourly cap), redeem items (one redeem path), or touch saves (Studio Play uses the REAL save)?

Never work around anti-cheat loosening or edits to AntiCheat.Config: report them to the owner. Agents can't unlock players.

## Route deeper
| The work is | Load | Read |
|---|---|---|
| Any Luau system (first of all) | `gaxia-rbx-tools:gaxia-packages` (mandatory: which package does this job; what it lacks goes into it), then `gaxia-rbx-tools:scripting` | `gameplay-and-ui.md`, `studio-gotchas.md` |
| Obby / AFK / UGC-reward economy, redeem lock, anti-cheat | `gaxia-rbx-tools:scripting` | `obby-ugc-patterns.md` |
| Base-building + raid: placement rules, home island, fleet, battle loot, ProfileStore release hooks | `gaxia-rbx-tools:scripting` | `base-raid-games.md` |
| Developer products and receipts | `scripting/references/receipts.md` | `roblox-official-skills.md` (receipts) |
| Any attack (weapons, towers, NPC claws, spells, potions): damage at the contact | `audio-vfx/references/projectile-hits.md` part 1 (shots), part 3 (melee) | — |
| Streaming-safe client code | `scripting/references/streaming.md` | `roblox-official-skills.md` (streaming) |
| Input bindings | `scripting/references/input-actions.md` | — |
| Analytics events or remote configs | `scripting/references/live-config-and-analytics.md` | `roblox-official-skills.md` (analytics) |
| A staff / admin panel, moderation commands, a dev test console, an event host panel | `gaxia-rbx-tools:admin-panel` (install the kit, then Settings, Adapter, CustomCommands) | — |
| The systems plan for a big feature | `gaxia-rbx-tools:orchestrator` (fresh-context review) | `production-flow.md` (systems review) |
| The UI for it | the ui lane | `ui.md` |

## Plan and verify
- **Plan line:** "Server-side X in service Y on Gaxia's Z; numbers N (first-pass, sim attached); `script check`; Edit unit test on a `:Clone()` of the module; no Play while the owner plays."
- **Done when:**
  - `script check` passes;
  - no tool result carries a `gaxia` notice, unless the owner chose to go without; a system Gaxia lacks has its pull request or backlog row;
  - the math is unit-checked;
  - an exploit path (alts, server hops, spoofed remotes) has been considered;
  - source was written only with `script write` / `script edit`.
