# Gaxia RBX Tools: cloud server (optional)

The cloud server lets Claude (claude.ai, Claude Code on the web, Duet) drive
your Roblox Studio without the local server running on your PC.

```
Claude ──MCP + OAuth──▶ cloud server ◀──HTTPS long-poll── Studio plugin
                         (Render)                         (paired with a code)
```

New pairings go through the **companion**, a program on the PC that starts at sign-in:

```
Claude ──MCP──▶ cloud server ◀──HTTPS long-poll── companion ──stdio──▶ local server ──▶ Studio plugin
```

The companion opens no port to the network. For each cloud session it starts the local
server, with the tools a cloud session may use (`server/lib/cloud/companion-policy.mjs`), and
passes MCP messages both ways. A Studio paired straight with the cloud before the
companion keeps working as before, unless the account has a companion: then the cloud
sends that account's sessions to the companion only.

**Several PCs.** An account can pair more than one PC, and each chat works on the one it
names: every tool takes `pc`, the PC's name, and `studio pcs` lists them (`pc-picker.mjs`).
With several paired, a call without `pc` runs nothing (`PC_NOT_CHOSEN`) and the answer tells
the AI to ask the user, or to use the only one that is on. A call never goes to another PC
than it names: one that is off fails, and one that was unpaired is `PC_UNKNOWN`. With one PC
paired, `pc` may be left out. The server keeps no choice of its own, because it can't tell
chats apart: claude.ai may share one MCP session between a user's chats and may replace it
([its answer](https://github.com/anthropics/claude-ai-mcp/issues/583)).
Such chats may also use the same request id at once; `request-ids.mjs` keeps their answers apart.

The local server (`server/server.mjs`) is unchanged and still the default.
Through the companion, a cloud session is one more session of the local broker: it
shares Studio with local sessions, and their `studio lease`s hold it back (`LEASED`)
as they hold back each other.

A plugin paired straight with the cloud (before the companion) talks to both servers
at once: there is nothing to switch. Commands run one at a time, whichever server sent
them; one that would wait too long gets `STUDIO_BUSY` and is not run. Undo steps back
only over the caller's own steps. On that path the servers don't know of each other: a
local session's `studio lease` does not hold back a cloud client.

## Shell access

`shell` runs PowerShell commands on the PC for cloud sessions. It is off (`SHELL_OFF`) until the person at that PC runs
`allow-shell` of the installed companion and types yes; `deny-shell` or a revoke turns it off and ends what runs. While
it is on, whoever controls the account or this server controls that PC's files, and the limits below can be got around.
`shell picture` shows a picture file of the PC in the chat, large ones as a smaller copy.
Commands and pictures are logged on the PC only (`%LOCALAPPDATA%\Roblox-MCP\shell.log`); the audit here has `shell run` and no more.
Rules and limits: `docs/superpowers/specs/2026-12-22-companion-shell-design.md`.

## Files and the agent board

`files` reads, searches, changes and fetches files on the PC, and `board` reads and writes the agent board of a project
there. Both work only in the folders that the person at that PC allowed (`NO_FOLDER` until then), with
`allow-folder "C:\dev\Roblox" --except private` of the installed companion; `remove-folder`, Disconnect or a revoke closes
them again. Each PC has its own list of folders. There is no delete. A file is replaced only while it is what the session read (`CHANGED`), and its old text
stays on the PC. Files with names like a password or key are refused. With shell access on, commands still reach every
file: the folder list is a limit only while it is off.
What they open is logged on the PC only (`%LOCALAPPDATA%\Roblox-MCP\files.log`); the audit here has `files write` and no more.
Rules and limits: `docs/superpowers/specs/2026-12-29-cloud-files-design.md`. Needs a companion of 8.24.0 or later
(`COMPANION_OUTDATED`).

## Studio windows

A cloud session can open Studio on the PC by itself: `studio open` (a place id, a file it uploaded, or a blank
Baseplate), `studio windows` and `studio close`. At most 3 windows opened by cloud sessions run at once on the PC;
the person's own don't count and can't be closed from here. With 3 open, `open` answers `SLOTS_FULL`. `close` refuses a
window that may hold unsaved work (`UNSAVED`) until the user agreed to lose it (`discard`), and one another session
works in (`IN_USE`). Each Studio takes 2 to 3 GB of memory.

`studio upload` gives a link for one `PUT` of a `.rbxl` or `.rbxlx` (50 MB at most, valid 10 minutes). The file stays in
this server's memory for up to 30 minutes, for that session only, until `studio open` makes the companion fetch it.
A restart of the server loses it: upload again. The cloud session must be able to run `curl` and reach this server.
Rules and limits: `docs/superpowers/specs/2026-12-28-cloud-studio-windows-design.md`. Needs a companion of 8.20.0 or
later (`COMPANION_OUTDATED`).

## What works through the companion

From `server/lib/cloud/companion-policy.mjs`. Everything else runs as on the local server,
including `studio` join, name, lease, release and who, `script typecheck`,
`playtest input` and `view screenshot`/`diff`. The Blender tools run in the PC's
Blender, `blender_view` screenshot and render included; `blender_model modifier` takes
only the types its description lists for cloud sessions, with no setting that names a
file. A companion older than this gets `COMPANION_OUTDATED` on a Blender call or an
`asset import`: run its install again.

With Blender installed and no window open, the companion starts one without a window on
the first Blender call (up to 60 s; `BLENDER_HEADLESS=off` in the Windows user environment
turns it off). Its limits: no viewport screenshot, only `blender_view render`, which
renders with Cycles on the CPU, so judge shape, not colour. Its scene is one file on the PC
(`%LOCALAPPDATA%\Roblox-MCP\blender\windowless.blend`), shared by every session, local
ones too: saved after each command that changed it, opened again when Blender starts, after
a crash and after a command that failed. The first result after a start says `scene`:
`restored`, `empty` or `unreadable` (the file didn't open; it is kept as
`windowless.bad.blend`); no result names the file. A command that passes its time limit is
stopped (`OUTCOME_UNKNOWN`): it either finished and was saved, or was taken back.
`blender_scene clear` starts over. Cloud sessions can't save
a copy yet. A local session in the Claude desktop app may see a private copy of
`%LOCALAPPDATA%`; a Blender it starts then keeps another scene than the companion's.

**Blender to Studio:** `blender_export export` takes a plain model name as `path` (`chest`, glb only)
and `asset import` takes the same name as `file`. The PC picks the folder
(`%LOCALAPPDATA%\Roblox-MCP\blender\cloud-exports`), so a cloud session never names a path, reads
another file or learns where the folder is; its files may be deleted at any time. All
sessions on the PC share the names, so an export replaces another session's model of the same name. The import uploads
the model to the Roblox account of `ROBLOX_OPEN_CLOUD_API_KEY` and `ROBLOX_OPEN_CLOUD_CREATOR_ID` in the
PC's Windows user environment, read when the companion starts; when a group owns the open place, to that
group, because its place can't load a user's assets (the key must be allowed to create assets for the group). The key stays on the PC and only this
import gets it: `animation publish`, `monetize` and store search in a cloud session find no key. Without a
key only the faces of the first mesh's first material come in, without colors, and the result says so.

| Refused through the companion | Why |
| --- | --- |
| `script` sync, sync_pull, sync_status, sync_release, test | read or write files on the PC (`FILES_OFF`) |
| `asset` upload | reads files from the PC (`FILES_OFF`) |
| `design` (all) | keeps its references on the PC (`FILES_OFF`) |
| `monetize` create, update, settings | switched off for cloud sessions (`ACTION_OFF`) |
| `blender_scene` save, `blender_material` texture, `blender_view` reference | read or write files on the PC (`FILES_OFF`) |
| `blender_python` | switched off for cloud sessions (`ACTION_OFF`) |
| `blender_model` modifier: types that can read a file, and counts that would keep Blender busy for minutes | switched off for cloud sessions (`ACTION_OFF`); the tool's description lists what they may use |

## What works on the cloud (direct pairing, before the companion)

Every tool that only needs Studio works the same as on the local server.
These need files or programs on your PC, so the cloud hides them:

| Hidden on the cloud | Why |
| --- | --- |
| `design` | Blender bridge runs on the PC |
| `studio` join, name, lease, release, who | one user per device, no shared leases |
| `script` typecheck, sync, sync_pull, sync_status, sync_release | luau-lsp and Rojo-style sync use the PC's disk |
| `asset` upload, import | read files from the PC |
| `playtest` input | sends OS key and mouse events on the PC |
| `view` screenshot, diff | capture the PC's screen |
| `monetize` with `icon` | reads an image file |

`anim_publish` only opens Studio's publish dialog, as it does locally.

## Security model

- **Who can sign in:** only Roblox accounts in `ALLOWED_ROBLOX_USER_IDS`,
  through Roblox OAuth (scopes `openid profile`).
- **Claude:** OAuth 2.1 with PKCE. Clients are made by hand with
  `scripts/oauth-client.mjs` (no dynamic registration). Access tokens last
  1 hour, refresh tokens 30 days and rotate; a replayed refresh token revokes
  the whole family.
- **Pairing:** the island's **Cloud** row asks for an 8-character code, you
  type it on the site while signed in, and the companion gets its own `rbp_`
  token (kept in `%LOCALAPPDATA%\Roblox-MCP\companion.json`). Before the
  companion, the plugin itself got the token. Codes last 10 minutes and work
  once. An account can pair several PCs, each under a name of its own; a name in
  use asks whether it is the same PC, and then replaces that pairing.
- **Revoke:** the home page lists each paired companion and Studio. "Sign out everywhere"
  revokes every device and every Claude token at once.
- Only SHA-256 hashes of tokens and codes are stored.

## Setup

Each step below creates an account item, a secret or a server. Do them in order.

1. **Roblox OAuth app.** At create.roblox.com → Credentials → OAuth 2.0 Apps,
   make an app with redirect URL `<PUBLIC_URL>/auth/roblox/callback` and
   scopes `openid` and `profile`. Keep its client id and secret.
2. **Database.** In Supabase, run `sql/001_rbx_cloud.sql` (it only creates the
   `rbx_cloud` schema). Copy the pooled connection string as `DATABASE_URL`.
   Then run `sql/002_companion.sql` (device kinds) and
   `sql/003_several_companions.sql` (several companions per account, told apart
   by name). Each must run before the server version that needs it is
   deployed, and both are safe to run twice. To go back to a version from
   before 003, first leave each account one companion: that version sends its
   chats to any one of them.
3. **Render.** Create the service from `render.yaml` at the repo root and fill
   in `PUBLIC_URL`, `ROBLOX_CLIENT_ID`, `ROBLOX_CLIENT_SECRET`,
   `ALLOWED_ROBLOX_USER_IDS` (your Roblox user id) and `DATABASE_URL`.
   `COOKIE_SECRET` is generated by Render.
4. **Keep it awake (optional).** The free plan sleeps after 15 minutes idle.
   Point UptimeRobot at `<PUBLIC_URL>/health` every 5 minutes.
5. **Claude client.** Run
   `node server/cloud/scripts/oauth-client.mjs --name "Claude"`
   (add `--claude-code` for Claude Code's localhost redirect). It prints a
   client id, a secret and the SQL that stores the client's hash. Run the SQL
   in Supabase. The secret is shown once.
6. **Add the connector.** In Claude → Settings → Connectors → Add custom
   connector: URL `<PUBLIC_URL>/mcp`, then the client id and secret from step 5.
7. **Install the companion** on the PC with Studio, in your own PowerShell (not
   from a Claude session: programs the Claude app starts can see a private copy of
   the registry):
   `node "<plugin folder>\companion\install.mjs" install`. It copies the program
   to `%USERPROFILE%\.gaxia-rbx-tools\<version>` and starts it at sign-in.
   `status`, `stop` and `uninstall` work the same way.
8. **Pair Studio.** In Studio, click the Gaxia RBX Tools island over the
   viewport, then **Connect** on the **Cloud** row. The address is
   filled in with `https://rbx.gaxia-studio.com`; put your own `<PUBLIC_URL>` there if you
   run another server. Press "Get a pairing code", open the link, sign in with
   Roblox and type the code. The companion pairs, not the plugin: the row says so
   when the companion isn't running.

To stop using the cloud, press **Disconnect** on the Cloud row. The local server stays connected.

## Run it locally

```
cd server && npm ci && cd cloud && npm ci
PUBLIC_URL=http://localhost:8787 ROBLOX_CLIENT_ID=... ROBLOX_CLIENT_SECRET=... \
ALLOWED_ROBLOX_USER_IDS=123 COOKIE_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") \
node main.mjs
```

Without `DATABASE_URL` it keeps everything in memory (lost on restart).

## Tests

`cd server && node --test test/cloud/cloud.test.mjs` runs the sign-in, pairing,
OAuth and MCP flows against a fake Roblox and a fake Studio.
