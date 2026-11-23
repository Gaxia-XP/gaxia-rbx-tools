# Use cases: one kit, many panels

The folder is the same; what changes is Settings, the Adapter, which command files stay, and the
commands the game adds.

## By genre

| Game | Adapter | Add these commands | Events worth adding |
|---|---|---|---|
| Obby / tower | stage and coins from the save system | `skipstage <player> <stage>`, `checkpoint <player>` | `lowgravity`, a speed boost for everyone |
| Simulator / tycoon | every currency, `giveItem` for pets or tools, `view` for rebirths | `rebirth <player>`, `boost <player> <choice> <minutes>` | a currency multiplier (owner's call) |
| Round / mini game | wins and coins | `startround`, `endround`, `forcegame <choice>` | whatever a round modifier is in that game |
| Roleplay / social | cash; `view` for job and team | `team <player> <choice>`, `jail <player> <seconds>` | `night` |
| Fighting / shooter | kills and currency | `respawn` (built in), `loadout <player> <choice>` | none that change damage without the owner |

## Turn it into

- **A moderation-only panel**: delete `Commands/Data` and `Commands/Fun`, keep one role
  (`permissions = { "moderation.*", "comms.msg" }`). Four files do the work.
- **A developer test console** (not for live staff): one role with `members.studio = true` and
  `creator = true`, nothing else; add commands that set game state (`skipstage`, `givemax`,
  `settime`). It never appears for anyone on a live server.
- **An event host panel**: keep `Commands/Comms` and `Commands/Fun`, give hosts
  `permissions = { "comms.*", "fun.event", "fun.stopevents", "fun.sound" }`, register the game's
  events, default layout `Guided` for phones.
- **A support desk**: `data`, `give`, `set`, `item`, `msg`, with `Limits.MaxAmount` set to the
  largest refund support may make, and `Api.onLog` writing every action to a store the owner reads.
- **A creator / VIP tag**: a role with `permissions = {}`; other systems ask
  `Api.roleOf(player)` for the name.

## Fitting an existing game

- **The game already has an admin list**: make `Settings.Roles[...].members.users` that list (require
  the game's config module in Settings), so there is one list.
- **The game already has review tools** (reports, appeals, flagged players): keep that data and its
  rules where they are; add commands that call it (`appeals`, `unlock <user>`), or a page in
  `Client/Staff/Pages` fed by a `choice` list. Don't move another system's security checks into the
  panel.
- **The game has its own HUD style**: copy a Theme preset to the game's colours and font, and open
  the panel from the game's own button with `Control:Fire({ open = true })`.
- **The game closes windows on a game event** (a round starts): fire
  `Control:Fire({ open = false })` from the same place.
