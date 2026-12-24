# Repo structure: group server/lib and server/test

Status: approved by the owner 2026-12-24. Part 1 of 2; part 2 is
[the plugin split](2026-12-24-plugin-parts-design.md).

## Why

The owner wants the repo to be orderly and easy to work in. `server/lib` had 34 files in one folder
and `server/test` 106, with the broker, script checks, assets, and cloud mixed together. `docs/` had
no index, and nothing said which file to open for which job.

## What changes

Files move into a folder per area, and every path that names them follows. No behaviour changes.

| `server/lib/` | Holds |
|---|---|
| (top) | `actions`, `toolsets`, `helpers`, `version`: used by every area |
| `broker/` | sessions, studios, queues, leases, routing |
| `luau/` | checks on Luau code (vet, lint, typecheck, guard), script sync, headless tests, the Gaxia bundle |
| `assets/` | Creator Store, vetting, kit audit, Open Cloud, monetize, GLB, design board |
| `studio/` | screenshots, bursts, PNG, the virtual pointer |
| `cloud/` | what a cloud session may do through the companion |
| `uikit/` | unchanged |

`server/test/` uses the same names for the same areas, plus `companion/`, `blender/`, `plugin/`,
`skills/`, and `helpers/` (shared test code). `fixtures/` stays.

- `npm test` runs `test/*.test.mjs` and `test/*/*.test.mjs`. The old pattern alone would skip the moved
  files without failing. A test deeper than one folder would need another pattern.
- `docs/README.md` is the index of the docs. `CLAUDE.md` gets a short map: which job, which file.

## What stays where it is

Paths that something outside the repo's own code relies on: `.claude-plugin/`, `.mcp.json`, `agents/`,
`skills/`, `hooks/`, `launch.mjs`, `render.yaml`, `server/server.mjs`, `server/broker.mjs`,
`server/cloud/`, `sync-plugin.ps1`, `sync-blender-addon.ps1`, `knowledge/`. Old specs, plans, and bug
reports keep the paths they were written with.

## Approaches

- **Group by area (picked).** Tests sit under the same name as the code they cover.
- **Tests beside the code (`lib/broker/registry.test.mjs`).** The companion installs all of `server/lib`
  and leaves out `server/test`; mixing them would ship the tests or need a new filter.
- **Only write a map, move nothing.** No risk, but 106 files stay in one folder.

## Done when

The same number of tests pass and skip as before the move, on Windows; the plugin checks in CI pass;
and no tracked file outside the old docs names an old path.
