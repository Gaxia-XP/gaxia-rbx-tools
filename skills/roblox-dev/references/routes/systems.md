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
| Any Luau system | `roblox-mcp:scripting` | `gameplay-and-ui.md`, `studio-gotchas.md` |
| Obby / AFK / UGC-reward economy, redeem lock, anti-cheat | `roblox-mcp:scripting` | `obby-ugc-patterns.md` |
| Base-building + raid: placement rules, home island, fleet, battle loot, ProfileStore release hooks | `roblox-mcp:scripting` | `base-raid-games.md` |
| Developer products and receipts | `rbx-process-receipt-misuse` | `roblox-official-skills.md` (receipts) |
| Streaming-safe client code | `rbx-convert-to-streaming` | `roblox-official-skills.md` (streaming) |
| Input bindings | `rbx-input-action-system` | — |
| Analytics events or remote configs | `rbx-instrument-analytics`, `rbx-configs-experimentation` | `roblox-official-skills.md` (analytics) |
| The systems plan for a big feature | `roblox-mcp:orchestrator` (fresh-context review) | `production-flow.md` (systems review) |
| A staff / admin panel, moderation commands, a dev test console, an event host panel | `roblox-mcp:admin-panel` (install the kit, then Settings, Adapter, CustomCommands) | — |
| The UI for it | the ui lane | `ui.md` |

## Plan and verify
- **Plan line:** "Server-side X in service Y; numbers N (first-pass, sim attached); `script check`; Edit unit test on a `:Clone()` of the module; no Play while the owner plays."
- **Done when:**
  - `script check` passes;
  - the math is unit-checked;
  - an exploit path (alts, server hops, spoofed remotes) has been considered;
  - source was written only with `script write` / `script edit`.
