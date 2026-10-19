# Roblox MCP — Repo Guide

This repo is the `roblox-mcp` Claude Code plugin: two MCP servers (`roblox`, `blender`), a Studio plugin, subagents, and skills. This file is for working **on** the plugin.

The orchestrator guide for game-building sessions is the `orchestrator` skill in `skills/orchestrator/`. Edit it there. Plugin users never load this file, and `AGENTS.md` (for other coding agents) just points to the skill, so there is one copy.

## Develop & test

- Server tests: `cd server && npm test`. CI runs them on Linux with Node 22 only, to fit GitHub's free Actions minutes; before a release, also run them on Windows (the dev machine, Node 24) and say so in the release PR. They also check the plugin and Blender add-on contracts: every command the translator sends has a handler, versions match, agent allowlists name real tools.
- Studio plugin: CI's `plugin` job compiles it (`luau-compile --null plugin/RobloxMCP.lua`), counts its live locals (`node plugin/test/locals.mjs`; `luau-compile` misses what Studio rejects), runs the Luau unit tests (`node plugin/test/run.mjs`), lints it (`selene`, config in `plugin/`), and type-checks it (`node plugin/test/typecheck.mjs --defs …`). Run them before pushing plugin changes; the README's Development section has the commands. Luau allows 200 live locals per function and the plugin is one chunk: keep helpers inside their section's `do ... end` block, and put shared ones in "Shared helpers". The type check fails on diagnostics missing from `plugin/test/typecheck-baseline.txt`; fix new ones rather than adding them, and run `--update` after removing old ones.
- Skill examples: the `plugin` job also compiles every ```` ```luau ```` block in `skills/` and type-checks the `--!strict` ones (`node plugin/test/skill-examples.mjs --defs …`). Agents copy these into games, so they must follow the code rules in `skills/scripting/SKILL.md` §3 (typed and documented, `const`, sized tables, pooling instead of per-event clones).
- Blender add-on: `blender/test/addon_headless.py` runs every handler in Blender's Python (a `bpy` wheel venv or `blender --background`; not in CI). Run it after add-on changes.
- Load your working copy as the plugin: `claude --plugin-dir .`. The repo's `.mcp.json` is the plugin's config (`${CLAUDE_PLUGIN_ROOT}`), so it is disabled as project servers in `.claude/settings.json`.
- Validate manifests and components: `claude plugin validate .claude-plugin/plugin.json`.
- Studio plugin changes: `.\sync-plugin.ps1`, then reload the plugin in every Studio window.
- Broker changes: restart the process hosting the broker (the Claude session that started it). Node does not hot-reload.
- Keep the repo on a local disk. On a cloud-synced drive (Google Drive), cold module loading can exceed the 30 s MCP connection timeout.

## Conventions

- Agent `tools:` allowlists use plugin-scoped names: `mcp__plugin_roblox-mcp_<server>__<tool>`. They are curated on purpose (e.g. `roblox-tester` has no `instance`/`script`/`build`), so list tools explicitly rather than using server wildcards.
- Agents have no `model:` field on purpose, so they run on the user's choice (`CLAUDE_CODE_SUBAGENT_MODEL`, else the session model). Don't pin one: even `model: inherit` would override the user's `CLAUDE_CODE_SUBAGENT_MODEL`. Per-task overrides belong in the orchestrator skill ("Choosing the model").
- Tools are few and action-based: prefer a new `action` on an existing tool over a new tool. Adding an action: its enum and params in `server/tools.mjs` (say which params it needs in the description), its translation in `server/lib/actions.mjs` (missing params must fail there, before Studio), the plugin handler in `plugin/RobloxMCP.lua`, a case in `server/test/actions.test.mjs`, then the docs below.
- When adding or removing a tool, also update: its toolset in `server/lib/toolsets.mjs` (a test fails if a tool has none), the relevant `agents/*.md` allowlists, `skills/orchestrator/references/tools.md`, and the README tool table and badge.
- `PLUGIN_VERSION` in the Studio plugin, `SERVER_VERSION` in both servers, and `ADDON_VERSION` in the Blender add-on must match (a test enforces it). Bump them together when the command contract changes; `studio status` and `blender_scene status` warn users whose plugin or add-on is older.
- How-to-use-the-tools knowledge (value formats, cheapest tool per job, play-mode rules, gotchas, error fixes) lives in one place: `skills/studio-tools/SKILL.md`. Discipline craft (design gate, techniques, standards) lives in `skills/ui-design`, `modeling`, `animation`, `audio-vfx`, `building`, `scripting`, plus `mesh-modeling` for `mesh` props and the Creator Store gates in `asset-vetting` (`user-invocable: false`, preloaded by the agents that need them), and Blender tool facts in `blender-modeling`. Bare names in `skills:` resolve to this plugin's skills. When a tool's behavior changes, update the playbook (or `blender-modeling` for Blender tools). Keep agent files to role-specific guidance.
- Python examples in `skills/blender-modeling/` must pass `blender_python`'s AST check: imports only from the add-on's `ALLOWED_MODULES` (`bpy`, `bmesh`, `mathutils`, `math`, `random`, …), no dunder attributes, no `eval`/`exec`/`open`/`compile`, and `getattr`/`setattr` only with a literal attribute name. Plain names such as `pose` or `position` are fine.
- Tool schemas must stay Gemini-safe: no `oneOf`/`anyOf`/`allOf`/`$ref`, no type arrays, and every array has `items` (`items: {}` for any value). `test/schema-compat.test.mjs` enforces this for both servers.
- Per-call routing uses `studio_target`, never `target` (already a required domain arg on several tools).
- Env vars are documented in `skills/orchestrator/references/multi-studio.md`.

## Broker internals

- **Per-window identity + session picker (2026-06-26):** each Studio window mints a **fresh `studio_id` per plugin load** (no longer persisted via the user-global `plugin:SetSetting`), so two windows on one machine are distinct studios from their first poll. Each window's plugin carries a **dock panel** (powered by `GET /studio/sessions` + `POST /studio/pair`, token-gated like all `/studio/*`) to pick / switch / disconnect which session drives it (auto-pairs only when 1:1-unambiguous; otherwise shows a picker). Pairing is studio-initiated via `registry.pairStudioToSession` (origin `"studio"`, switch/steal via `bindPair`); N:1 still rides explicit `studio_target`.
- **Residual v1 note:** the `contested` / `__assign_studio_id` machinery and the `legacy:default`→real `rekeyStudio` path remain as a **dormant safety net / v2 on-ramp** — a `legacy:default` studio still routes but is not auto-rekeyed.
- **Health probe:** `GET http://127.0.0.1:8765/health` returns `{ ok, role:"broker", proto:1, brokerId }` (no topology counts — those are behind the token-guarded `studio list`).
