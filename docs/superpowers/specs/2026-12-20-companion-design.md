# The companion: one small program on the PC between the cloud and everything local

Status: checked by a reviewer against the code, waiting for the owner's approval. The owner picked approach A on 2026-12-20.

## Intent

Claude sessions that don't run on the owner's PC (claude.ai, Claude Code on the web, phone) should be able to use
**Blender as well as Studio**, and move a model from one to the other. Today the cloud server reaches only Studio,
through the plugin, and hides every action that needs the PC. The owner's idea, after Desktop Commander: a small
server on the PC that both sides talk to, so there is **one pairing** instead of one per program, and the local files
the tools work on are within reach.

## Goals

- From a cloud session: every Studio tool, every Blender tool except `blender_python` (off until switched on), and
  Blender export -> Studio import, with no Claude session open on the PC.
- One pairing, started from the island's Cloud row as today.
- A cloud session is an ordinary session on the PC: it shows in the island, takes part in `studio join` / `lease`,
  and undo, like a local one.
- Several sessions, local and cloud, can use the one Blender.

## Non-goals

- General access to the PC (but see `2026-12-22-companion-shell-design.md`, off until switched on): no file browsing, no shell, no reading files back to the chat. The pictures the tools show
  today (screenshots, renders, design images) are the exception.
- Working while the PC is off, or opening a Blender window by itself. Blender without a window is the
  exception (below). Opening Studio was a non-goal too, until `2026-12-28-cloud-studio-windows-design.md`.
