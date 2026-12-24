# Gaxia RBX Tools Blender Add-on

Bridges Blender to the Gaxia RBX Tools Blender server (`blender/server.mjs`, port 8766).

## Install (one time, per Blender version)
Run `..\..\sync-blender-addon.ps1` from the repo root — it copies `GaxiaRbxTools_Blender.py`
into the `scripts/addons` folder of every detected Blender (4.5 and 5.0). Then in
each Blender: **Edit → Preferences → Add-ons → search "Gaxia RBX Tools" → enable**.
The add-on auto-starts polling on enable and on every Blender launch thereafter.

## Verify
With `blender/server.mjs` running, call the `blender_scene` MCP tool with `action: "status"` —
it should return `"addonConnected": true` and an `addon.version` equal to the server's
`serverVersion` (8.15.0). A `hint` about an outdated add-on means this file must be
re-synced and re-enabled.

The server exposes 7 tools, each with an `action`: `blender_scene`, `blender_model`,
`blender_material`, `blender_animation`, `blender_view`, `blender_export`, `blender_python`.

## Test (developers)
`blender/test/addon_headless.py` runs every handler inside Blender's Python without a UI:
`blender --background --factory-startup --python blender/test/addon_headless.py`, or run it
with the Python of a `bpy` wheel venv (see the file's docstring).

## Versions
Tested on Blender 4.5 LTS and 5.0 (headless suite on both). Where the APIs differ
(slotted actions in 5.x), the add-on handles both.
This is a legacy `bl_info` add-on (still supported on both, deprecated since 4.2).

## Optional: install as an Extension (future-proof)
Wrap this file in a folder with a `blender_manifest.toml`
(`schema_version="1.0.0"`, `id`, `version`, `name`, `tagline`, `maintainer`,
`type="add-on"`, `blender_version_min="4.5.0"`, `license=["SPDX:GPL-2.0-or-later"]`),
then **Preferences → Add-ons → Install from Disk** the zipped folder. Not required for v1.
