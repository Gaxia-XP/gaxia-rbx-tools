# Lane: Game design and big features

A new game, a new zone or mode, an event, a retention fix, or any feature that spans world + systems + UI.

## Intake (ask only what is still unknown)
1. **Goal:** what problem does it solve (retention, monetisation, onboarding), and how will we know it worked? Name a metric or an observable behaviour.
2. **Scope for this pass:** prototype (go/no-go, greybox, no polish), vertical slice, or production? Pick 2–3 options with the recommended one first.
3. **Constraints:** budget for uploads, deadline (an event date), and things that must not change (physics, prices, published items).

Then propose 2–3 concrete designs with trade-offs, and let the owner pick before building. For a redesign, a new mode or an economy, grill the details in rounds and record every answer (`README.md` "Grilling a design").

## Route deeper
| The work is | Load | Read |
|---|---|---|
| A new game concept, trend check, scoring | `gaxia-rbx-tools:roblox-trends` | — |
| GDD, balancing model, pitch for a chosen concept | `gaxia-rbx-tools:roblox-game-builder` | — |
| Phases, sign-off, blockout backlog, vertical slice | — | `production-flow.md`, `templates/MAP-Design.md`, `templates/UI-Design.md` |
| A multi-part feature built by the agent team | `gaxia-rbx-tools:orchestrator` | `workflow.md` |
| Obby / AFK / UGC-reward design rules | — | `obby-ugc-patterns.md` |
| Base-building + raid design (Boom Beach-style): building limits per HQ level, fleet from buildings, combat rules | — | `base-raid-games.md` |
| Timed or seasonal events (countdowns, date gates, night-only) | `gaxia-rbx-tools:scripting` | `obby-ugc-patterns.md` (night-only supply, shared server-time window: `workspace:GetServerTimeNow()`) |
| Each part once planned | world / models / ui / systems / motion-fx lanes | that lane file |

## Plan and verify
- **Plan:** a short checklist with one lane per item, the order, and each item's done-criterion.
  - Each system names the Gaxia package that does it, or says that Gaxia lacks it (`gaxia-packages`, "The two rules"). A plan document without that list isn't finished.
  - Build the riskiest part first as a greybox.
  - Hand each item to its lane. That lane runs its own intake only for what this plan left open.
- **Done when:**
  - every checklist item meets its criterion;
  - first-pass numbers are labelled;
  - the owner has a playtest list.