- More than one Blender window. macOS and Linux for the companion (Windows first, as for the plugin's setup).
- Accounts other than those in `ALLOWED_ROBLOX_USER_IDS`.

**It would be a failure if**, with shell access off, a cloud session could touch a file outside the folders the owner chose, if a command ran
twice, or if local-only users had to install or pair anything new.

## Approaches

- **A. The companion is the only way from the cloud (picked).** One pairing, one system; the direct link from the
  plugin to the cloud goes away. Without the companion running, the cloud can do nothing.
- **B. The companion first, the plugin's direct link as a spare.** Studio still works when the companion is down, but
  two pairings, two paths to keep working, and two command queues that don't know each other's leases.
- **C. Blender pairs with the cloud by itself, like Studio does now.** No new program, but a pairing per program, and
  exported files stay on the PC where the cloud can't read them, so a model never reaches Studio. Dropped.

## How it fits together

```
cloud session --MCP + OAuth--> cloud server <--HTTPS long-poll-- companion (PC, always on)
                                                                  |- server/server.mjs   (stdio, one per session) -> broker :8765 -> plugin
                                                                  '- blender/server.mjs  (stdio, one per session) -> :8766 -> add-on
```

The local servers already speak MCP over stdio. The companion starts them as Claude Code does and passes messages
through. No tool is written twice.

### The companion (`companion/`)

- A Node program with no window. It connects out only; it opens no port to the network.
- It keeps the local broker (8765) and the Blender bridge (8766) up for as long as it runs, so the island shows
  Connected and pairing works with no Claude session open. It does not appear in the island's session list.
- Per cloud session it starts `server/server.mjs` at once and `blender/server.mjs` on the first Blender call. Each gets
  a session identity of its own (derived from the cloud session's id) and a label such as `Cloud - Claude`, so broker
  features work unchanged. They end when the cloud session ends or after 30 minutes idle. At most 6 at once: a seventh
  ends the one idle longest, or is refused when all six are busy.
- A cloud session is one MCP connection. When Claude reconnects (or the cloud server restarts) it is a new session: its
  leases are freed and it picks its Studio again. MCP gives no id for the chat itself, so this can't be hidden.
- Nobody is at the PC to press Connect, so a cloud session joins the only open Studio by itself, as a member beside a
  local owner; with several open it must pick one. Cloud sessions don't count when the broker decides whether a local
  session can pair by itself, so local behaviour stays as it is.
- It keeps its settings and its device token in a file only this Windows user can read, next to the broker token. The
  token is never given to the Studio plugin, the child servers or a log.

### Cloud link

- The companion polls the cloud over HTTPS with its device token, as the plugin does today (the same long-poll
  building blocks, so no WebSocket and no new dependency). What travels is MCP messages, both ways, tagged with the
  cloud session, so approval questions (elicitation) reach the user too.
- **At most once.** A message is handed over one time. If the answer is lost, the caller is told the outcome is
  unknown; nothing is sent again.
- Offline: a call fails at once with `COMPANION_OFFLINE` and one sentence on what to do. The tool list does not depend
  on the companion: the cloud serves it from the same tool definitions, Blender's included, on the same `/mcp`
  connector.
- A companion older than the cloud is told so in a `hint`, like an old plugin today. The same when a newer local server
  finds the companion's older broker on the port: it works with it, as sessions of different versions do today, and
  hints to update. No automatic takeover.
- Burst GIFs keep their one-hour link: the companion sends the GIF to the cloud, which serves it as now.
- A revoke on the website ends the link, its sessions and their child servers at once.

### What a cloud session may do: decided on the PC

The companion checks every tool call before passing it on, so a mistake or a break-in on the cloud side cannot widen
it.

- **Files:** a list of allowed folders. It starts with one, `Documents\Gaxia`. The owner adds more with a command on the
  PC, never from a cloud session. Every argument that names a file or folder is resolved to its real path (links
  followed, network paths refused) and must be inside one. This covers `asset` upload/import, `monetize` icon, `design`
  (image, output), `script` sync/sync_pull/sync_status/sync_release/test, and Blender save/export/texture/reference.
  A relative path is turned into one inside `Documents\Gaxia` before it is passed on (the add-on would put it in its own
  folder). Cloud sessions get a design board of their own there, not the local one. Tools also write temporary files and
  may download luau-lsp, as they do locally; those paths are never the caller's choice.
- **Closed by default:** each tool action is listed as "no file", "file in these arguments" or "off". An action missing
  from the list is refused, and a test fails when a tool gains an action that isn't listed.
- **Off until the owner switches it on, on the PC:** `blender_python`, and creating or changing what players pay for
  (`monetize` writes).
- **The Roblox key:** uploads need an Open Cloud key. The owner gives it to the companion with a command on the PC; it is
  kept like the device token and never sent to the cloud. With a key, cloud sessions may upload models, images and
  animations to the owner's account, and Blender models arrive with materials. Without one, import still works but
  brings only the first mesh, without materials. The key on the hosted server is no longer used for sessions that go
  through a companion.
- `script sync` runs git inside an allowed folder: the companion's sessions run it with hooks and other programs a
  repository's config can start disabled.
- The existing approval questions for risky scripts stay as they are.

### Pairing and the island

- The Cloud row keeps its look: Connect, the code, the link, Disconnect. Behind it, the plugin asks the companion
  (through the local broker, on the machine's own token) instead of the cloud. The server address is filled in with
  `https://rbx.gaxia-studio.com`.
- From step 1 the row pairs only the companion. A direct pairing made before keeps working until step 4.
- States in the row: companion not running (with how to start it), not paired, connecting, connected, revoked.
- One pairing covers every Studio window and Blender on that PC.
- One PC per account is active at a time. Pairing a second one asks first, then replaces the first.
  (Changed 2026-12-30: an account can pair several PCs and each chat picks one; see "Several PCs" in `server/cloud/README.md`.)

### Blender for several sessions

Each Claude session starts its own Blender server, and only the first gets port 8766; the others exit. Change: a server
that finds the port taken by another Gaxia Blender server sends its commands through it and takes over when that one ends.
This goes over a route of its own, guarded by the machine's token and honouring each command's own time limit (exports
and renders take up to 180 s); the route the add-on polls stays as it is. Blender runs the commands one at a time, as now. The add-on changes only as "Blender without a window" needs.

### Blender without a window

Added 2026-12-21 with the owner's approval.

- When a Blender command arrives (from a cloud or a local session) and no add-on has polled for about 10 s, whoever
  holds 8766 (the companion, or a local Blender server when no companion runs) starts Blender without a window. The
  first command may wait up to about 60 s while it starts.
- Which Blender: `BLENDER_EXE`, else the newest under `C:\Program Files\Blender Foundation`. It quits after 30 minutes
  idle, or when the process that started it ends.
- A window wins: when the owner opens Blender, the windowless one finishes the command it is running and quits; later
  commands go to the window. For this the add-on says on each poll whether it runs in a window or in the background
  (one line).
- On by itself when Blender is installed; `BLENDER_HEADLESS=off` turns it off. People without Blender see no change.
- A scale dummy: a grey blocky Roblox R15 figure, about 5 studs tall, standing 4 studs left of the origin and facing
  -Y, in its own collection "Scale reference". Renders draw it (without a window there is no viewport, so renders are
  how proportions are judged); it is never exported, counted by the readiness check, or joined or moved by scene
  actions, as the reference plane is kept out of exports. `blender_view dummy` shows or hides it, with or without a
  window; a windowless Blender starts with it shown. Amended (owner, 2026-12-22): it stands beside the model instead,
  1 stud clear of its left edge at its middle y, placed again before each picture; at x = -4 only with no model.
- Limits: no viewport screenshot without a window (renders only). Amended (2026-12-22): the
  windowless scene is kept in one file per bridge port, saved after each command that changed it and opened again at
  the next start, also after a crash. Cloud sessions can't save a copy or export until step 3. Amended (owner,
  2026-12-22): Blender -> Studio comes before the rest of step 3. A cloud session gives `blender_export export` and
  `asset import` a model name, never a path; the PC keeps those files in one folder of its own. The import may upload to
  the owner's Roblox account, or to the group that owns the open place (owner, 2026-12-22); the Open Cloud key stays on the PC and only this import gets it.

### Installing

- A step in the `setup` skill: one command the owner runs in their own terminal. It copies the companion and the two
  servers to a fixed folder of the user's (the Claude plugin's own folder changes with every version), and starts it at
  sign-in, without administrator rights. `status`, `stop`, `uninstall` and `allow <folder>` go with it.
- Updating is the same command again; `studio status` hints when the installed companion is older than the plugin.
- People who only work locally install nothing and see no change.

### Cloud server

- New routes for the companion, beside the Studio ones; a paired device gets a kind (`studio` or `companion`). The
  database change is an SQL file the owner runs, as before.
- When the account has a companion, its sessions go there and direct Studio links are ignored.
- The audit log keeps recording tool and action names, never contents.

## Order of work

Each step is usable and tested before the next; the direct link keeps working until step 4.

1. Companion, cloud link, pairing from the island, Studio tools without files.
2. Blender server for several sessions, then Blender tools from the cloud.
3. The folder rules, file actions, and Blender -> Studio from a cloud session.
4. Remove the direct link: the plugin's second server, its turn-taking and `STUDIO_BUSY`, and the cloud's Studio
   routes. The look of the island stays.

Steps 1 and 3 each need a deploy of the cloud server and, for 1, the SQL. Both wait for the owner's word.

## Done when

- With no Claude session open on the PC, a claude.ai session makes a model in Blender, exports it, imports it into the
  open place, and a screenshot shows it.
- The same session and a local one work in one Studio: a lease of one stops the other, and undo stays apart.
- A path outside the allowed folders (also through a link, `..`, or a network path) is refused in each file action.
- Pulling the network during a command never runs it twice, and the caller learns the outcome is unknown.
- After a restart of the PC, the cloud works again without anyone touching anything but Studio and Blender.
- Local sessions pass today's test suites unchanged.

## Left to the builder

Message framing, how the sign-in start is done and hidden, process supervision and back-off, file layout, log rotation.
