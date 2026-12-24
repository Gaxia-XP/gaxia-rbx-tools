# Security: how it holds, and the checklist before shipping

## The path of one command

1. The staff client calls the `Run` RemoteFunction with a command name and a list of strings.
2. `Loader`: the caller has a role? Under the rate limit (`Limits.RequestsPerSecond`, `Burst`)? Are
   the two arguments a string and a table?
3. `Core/Registry.execute`: the command exists; the caller's role allows its permission; every
   argument is parsed on the server (a player by name, a number inside `min`..`max`, a choice from the
   live list); a target with the same or a higher rank is refused unless the command says
   `guarded = false`.
4. The command runs inside `pcall`. Its result or its error text goes back and into the log.

The client never sends a Player instance, a user id it chose for itself, an amount outside the
limits the server holds, or a permission. Removing a button on the client is never the protection.

## What each part protects

| Risk | Where it is stopped |
|---|---|
| A normal player fires the remote | `Loader`: no role, no run; they also never received the staff code |
| Staff flood the server | token bucket per player in `Loader` |
| A moderator targets an admin or the owner | rank guard in `Registry` (`guarded`). For a `user`, who may be offline, `Permissions.rankOfUser` reads the Settings rules, their group rank and their saved role. A player whose role is still loading can't be targeted |
| A ban hits someone with a similar name | a `user` is a whole username or an id; part of a name is refused |
| A moderator gives themself Owner | `role` only gives roles below the giver's own; a Settings rule can't be lowered in game |
| Unfiltered text reaches other players | `ctx.host.filter` in `announce`, `poll`, `msg`, `warn`, `kick`, `ban` |
| Huge numbers, NaN, infinite values | `number` parsing in `Registry`, `Limits.MaxAmount` |
| A poll is voted on twice or with a bad index | `Core/Polls`: one vote per user id, index checked |
| Remote code | none is loaded: no `require` by asset id, no `loadstring`, no HTTP |

## Checklist before a game ships with it

- [ ] `Settings.Roles` lists real user ids or a group; nobody is staff by accident.
- [ ] `StudioIsOwner` only matters in Studio; a published server ignores it. No need to turn it off.
- [ ] The Adapter goes through the game's save system, and that system knows a staff change from a
      player's own earnings (anti-cheat, earn caps, analytics).
- [ ] `Limits.MaxAmount` is the largest grant the owner accepts from one command.
- [ ] Every custom command that changes a player keeps `guarded` on.
- [ ] Every custom command that shows typed text to others filters it.
- [ ] Custom commands take their targets as arguments; none reads a player or an amount from a
      remote of its own.
- [ ] `script lint scope="ServerScriptService.AdminPanel"` reports nothing new.
- [ ] A two-account test: a Moderator can't kick, freeze or `role` an Admin; a normal player has no
      `AdminPanelStaff` in PlayerGui.
- [ ] Bans were tried on a test account in a published server (BanAsync needs the place's banning
      to be on; the command reports Roblox's own error text when it is not).
- [ ] `Api.onLog` writes somewhere the owner can read, if the game has more than one staff member.

## Known limits

- A `ban` needs the target's group rank and saved role. When Roblox can't return them (an outage, or a
  Studio test without DataStore access) it is refused, also for the Owner. Try again, or ban on the
  Creator Dashboard. Players on the server are not affected.
- Roles given in game are read when a player joins; a role changed on another server applies at
  their next join.
- Logs are per server and in memory unless `Api.onLog` stores them.
- `spectate` only moves the staff member's own camera; it does not hide them.
- The kit trusts the game's Adapter: an Adapter that ignores its `false` paths can lose a change.
