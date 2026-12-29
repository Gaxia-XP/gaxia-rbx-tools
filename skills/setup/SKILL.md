---
name: setup
description: One-time setup for the gaxia-rbx-tools plugin — installs server dependencies, installs the Roblox Studio plugin with this machine's auth token, and verifies the Studio connection; optionally gives the command that installs or updates the companion for cloud sessions. Use right after installing the plugin, when Gaxia RBX Tools tools time out or Studio's Output says the plugin can't connect, or when studio status says the companion is older.
---

# Gaxia RBX Tools — Setup

Run these steps in order and report what happened at each one. Windows only (the
Studio plugin installer is PowerShell).

`PLUGIN_ROOT` is the directory two levels above this skill's base directory
(`<base>/../..`). It contains `launch.mjs`, `server/`, `plugin/`, and `sync-plugin.ps1`.

## 1. Install server dependencies

```bash
node "PLUGIN_ROOT/launch.mjs" server/server.mjs --install-only
```

This is what the MCP server does on its first start anyway. Running it here keeps
the first start under the MCP connection timeout.

## 2. Create this machine's auth token

The server and the Studio plugin share a per-machine token stored in
`%LOCALAPPDATA%\Roblox-MCP\broker-token`. Create it if it doesn't exist yet:

```bash
node --input-type=module -e "import { pathToFileURL } from 'node:url'; const m = await import(pathToFileURL(process.argv[1]).href); m.loadOrMintMachineToken();" "PLUGIN_ROOT/server/lib/broker/broker-client.mjs"
```

## 3. Install the Studio plugin

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File "PLUGIN_ROOT/sync-plugin.ps1"
```

Expect `[OK] Synced plugin` and `[OK] Baked AUTH_TOKEN into plugin`. It copies
`GaxiaRbxTools.lua` into `%LOCALAPPDATA%\Roblox\Plugins` (and removes an old `MultiAIPlugin.lua` or `RobloxMCP.lua`, so only one copy runs). <!-- rename-sweep: keep -->

## 4. Steps only the user can do in Studio

Tell the user to:
1. Turn on **File → Studio Settings → Security → Allow HTTP Requests**.
2. Reload the plugin: **Plugins** tab → right-click **GaxiaRbxTools** → **Reload**
   (or restart Studio).
3. Check that Output shows `[Gaxia RBX Tools] Connected to http://localhost:8765`. If it doesn't, the
   **Gaxia RBX Tools** panel (click the island over the viewport) says why, for example a token mismatch.

## 5. Verify

Call the `studio` tool (`action: "status"`) from this plugin's `roblox` MCP server.
- `pluginConnected: true` and `plugin.version` equal to `serverVersion` → setup is done.
- A `hint` that the plugin is older than the server → the old plugin is still loaded: reload it in Studio (step 4), or re-run step 3.
- The tool isn't available or times out → the MCP server didn't start. Ask the user
  to run `/mcp` and reconnect `plugin:gaxia-rbx-tools:roblox`, or restart Claude Code.
- `pluginConnected: false` → recheck step 4 (HTTP requests, plugin reloaded).
- Plugin gets `401` → the token changed after the plugin was installed. Re-run step 3
  and reload the plugin.

## Optional: Blender bridge

Only if the user wants the Blender tools:

```bash
node "PLUGIN_ROOT/launch.mjs" blender/server.mjs --install-only
powershell -NoProfile -ExecutionPolicy Bypass -File "PLUGIN_ROOT/sync-blender-addon.ps1"
```

Then tell the user to enable the add-on in Blender: **Edit → Preferences → Add-ons →**
search "Gaxia RBX Tools" → enable **Gaxia RBX Tools Blender Bridge** (if an old **Multi-AI Blender Bridge** or **Roblox MCP Blender Bridge** is still listed, disable and remove it first). <!-- rename-sweep: keep --> Verify with `blender_scene` (`action: "status"`):
`addonConnected: true`, and no `hint` about an outdated add-on (if there is one,
remove the old add-on in Blender's preferences and install it again).

## Optional: the companion (cloud sessions with no Claude on this PC)

Only if the user wants a cloud session (claude.ai, Claude Code on the web) to drive
Studio on this PC while no Claude session runs here. The companion starts at sign-in,
keeps the local broker and the Blender bridge up, and runs the local server for each
cloud session.

Update the plugin first: a local plugin older than 8.10 loses its Blender tools while the
companion runs. Update it in every Claude client on this PC, restart its sessions, then
install the companion.

Never run the install yourself: programs started by the Claude desktop app see a private
copy of `%LOCALAPPDATA%` and of part of `HKCU`, so what it installs from here may never
start. Give the user this command, with `PLUGIN_ROOT` replaced by the real path, to run
in a PowerShell they open from the Start menu, outside the Claude app (not its Terminal tab):

```powershell
node "PLUGIN_ROOT\companion\install.mjs" install
```

Expect `installed <version>: the companion runs now and starts at sign-in`. It copies
the program to `%USERPROFILE%\.gaxia-rbx-tools\<version>`. If it fails, the old folder
and start-at-sign-in entry are put back and the companion that ran before is started
again; the error says what runs now. The log is `%LOCALAPPDATA%\Roblox-MCP\companion.log`.

Then tell the user to pair it once: in Studio, open the island's panel and press
**Connect** on the **Cloud** row, open the link and type the code on the site.

Cloud sessions can't run commands on the PC until the person there runs the installed copy's
`companion\install.mjs allow-shell` in their own PowerShell and types yes. Never run it for them, and never suggest it
unasked: it gives cloud sessions everything that person can do on the PC. `deny-shell` turns it off.

The `files` and `board` tools of cloud sessions open no folder until the person runs, in the same way,
`companion\install.mjs allow-folder "C:\dev\Roblox" --except private` (their own folder; `--except` leaves out a folder in
it). Never run that for them either. `status` lists the folders and `remove-folder` takes one off.

The same script takes `status`, `stop` and `uninstall` (stops it, unpairs this PC, and
removes the entry and the folder). After the plugin updates, the user runs `install`
again; `studio status` has a `hint` while the companion is older than the server.

## Optional: concept images

`design generate` uses the Codex CLI on the user's ChatGPT plan: `npm install -g @openai/codex`,
then the user runs `codex login`. `codex login status` must say "Logged in using ChatGPT".
A user with a Google Flow script of their own sets `ROBLOX_MCP_FLOW_CLI` to its path (how it is
run: README, Configuration): it then comes first, and Codex when it can't.
The last backup is the Antigravity CLI (`agy`) on the user's Google plan, when it is installed:
the user runs `agy login`, and `agy login --status` must say "(Google OAuth)".
When the terminal doesn't know `agy`, use its full path (on Windows `~\.gemini\bin\agy.exe` or
`%LOCALAPPDATA%\agy\bin\agy.exe`).
To pay per image instead, the user sets `OPENAI_API_KEY` (GPT Image) or `GEMINI_API_KEY`
(Gemini image) and `ROBLOX_MCP_IMAGE_PROVIDER` (`openai` or `gemini`) in the environment that
launches Claude Code; a key alone is never used. Without either, the design tool still
fetches web references and draws sketches; for a generated picture, the orchestrator skill
("Design images") lists the other ways to offer the user.
