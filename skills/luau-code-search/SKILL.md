---
name: luau-code-search
description: "Find Roblox/Luau code by meaning, in Thai or English, when you don't know its names (\"where do players get coins\", \"ระบบเกิดใหม่อยู่ไหน\"). Use before guessing grep patterns, or when a grep finds nothing or too much. Searches .luau/.lua files in a Rojo project."
---

<!-- Copied from github.com/Gaxia-XP/luau-code-search at 4fe20a6 by tools/update-luau-code-search.mjs. Edit it there. -->

# Luau code search

Finds the functions in a Roblox / Luau project that match a question by meaning, even when the code uses different words than the question ("give money" finds `AwardCurrency`). Questions can be in Thai or English. The script is `scripts/code-search.mjs` in this skill's folder.

## Required: Rojo + git + codegraph

Every project this skill touches must have all four pieces. `search` and `index` refuse to run until they are there, and print each missing one with the command that fixes it.

| Piece | Why | Check |
|---|---|---|
| Rojo 7.7+ project | The scripts must be `.luau` files on disk; code that only lives in Studio can't be searched | a `*.project.json` at or above the root, `rojo --version` |
| git | History and a safe undo for every edit you make | `git rev-parse --show-toplevel` |
| codegraph | Who calls what, and what breaks if you change something | `codegraph --version`, `.codegraph/` in the project |
| luau-code-search | Find where a feature lives by meaning | this skill |

When something is missing, use the **roblox-project-setup** skill: it installs the tools, converts an existing game with `rojo syncback`, sets up git and codegraph, and syncs the project with Studio. `node <skill-dir>/scripts/code-search.mjs check <project-root>` verifies all of it at once.

## When to use

- You know what the code does but not what it is called: "where is damage applied", "ระบบเก็บของลงกระเป๋า", "what saves player data".
- You are new to a project and need the entry points for a feature.

Use something else when:

- You already know a name (function, RemoteEvent, module): `grep`/`rg` is exact and instant.
- You need who calls what or what breaks if you change something: use codegraph (see "After you find it").

## How to use

```bash
node <skill-dir>/scripts/code-search.mjs search <project-root> "<question>" [-k 8] [--json]
```

- `<project-root>` is the folder with the source, usually the Rojo project folder (with `src/`).
- Each search first refreshes the index, re-embedding only the files that changed, so there is no separate update step.
- The first search in a project embeds every file, at about 400 chunks a minute. A small game takes 1-3 minutes, and a big one with vendored libraries checked in can take 15 or more; the script prints its estimate at the start. Run the first one with `index <project-root>` in the background, or with a long command timeout. If it gets stopped, the next run carries on from where it was, without starting over.
- `--json` returns `{results: [{file, start, end, score}]}` for parsing. `-k` sets how many hits (default 8).

Output, one hit per block:

```
0.612  src/server/Economy/Currency.luau:40-71
    local function AwardCurrency(player: Player, amount: number)
    local data = PlayerData.get(player)
```

## Reading results

- Hits are leads, not answers. Open the top 2-4 files at the given lines and confirm before you rely on them or edit anything.
- The ranking matters more than the absolute score. When the top scores are close together and none is clearly ahead, the code probably isn't there. Rephrase once in the project's own vocabulary (for example "Coins" instead of "money"), then fall back to grep.
- Ask about behaviour, not about words: "where does the round end and pick a winner" works better than "round".

## After you find it: who calls what (codegraph)

This search finds where a feature lives; it doesn't know which functions call each other. codegraph does:

- **Before each use:** `codegraph sync <project-root>`, because files changed since the last run are not in the graph until you do.
- **Commands:** `codegraph callers <name>` (who calls it), `codegraph callees <name>` (what it calls), `codegraph impact <name>` (everything affected if you change it; run it before every edit). For Luau it follows module functions, `require` (including `WaitForChild` chains) and `Class.new` / `obj:Method()` calls.
- **RemoteEvents, RemoteFunctions and BindableEvents are invisible to any call graph:** `:FireServer()` on the client and `.OnServerEvent:Connect(handler)` on the server are not linked, so client to server flows look like dead ends. Grep the remote's name (for example `BuyItem`) to find both sides.

Order: search here for the entry point, `impact`/`callers` before you edit, grep remote names to cross between client and server, commit with git.

## Errors

| Message | What to do |
|---|---|
| `no API key` / `API key rejected` | Ask the user for their key (from the person who runs the server). Never invent or reuse someone else's. Then run `node <skill-dir>/scripts/code-search.mjs config <key>`. |
| `cannot reach ...` | The embedding server is off. Tell the user, and use grep for now. |
| `rate limited, waiting 60s` | Normal during a big first index (60 requests a minute per key). It carries on by itself. |
| `... too old for the server` | Searching won't work until the gaxia-rbx-tools plugin is updated. Tell the user. |

## Privacy

Code chunks are sent to the embedding server (by default `https://ai.gaxia-studio.com/v1`, run by Gaxia) to be turned into vectors. The server logs how many requests each key makes, not the code. The index (vectors only) stays on this machine in `~/.luau-code-search/index/`. Don't use it on code the user isn't allowed to send to a third party.
