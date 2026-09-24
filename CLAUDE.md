# Roblox MCP — Repo Guide

This repo is the `roblox-mcp` Claude Code plugin: two MCP servers (`roblox`, `blender`), a Studio plugin, subagents, and skills. This file is for working **on** the plugin.

The orchestrator guide for game-building sessions is the `orchestrator` skill in `skills/orchestrator/`. Edit it there. Plugin users never load this file, and `AGENTS.md` (for other coding agents) just points to the skill, so there is one copy.

## Develop & test

- Server tests: `cd server && npm test` (CI runs Node 20/22/24).
- Load your working copy as the plugin: `claude --plugin-dir .`. The repo's `.mcp.json` is the plugin's config (`${CLAUDE_PLUGIN_ROOT}`), so it is disabled as project servers in `.claude/settings.json`.
- Validate manifests and components: `claude plugin validate .claude-plugin/plugin.json`.
- Studio plugin changes: `.\sync-plugin.ps1`, then reload the plugin in every Studio window.
- Broker changes: restart the process hosting the broker (the Claude session that started it). Node does not hot-reload.
- Keep the repo on a local disk. On a cloud-synced drive (Google Drive), cold module loading can exceed the 30 s MCP connection timeout.

## Conventions

- Agent `tools:` allowlists use plugin-scoped names: `mcp__plugin_roblox-mcp_<server>__<tool>`. They are curated on purpose (e.g. `roblox-tester` has no `set_property`/`run_luau`), so list tools explicitly rather than using server wildcards.
- Agents have no `model:` field on purpose, so they run on the user's choice (`CLAUDE_CODE_SUBAGENT_MODEL`, else the session model). Don't pin one: even `model: inherit` would override the user's `CLAUDE_CODE_SUBAGENT_MODEL`. Per-task overrides belong in the orchestrator skill ("Choosing the model").
- When adding or removing a tool, update: its toolset in `server/lib/toolsets.mjs` (a test fails if a tool has none), the relevant `agents/*.md` allowlists, `skills/orchestrator/references/tools.md`, and the README tool table and badge.
- How-to-use-the-tools knowledge (value formats, cheapest tool per job, play-mode rules, gotchas, error fixes) lives in one place: `skills/studio-tools/SKILL.md`. The roblox-* agents preload it through `skills: [studio-tools]`, and `blender-builder` preloads `blender-modeling`. Bare names resolve to this plugin's skills. When a tool's behavior changes, update the playbook (or `blender-modeling` for Blender tools). Keep agent files to role-specific guidance.
- Python examples in `skills/blender-modeling/` must pass the add-on's `blender_execute_python` substring filter: no `os`, `sys`, `eval`, `compile`, `subprocess`, or `__import__` anywhere, even inside `pose`, `position`, or `cos`.
- Tool schemas must stay Gemini-safe: no `oneOf`/`anyOf`/`allOf`/`$ref`, no type arrays, and every array has `items` (`items: {}` for any value). `test/schema-compat.test.mjs` enforces this for both servers.
- Per-call routing uses `studio_target`, never `target` (already a required domain arg on several tools).
- Env vars are documented in `skills/orchestrator/references/multi-studio.md`.

## Broker internals

- **Per-window identity + session picker (2026-06-26):** each Studio window mints a **fresh `studio_id` per plugin load** (no longer persisted via the user-global `plugin:SetSetting`), so two windows on one machine are distinct studios from their first poll. Each window's plugin carries a **dock panel** (powered by `GET /studio/sessions` + `POST /studio/pair`, token-gated like all `/studio/*`) to pick / switch / disconnect which session drives it (auto-pairs only when 1:1-unambiguous; otherwise shows a picker). Pairing is studio-initiated via `registry.pairStudioToSession` (origin `"studio"`, switch/steal via `bindPair`); N:1 still rides explicit `studio_target`.
- **Residual v1 note:** the `contested` / `__assign_studio_id` machinery and the `legacy:default`→real `rekeyStudio` path remain as a **dormant safety net / v2 on-ramp** — a `legacy:default` studio still routes but is not auto-rekeyed.
- **Health probe:** `GET http://127.0.0.1:8765/health` returns `{ ok, role:"broker", proto:1, brokerId }` (no topology counts — those are behind the token-guarded `list_studios`).
