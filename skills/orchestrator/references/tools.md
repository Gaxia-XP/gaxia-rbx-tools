# Tool Catalog

What each tool and action is for. For *how* to use them well (value formats, the cheapest action per job, play-mode rules, gotchas, error fixes), see the `studio-tools` skill; for the craft of each discipline, the `ui-design`, `modeling` (and `mesh-modeling` for `mesh` props), `animation`, `audio-vfx`, `building`, and `scripting` skills; for Creator Store assets, `asset-vetting`; for Blender, `blender-modeling`.

Every tool takes an `action`. Calls missing a parameter are refused before they reach Studio or Blender, with a message naming what's needed.

## `roblox` server (18 tools)

| Tool | Actions |
|---|---|
| `studio` | `status` (connection, plugin version, pairing, Edit/Play; in a shared Studio also you, members, leases, playtest) · `list` (studios, sessions, claims) · `attach` / `detach` (multi-Studio pairing) · `join` (work in a Studio another session owns) · `name` (this session's label) · `lease` / `release` (reserve or free the subtrees you will change) · `who` (owner, members, leases, playtest, queue, recent changes). Never changes the place. |
| `explore` (read-only) | `overview` (counts per service, tags, mode) · `tree` (collapses repeats) · `inspect` (key + non-default properties, attributes, tags, bounds, children) · `find` (name/class/tag/attribute) · `selection` · `read_script` (line ranges) · `grep` (every script) · `raycast` · `region` (box/sphere) · `pathfind` (PathfindingService) · `route` (plan only: walks and jumps with the character's own numbers, or the first blocker) · `snapshot` / `diff` (added/removed instances; `deep:true`: also moves and property, attribute, tag and script changes, kept until plugin reload) |
| `instance` | `create` (nested specs, attributes, tags, references by name) · `set` (many items; properties, attributes, tags, rename, reparent; Models move by Position/Orientation/Pivot/Scale) · `delete` · `clone` (single, linear, grid, radial) · `undo` / `redo` (shared history) · `restore` (back to a deep snapshot: `dry_run` first, then the narrowest `paths`) |
| `build` | `align` (flush against a side) · `drop` (onto what's below) · `pivot` (position/rotation/look_at/offset/rotate) · `group` · `csg` (union/subtract/intersect) · `weld` (WeldConstraint/Weld/Motor6D keeping offsets) · `collision` (groups + rules) · `voxels` (pixel/voxel art, merged) · `scatter` (props on surfaces) · `texture` (a tiling Texture on parts' faces: the built-in grid tile as a preview, `publish` to keep it, or any `image`; `layout` centered/fit) · `lint` (read-only scene check: hover gaps, loose parts, z-fighting, duplicates, shadow lights, part budget, walking paths) |
| `terrain` | `fill` (block/ball/cylinder/wedge; Air carves) · `replace` · `clear` · `generate` (noise hills, height bands, water) |
| `environment` | `apply` (presets: day, morning, sunset, night, overcast, foggy, horror, space, underwater, cartoon; plus lighting/atmosphere/sky/clouds/effects overrides) · `inspect` |
| `script` | `write` (create/replace several; syntax-checked; placement and lint warnings) · `edit` (find/replace or line ranges) · `revert` (back to a text from earlier this session, by `hash`) · `check` · `lint` (the place's remote handlers, receipts and data saving against the scripting skill's §4 and §5 rules: "N issues found" with rule, line and hint, never a safety claim; `receipt_map`, `datastores`) · `typecheck` (luau-lsp's type errors across the place's scripts, requires resolved; `LUAU_LSP_MISSING`: ask the user, then `install`) · `install_gaxia` (puts the bundled Gaxia packages into the place; no-op when up to date, `GAXIA_PRESENT` when another Gaxia is there, `force` replaces it) · `run` (Edit-mode Luau; returns JSON). Writes to a script that changed since it was read are refused (`source_conflict`). Code that changes a security setting, loads remote code or fetches assets is refused until the user approves (`needs_user_approval`, `approve`; also `playtest run`, `instance create`/`set`, `ui build`; studio-tools §14) |
| `ui` | `build` (spec trees; `mode="structure"` builds only the tree and links a StyleSheet, and `merge` patches an existing one by name; classic mode takes layout/style shorthands and theme tokens) · `style` (StyleSheets in ReplicatedStorage.Design: tokens, selector rules, hover/press states, container queries, derives) · `theme` (classic tokens in ReplicatedStorage.UITheme; restyles existing UI) · `lint` (overflow, contrast, tap size, off-screen, overlap, unbounded TextScaled, Offset sizes, safe-area insets, blocked or unmatched style rules; `screens` lays the UI out on phone, tablet, desktop, and VR sizes) · `inspect` (pixel layout outline with styled values) · `export` (a GUI's instance look as a sheet and a structure tree; `apply` converts it in place) |
| `animation` | `rig` (R15/R6 characters, custom Motor6D rigs) · `joints` · `create` (KeyframeSequence with easing and markers) · `preview` (pose at a time or play, Edit mode) · `stop` · `info` · `publish` (Open Cloud, or Studio's dialog) |
| `vfx` | `create` (16 presets, overrides, `scale`, templates) · `emit` (bursts) · `presets` |
| `audio` | `preview` (load check, length, name; plays for the user) · `create` (sounds, SoundGroups, effects, rolloff) · `inspect` · `stop` |
| `asset` | `search` (the Creator Store: free assets by verified creators, with votes, script counts, thumbnails) · `info` · `insert` (own assets and free Creator Store assets, vetted before they're parented; scripts are stripped by default from assets you don't own) · `scan` (vet what's already in the place: verdict and line-numbered findings) · `kit_audit` (read-only audit of a kit in the place: layout, remote code, allow-lists, foreign ids, notices, setup instructions, and a plan that starts with rebuilding its scripts) · `upload` (Open Cloud: images → image id, audio, models, animations) · `import` (a Blender export; Open Cloud or EditableMesh) |
| `mesh` | `create` (a MeshPart from a primitive or converted parts, then ops; `span` places tilted pieces by their two ends) · `edit` (ops: brushes, deformers, extrude/inset, subdivision, mirror, vertex colors, UVs, custom Luau) · `info` · `restore` (after the place reopens) · `publish` (Mesh asset, so it shows in playtests and live games) |
| `playtest` | `start` / `stop` · `run` (a whole test in one call) · `console` · `input` (real OS keys and mouse) · `player` · `move` · `walk` (R15 NPC in its own Run session; call from Edit mode) · `npc` · `give_tool` · `fire_remote` · `profile` |
| `view` | `screenshot` (Studio window or screen region, with click scale) · `diff` · `camera` (presets fitted to a target, save/restore) · `select` · `highlight` · `marker` · `clear` |
| `design` (local) | `fetch` (web images or a page's main images, SSRF-guarded) · `generate` (OpenAI or Gemini concept images) · `sketch` (pixel art or wireframe PNGs) · `list` · `show` |
| `monetize` (Open Cloud) | `list` (developer products and game passes) · `create` / `update` (name, price, description, icon, on sale; ask the user first) · `check` (ids in the scripts vs the experience: unknown, placeholder, unused, off sale, wrong kind, wrong price; `receipt_map` of prompted products no ProcessReceipt branch handles) · `settings` (place name and server size) |
| `uikit` (the UI kit) | `catalog` (components, slots and limits, one example each, the themes) · `build` (a spec of components → validated, built in one undo step, checked on 7 screens and from world cameras, repaired; replies PASS, NEEDS or WAIT_SCREEN) · `check` (any GUI, kit-built or not) · `retheme` (a kit GUI to another theme, keeping hand edits) |

## `blender` server (7 tools)

| Tool | Actions |
|---|---|
| `blender_scene` | `status` · `list` · `inspect` · `transform` · `apply_transform` · `origin` · `duplicate` · `join` · `rename` · `parent` · `delete` · `clear` · `undo` · `save` |
| `blender_model` | `primitive` (exact size) · `modifier` (any type + settings) · `boolean` · `voxels` (one mesh + palette texture) · `lowpoly` · `shade` · `cleanup` |
| `blender_material` | `set` (per-face regions) · `palette` (colors → one texture) · `texture` · `list` |
| `blender_animation` | `armature` (R15 template or custom bones) · `bind` · `keyframe` · `timeline` · `info` |
| `blender_view` | `screenshot` · `render` (preset views, works headless) · `reference` (concept image planes) |
| `blender_export` | `check` (Roblox readiness) · `export` (glb/fbx/obj with triangle budget) |
| `blender_python` | Python with an import allowlist and AST checks |

## Toolsets

`ROBLOX_MCP_TOOLSETS` narrows the `roblox` list: tool names or presets (`core`, `world`, `art`). `studio` is always on. See `multi-studio.md` for the configuration table.
