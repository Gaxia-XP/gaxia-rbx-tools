// server/tools.mjs — public MCP tool definitions for the `roblox` server.
//
// v7 design: one tool per discipline, each with an `action` enum, instead of one
// tool per operation. Fewer tools cover more work: the model picks a discipline,
// then an action. server/lib/actions.mjs translates (tool, action, args) into the
// internal commands the Studio plugin and the local handlers execute.
//
// Schema rules (enforced by test/schema-compat.test.mjs): no oneOf/anyOf/allOf/
// $ref, no type arrays, every array has `items`. Conditional parameters are
// documented per action in the description instead.

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const num = (description) => ({ type: "number", description });
const bool = (description) => ({ type: "boolean", description });
const nums = (description) => ({ type: "array", items: { type: "number" }, description });
const strs = (description) => ({ type: "array", items: { type: "string" }, description });
const objs = (description) => ({ type: "array", items: { type: "object" }, description });
const obj = (description) => ({ type: "object", description });
const anyValue = (description) => ({ description });
const action = (values) => ({ type: "string", enum: values, description: "See the description." });

const VALUE_FORMATS =
  "Values are converted to the property's real type: Vector3 [x,y,z] · Color3 [r,g,b] (0-1, or 0-255 if any part > 1) or \"#RRGGBB\" · " +
  "UDim2 [xScale,xOffset,yScale,yOffset] or {scale:[x,y]} / {offset:[x,y]} · UDim [scale,offset] · Vector2 [x,y] · " +
  "CFrame [x,y,z] or {position:[x,y,z], rotation:[rx,ry,rz] degrees} · NumberRange n or [min,max] · " +
  "NumberSequence n, [a,b] or [[time,value],...] · ColorSequence color, [c1,c2] or [[time,color],...] · " +
  "enums by item name (\"Neon\") · Font by Enum.Font name or {family,weight,style} · Instance refs by path · " +
  "asset properties (Image, SoundId, TextureID, MeshId, AnimationId) accept a bare number id.";

// ── studio ─────────────────────────────────────────────────────────────────
const STUDIO = {
  name: "studio",
  description:
    "Connection and multi-Studio routing. Nothing here changes the place.\n" +
    "• status: plugin connection (pluginConnected, ready, queue), plugin version, this session's pairing, and Edit/Play mode when the plugin is idle. Call before long tasks and after a timeout.\n" +
    "• list: every Studio window and Claude session the broker knows, with pairings and claims.\n" +
    "• attach: pair this session to `studio` (id or label). Optional `claim` {mode: soft|exclusive, label, ttl_ms}.\n" +
    "• detach: drop this session's pairing, or force-free `studio` held by another session (only when the user asks).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["status", "list", "attach", "detach"]),
      studio: str("attach/detach: studioId or studio label."),
      claim: {
        type: "object",
        description: "attach: optional concurrency claim.",
        properties: {
          mode: { type: "string", enum: ["soft", "exclusive"], description: "soft = advisory; exclusive = blocks other sessions' calls." },
          label: str("Who holds the claim."),
          ttl_ms: num("Claim lifetime in ms (default 60000, 5000-600000)."),
        },
      },
    },
    required: ["action"],
  },
};

// ── explore (read-only) ────────────────────────────────────────────────────
const EXPLORE = {
  name: "explore",
  description:
    "Read the place without changing it. Paths are dotted from the DataModel (\"Workspace.Map.Floor\"; a leading \"game.\" is optional; use [\"a.b\"] for a name with a dot).\n" +
    "• overview: counts per service, top-level children, all tags, Edit/Play mode. Start here.\n" +
    "• tree: hierarchy under `path` to `depth` (1-6, default 2).\n" +
    "• inspect: for each of `paths`: class, key properties (or only `properties`), attributes, tags, bounds, children summary. Missing paths come back as exists:false.\n" +
    "• find: instances under `root` (default game) matching any mix of `name` (+`match`: substring|exact|pattern), `class_name` (IsA), `tag`, `attribute` (+`value`). Stops at `max_results` (50).\n" +
    "• selection: what the user has selected in Studio.\n" +
    "• read_script: source of `path`; `offset`/`limit` read a line range.\n" +
    "• grep: search every script for `pattern` (`pattern_mode`: plain|pattern); returns path, line, text.\n" +
    "• raycast: from `from` to `to` (or `direction` + `distance`); `filter` paths with `filter_mode` exclude|include.\n" +
    "• region: parts inside a sphere (`center`, `radius`) or box (`min`, `max`).\n" +
    "• pathfind: PathfindingService route from `start` to `goal` (optional `agent` {radius,height,can_jump,jump_height,max_slope}). Rarely routes across jump gaps.\n" +
    "• snapshot / diff: record the instance list under `root` (default Workspace) as `snapshot` (name), then diff to list added/removed instances (not property changes).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["overview", "tree", "inspect", "find", "selection", "read_script", "grep", "raycast", "region", "pathfind", "snapshot", "diff"]),
      path: str("tree/read_script: the instance path."),
      paths: strs("inspect: instance paths."),
      depth: num("tree: levels (1-6, default 2)."),
      properties: strs("inspect: property names to read instead of the default set."),
      root: str("find/snapshot/diff: where to search (find default: game; snapshot/diff default: Workspace)."),
      name: str("find: name to match."),
      match: { type: "string", enum: ["substring", "exact", "pattern"], description: "find: how `name` matches (default substring, case-insensitive)." },
      class_name: str("find: IsA filter, e.g. BasePart, GuiObject, LuaSourceContainer."),
      tag: str("find: CollectionService tag."),
      attribute: str("find: attribute name that must be set."),
      value: anyValue("find: required attribute value."),
      max_results: num("find/grep: cap (default 50)."),
      offset: num("read_script: first line (1-based)."),
      limit: num("read_script: number of lines."),
      pattern: str("grep: text or Luau pattern."),
      pattern_mode: { type: "string", enum: ["plain", "pattern"], description: "grep: plain substring (default) or Luau pattern." },
      from: nums("raycast: origin [x,y,z]."),
      to: nums("raycast: end point [x,y,z]."),
      direction: nums("raycast: direction [x,y,z] (use with distance)."),
      distance: num("raycast: length along direction (default 100)."),
      filter: strs("raycast/region: instance paths to exclude or include."),
      filter_mode: { type: "string", enum: ["exclude", "include"], description: "raycast/region: how `filter` applies (default exclude)." },
      center: nums("region: sphere center [x,y,z]."),
      radius: num("region: sphere radius."),
      min: nums("region: box min corner [x,y,z]."),
      max: nums("region: box max corner [x,y,z]."),
      start: nums("pathfind: start [x,y,z]."),
      goal: nums("pathfind: goal [x,y,z]."),
      agent: obj("pathfind: {radius, height, can_jump, jump_height, max_slope}."),
      snapshot: str("snapshot/diff: snapshot name (default \"default\")."),
    },
    required: ["action"],
  },
};

// ── instance (generic writes) ──────────────────────────────────────────────
const INSTANCE = {
  name: "instance",
  description:
    "Create, change, delete, and clone any instances, and step the undo history. Every write is one undo step and reports per-item errors (nothing fails silently).\n" +
    "• create: `items` = specs {class, name, parent?, properties{}, attributes{}, tags[], children[]} (children nest to any depth). `parent` is the default parent (Workspace); `defaults` {class?, parent?, properties?} is merged into every top-level item. Instance-valued properties (PrimaryPart, Part0, Adornee...) take a path or the name of a part in the same tree. Returns the created paths.\n" +
    "• set: `items` = {path | paths[], properties{}, attributes{}, remove_attributes[], tags_add[], tags_remove[], name?, parent?}. `name` renames and `parent` moves. On a Model, Position / Orientation / CFrame / Scale move or scale the whole model (any Part or Model also takes Pivot). \"\" clears a reference. Attribute values that are lists need {type, value}, e.g. {type:\"Color3\", value:\"#ff8800\"}.\n" +
    "• delete: `paths`.\n" +
    "• clone: copy `path` (the source stays). No `pattern`: one copy moved by `offset` (world axes). linear: `count` copies, each `offset` further. grid: fills `count_x`×`count_z` cells spaced `spacing_x`/`spacing_z` (default: the source's size, edge to edge); the source is the first cell unless `origin` is given. radial: `count` copies on a circle of `radius` around `center` (default: the source's position), `rotate_to_face` turns them to the center. `name` may contain {i}.\n" +
    "• undo / redo: step Studio's change history `count` times (default 1). The history is shared by every agent and the user: undo only your own last write, and only when nothing else is editing.\n" +
    VALUE_FORMATS,
  inputSchema: {
    type: "object",
    properties: {
      action: action(["create", "set", "delete", "clone", "undo", "redo"]),
      items: objs("create: instance specs. set: updates."),
      defaults: obj("create: {class, parent, properties} merged into each top-level item."),
      parent: str("create: default parent path. clone: parent for the copies (default: the source's parent)."),
      paths: strs("delete: instance paths."),
      path: str("clone: source instance path."),
      name: str("clone: name for the copy; {i} is replaced by the copy number."),
      pattern: { type: "string", enum: ["linear", "grid", "radial"], description: "clone: repeat pattern (omit for a single copy)." },
      count: num("clone linear/radial: number of copies. undo/redo: steps (default 1)."),
      offset: nums("clone: [dx,dy,dz] world offset (single copy, or per step for linear)."),
      count_x: num("clone grid: copies along X."),
      count_z: num("clone grid: copies along Z."),
      spacing_x: num("clone grid: X spacing."),
      spacing_z: num("clone grid: Z spacing."),
      origin: nums("clone grid: first copy position (default: next to the source)."),
      radius: num("clone radial: circle radius."),
      center: nums("clone radial: circle center (default: the source position)."),
      rotate_to_face: bool("clone radial: face each copy toward the center."),
    },
    required: ["action"],
  },
};

// ── build (world construction helpers) ─────────────────────────────────────
const BUILD = {
  name: "build",
  description:
    "Construction helpers for the 3D world. Each call is one undo step.\n" +
    "• align: move `source` flush against `side` (+x -x +y -y +z -z) of `target` with `gap`; `keep` lists the axes to leave unchanged (default: centered on the target's other two axes).\n" +
    "• drop: lower each of `paths` onto whatever is below it.\n" +
    "• pivot: for each of `paths` (Parts or Models): set `position` and/or `rotation` [rx,ry,rz] degrees, face `look_at`, or move by `offset` / turn by `rotate` (degrees).\n" +
    "• group: put `paths` into a new `class` (Model|Folder, default Model) named `name` under `parent`; `primary` sets PrimaryPart.\n" +
    "• csg: `mode` union|subtract|intersect of `paths` (first = base part); originals are removed unless `keep`.\n" +
    "• weld: weld each of `paths` to `root` keeping current offsets (`weld_type`: WeldConstraint default, Weld, or Motor6D with C0 computed). With a Model as `root` and no `paths`, welds all its parts to its PrimaryPart.\n" +
    "• collision: put `paths` in collision `group`; `rules` [{a, b, collide}] set which groups collide.\n" +
    "• voxels: pixel/voxel art from `grid` (rows of characters, top row first) or `layers` (horizontal slices from the bottom up; in each slice the top row is the back) + `palette` {char: \"#hex\" | {color, material, transparency}} (default material SmoothPlastic); `size` studs per voxel; `origin` = center of the bottom-left voxel as seen from the front (-Z side; columns run toward -X); `plane` xy (upright sprite facing -Z, default) or xz (lying flat); `parent`, `name`. Equal neighbors merge into one part.\n" +
    "• scatter: place `count` random clones of `templates` on surfaces between `min` and `max` (raycast down), with `seed`, `spacing`, `scale_range` [min,max], `random_rotation`, `align_normal`, `max_slope` degrees, `surfaces` (material names), `parent`.\n" +
    "• lint: check `paths` (default Workspace) without changing anything: parts, or groups of touching parts, hovering 0.05-0.5 studs above a surface, anchored structures floating higher with nothing holding them up (attribute FloatsOnPurpose skips one), unanchored parts nothing holds, z-fighting faces, exact duplicates, parts hidden inside opaque parts, poking out through a slab, or clipping into another model (OverlapsOnPurpose skips; Transparency 0.9+ never counts), spots where 5+ shadow lights stack, the part budget of all of Workspace (5,000 small map / 20,000 large), and walking paths from each SpawnLocation (or `start`) to `goals`. Each issue says its fix.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["align", "drop", "pivot", "group", "csg", "weld", "collision", "voxels", "scatter", "lint"]),
      source: str("align: the BasePart or Model to move."),
      target: str("align: the Part/Model/Folder to align against."),
      side: { type: "string", enum: ["+x", "-x", "+y", "-y", "+z", "-z"], description: "align: side of the target." },
      gap: num("align: studs between the two (default 0)."),
      keep: strs("align: axes to keep from the source's current position, e.g. [\"y\"]. csg: set [\"originals\"] to keep the input parts."),
      paths: strs("drop/pivot/group/csg/weld/collision: instance paths. lint: what to check (default Workspace)."),
      position: nums("pivot: new pivot position [x,y,z]."),
      rotation: nums("pivot: new rotation [rx,ry,rz] degrees."),
      look_at: nums("pivot: point to face [x,y,z]."),
      offset: nums("pivot: move by [dx,dy,dz]."),
      rotate: nums("pivot: turn by [rx,ry,rz] degrees."),
      name: str("group/csg/voxels: name of the new instance."),
      parent: str("group/voxels/scatter: parent path."),
      class: { type: "string", enum: ["Model", "Folder"], description: "group: container class." },
      primary: str("group: path of the PrimaryPart."),
      mode: { type: "string", enum: ["union", "subtract", "intersect"], description: "csg: operation." },
      root: str("weld: part (or Model) everything welds to."),
      weld_type: { type: "string", enum: ["WeldConstraint", "Weld", "Motor6D"], description: "weld: joint class (default WeldConstraint)." },
      group: str("collision: collision group name (created if missing)."),
      rules: objs("collision: [{a, b, collide}] pairs of group names."),
      grid: strs("voxels: rows of palette characters; space or '.' = empty."),
      layers: { type: "array", items: { type: "array", items: { type: "string" } }, description: "voxels: horizontal slices from the bottom up (3D voxel models)." },
      palette: obj("voxels: {char: \"#hex\" or {color, material, transparency}}."),
      size: num("voxels: studs per voxel (default 1)."),
      origin: nums("voxels: center of the bottom-left voxel seen from the front (default [0,0,0])."),
      plane: { type: "string", enum: ["xy", "xz"], description: "voxels: xy = upright sprite facing -Z (default), xz = lying on the floor." },
      templates: strs("scatter: instances to clone (picked at random)."),
      count: num("scatter: how many to place."),
      min: nums("scatter: region min corner [x,y,z] (y = top of the raycast)."),
      max: nums("scatter: region max corner [x,y,z]."),
      seed: num("scatter: random seed (same seed = same layout)."),
      spacing: num("scatter: minimum distance between placed objects."),
      scale_range: nums("scatter: [min,max] uniform scale."),
      random_rotation: bool("scatter: random yaw (default true)."),
      align_normal: bool("scatter: tilt to the surface normal."),
      max_slope: num("scatter: skip surfaces steeper than this (degrees)."),
      surfaces: strs("scatter: only land on these materials (e.g. Grass, LeafyGrass)."),
      goals: strs("lint: parts a player must stand on, models or folders a player must reach, or \"x,y,z\" points."),
      start: str("lint: walk from here (a path, or \"x,y,z\") instead of from each SpawnLocation."),
    },
    required: ["action"],
  },
};

// ── terrain ────────────────────────────────────────────────────────────────
const TERRAIN = {
  name: "terrain",
  description:
    "Smooth terrain. Each call is one undo step.\n" +
    "• fill: `shapes` = [{shape: block|ball|cylinder|wedge, material, center, size, radius, height, min, max, rotation}] (or the same fields at top level for one shape). material \"Air\" carves.\n" +
    "• replace: swap `material` for `to_material` inside `min`..`max`.\n" +
    "• clear: remove terrain inside `min`..`max`, or everything with `all:true`.\n" +
    "• generate: rolling landscape over `min`..`max` (XZ): `base_height`, `amplitude`, `feature_size` (studs between hills), `seed`, `resolution` (column width, default 4; widened automatically for big areas), `bands` [{below, material}] by height (default sand/grass/rock), optional `water_level`.\n" +
    "Terrain materials: Grass, LeafyGrass, Ground, Mud, Sand, Sandstone, Rock, Slate, Basalt, Limestone, Snow, Ice, Glacier, Salt, Asphalt, Pavement, Concrete, Brick, Cobblestone, WoodPlanks, CrackedLava, Water, Air.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["fill", "replace", "clear", "generate"]),
      shapes: objs("fill: list of shape specs."),
      shape: { type: "string", enum: ["block", "ball", "cylinder", "wedge"], description: "fill: single-shape form." },
      material: str("fill: terrain material. replace: material to replace."),
      to_material: str("replace: new material."),
      center: nums("fill: shape center [x,y,z]."),
      size: nums("fill block/wedge: size [x,y,z]."),
      radius: num("fill ball/cylinder: radius."),
      height: num("fill cylinder: height."),
      rotation: nums("fill: rotation [rx,ry,rz] degrees."),
      min: nums("fill block / replace / clear / generate: min corner [x,y,z]."),
      max: nums("fill block / replace / clear / generate: max corner [x,y,z]."),
      all: bool("clear: remove all terrain."),
      base_height: num("generate: average ground height (default 0)."),
      amplitude: num("generate: hill height (default 20)."),
      feature_size: num("generate: typical distance between hills in studs (default 120)."),
      seed: num("generate: noise seed."),
      resolution: num("generate: column width in studs (default 4 = smooth; 8+ = faster, blockier)."),
      bands: objs("generate: [{below: height, material}] from lowest up; the last band covers everything above."),
      water_level: num("generate: fill Water up to this height."),
    },
    required: ["action"],
  },
};

// ── environment ────────────────────────────────────────────────────────────
const ENVIRONMENT = {
  name: "environment",
  description:
    "Lighting, sky, atmosphere, clouds, and post-processing in one place. One undo step.\n" +
    "• apply: optional `preset` (day, morning, sunset, night, overcast, foggy, horror, space, underwater, cartoon), then overrides: `lighting` {ClockTime, Brightness, Ambient, OutdoorAmbient, ExposureCompensation, ...}, `atmosphere` {Density, Offset, Color, Decay, Glare, Haze}, `sky` {skybox (one id for all 6 faces) or SkyboxBk/Dn/Ft/Lf/Rt/Up, SunTextureId, MoonTextureId, StarCount, CelestialBodiesShown}, `clouds` {Cover, Density, Color}, `effects` {bloom, color_correction, sun_rays, depth_of_field, blur: {properties}}. `remove` lists effects/atmosphere/sky/clouds to delete. Note: an Atmosphere overrides Lighting fog.\n" +
    "• inspect: current lighting values and which effects exist.\n" +
    VALUE_FORMATS,
  inputSchema: {
    type: "object",
    properties: {
      action: action(["apply", "inspect"]),
      preset: { type: "string", enum: ["day", "morning", "sunset", "night", "overcast", "foggy", "horror", "space", "underwater", "cartoon"], description: "apply: starting look." },
      lighting: obj("apply: Lighting properties."),
      atmosphere: obj("apply: Atmosphere properties (created if missing)."),
      sky: obj("apply: Sky properties; `skybox` sets all six faces."),
      clouds: obj("apply: Clouds properties (under Terrain)."),
      effects: obj("apply: {bloom:{Intensity,Size,Threshold}, color_correction:{Brightness,Contrast,Saturation,TintColor}, sun_rays:{Intensity,Spread}, depth_of_field:{FarIntensity,FocusDistance,InFocusRadius,NearIntensity}, blur:{Size}}."),
      remove: strs("apply: names to delete: bloom, color_correction, sun_rays, depth_of_field, blur, atmosphere, sky, clouds."),
    },
    required: ["action"],
  },
};

// ── script ─────────────────────────────────────────────────────────────────
const SCRIPT = {
  name: "script",
  description:
    "Write and run Luau. Read and search scripts with the explore tool (read_script, grep).\n" +
    "• write: `items` = [{path, source, type?}] (creates the script if the path doesn't exist; type defaults to Script) or [{parent, name, type: Script|LocalScript|ModuleScript, source}]. Every source is syntax-checked first; items with errors are not written (unless `force`). Warns when a script sits where it can't run (e.g. a LocalScript in ServerScriptService) and about deprecated calls. One undo step.\n" +
    "• edit: change part of `path` without resending it: `edits` = [{find, replace, all?}] (exact text; must match once unless all) or [{start_line, end_line, text}] (end_line = start_line - 1 inserts; empty text deletes). Syntax-checked like write; returns the lines around the last edit.\n" +
    "• check: syntax-check `source` (or the script at `path`) without writing.\n" +
    "• run: execute `code` in Edit mode (one undo step). print() → output; `return x` → return_value as JSON (tables, Vector3s, Colors, and Instance paths included). A single expression returns its value. Code that never yields wedges Studio; don't require DataStore-backed modules here (test them with playtest run).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["write", "edit", "check", "run"]),
      items: objs("write: [{path, source}] or [{parent, name, type, source}]."),
      path: str("edit/check: script path."),
      edits: objs("edit: [{find, replace, all}] or [{start_line, end_line, text}], applied in order."),
      source: str("check: Luau source."),
      code: str("run: Luau to execute in Edit mode."),
      force: bool("write/edit: write even if the syntax check fails."),
    },
    required: ["action"],
  },
};

// ── ui ─────────────────────────────────────────────────────────────────────
const UI = {
  name: "ui",
  description:
    "Build and check GUIs. Design first: take the look from approved or web references. " +
    "Two ways (ui-design skill): classic (build sets every prop) or styled (build mode:\"structure\" + a ui style StyleSheet for every screen).\n" +
    "• build: create `tree` (one spec or a list) under `parent` (default StarterGui). Spec = {class, name, props{}, children[]} (other keys such as Text are props too) plus shorthands on any GuiObject: corner (px or \"full\"), stroke {color, thickness, transparency, mode: border|text}, padding (px, [v,h], or [t,r,b,l]), list {direction, padding, align, valign, wraps}, grid {cell [w,h], gap [x,y]} (values <= 1 are scale), aspect (ratio), text_size [min,max] (TextScaled + constraint), gradient {colors, rotation, transparency}, size_constraint {min, max}, scale. List/grid children get LayoutOrder in spec order. \"$name\" strings are theme tokens; tokens font and text are the default font and text color. Defaults: no borders, transparent TextLabel/image backgrounds, ScreenGui ResetOnSpawn=false + ZIndexBehavior=Sibling. `replace:true` replaces same-named children. One undo step. " +
    "mode:\"structure\" sets only class, name, `tags`, Text/Image, and LayoutOrder (instance values block style rules); a ScreenGui gets a full-size `Screen` frame (tag Screen) and a StyleLink to `stylesheet`; `merge:true` patches GUIs by name instead (`prune:true` deletes GuiObjects not in the tree).\n" +
    "• style: create or update StyleSheet `sheet` (name in ReplicatedStorage.Design, or path); no `sheet` lists the sheets, `sheet` alone returns its rules and tokens. `tokens` {Name: \"#hex\" | number | [scale,offset] | \"$Other\"}, typed by the props using them. `rules` [{selector, props, priority, transition, query, rules}] upsert by selector. Selectors: Class, .tag, #Name, :Hover, :Press, ::UICorner (any UI component), > child, >> descendant (a bare space becomes >>), commas. Props as in build, or \"$Token\". Priority defaults to specificity, then list order. `query` {name, min_size [w,h], max_size, aspect_ratio [min,max]} adds a container query for nested `rules` like \"@Name > .Panel\". `remove`: selectors or \"$Token\"s. `derives` [{sheet, priority}] sets the sheets it inherits rules and tokens from (its own win). `link`: GUI paths to style. New sheets without derives get base rules (no borders, clear labels, AutoButtonColor off, 44 px buttons) unless base:false. Reports priorities, matches, and errors.\n" +
    "• theme: read or set `theme` tokens {name: \"#hex\" | number | font name} in ReplicatedStorage.UITheme (attributes scripts can read); changing one restyles every element built with it.\n" +
    "• lint: check `path` on styled values: text that doesn't fit; off-screen, overlapping, crowded or edge-touching elements and lopsided padding as drawn (strokes, glyphs); buttons under 44 px, low contrast, unbounded TextScaled, Offset sizes, default names, content outside the safe area, and style rules blocked by instance values, matching nothing, missing tokens, or tied in priority. `screens` [\"all\"], preset names, or \"WxH\" lays the GUI out on virtual screens, with issues and panel sizes per screen.\n" +
    "• inspect: outline of `path`: absolute sizes/positions, styled colors, texts, tags.\n" +
    "• export: `path` (a GUI whose look is on its instances) as `sheet` (a style call) + `tree` (a structure spec); `apply:true` converts a ScreenGui in place (one undo step).\n" +
    VALUE_FORMATS,
  inputSchema: {
    type: "object",
    properties: {
      action: action(["build", "style", "theme", "lint", "inspect", "export"]),
      parent: str("build: where to put the tree (default StarterGui)."),
      tree: anyValue("build: a spec object or a list of specs."),
      replace: bool("build: replace existing children with the same name."),
      merge: bool("build (structure): patch existing GUIs by name instead of building new ones."),
      prune: bool("build merge: delete GuiObjects the tree doesn't list."),
      apply: bool("export: convert the ScreenGui in place (default: only return sheet and tree)."),
      mode: { type: "string", enum: ["classic", "structure"], description: "build: classic (default) or structure (the tree only, styled by a StyleSheet)." },
      stylesheet: str("build: StyleSheet name or path to link (structure mode)."),
      sheet: str("style/export: StyleSheet name (in ReplicatedStorage.Design) or path."),
      tokens: obj("style: {Name: value} tokens on the sheet."),
      rules: objs("style: [{selector, props, priority, transition, query, rules}]."),
      remove: strs("style: selectors or \"$Token\" names to delete."),
      derives: objs("style: [{sheet, priority}] sheets to inherit from (replaces the current list)."),
      link: strs("style: GUI paths (ScreenGui) to style with this sheet."),
      base: bool("style: add base rules to a new sheet (default: true when it has no derives)."),
      theme: obj("theme: tokens to set, e.g. {primary: \"#3B82F6\", radius: 12, font: \"GothamBold\"}."),
      path: str("lint/inspect/export: ScreenGui or GuiObject path (lint default: all of StarterGui)."),
      screens: strs("lint: virtual screens: [\"all\"], names, or \"WxH\"."),
    },
    required: ["action"],
  },
};

// ── animation ──────────────────────────────────────────────────────────────
const ANIMATION = {
  name: "animation",
  description:
    "Rigs and keyframe animation inside Studio.\n" +
    "• rig: `kind` R15 (default) | R6 builds a character rig standing at `position` (a player's avatar with `user_id`, else a plain body); `kind` custom rigs a Model: `root` = root part (anchored), `joints` [{part0, part1, name?, pivot? [x,y,z] rotation point}] become Motor6Ds (offsets kept, welds between the pair removed, other parts unanchored). Adds an Animator. Returns the joint tree.\n" +
    "• joints: list `rig`'s joints (Motor6D or AnimationConstraint name, part0 → part1). Pose names are the part1 names.\n" +
    "• create: KeyframeSequence for `rig`: `keyframes` [{time, poses: {PartName: {rotation:[x,y,z] degrees, position:[x,y,z], easing?, direction?}}, easing, direction}] where easing is Linear|Constant|Cubic|Elastic|Bounce|CubicV2 (default CubicV2) and direction In|Out|InOut (default InOut); a pose's easing shapes its move to the next keyframe. `markers` [{time, name, value}] for script sync (GetMarkerReachedSignal), `looped` (warns if the last keyframe doesn't match the first), `priority` (Idle|Movement|Action|Action2-4|Core). Saved to ServerStorage.RBX_ANIMSAVES.<rig> (opens in the Animation Editor) unless `save_to`. R15 arms raised past level lift the shoulder (up to 0.2 studs) unless the pose sets `position`.\n" +
    "• preview: pose `rig` with `animation` (KeyframeSequence path) or `asset_id` at `time` seconds (paused, then screenshot with view), or play it for `play_seconds`. Works in Edit mode.\n" +
    "• stop: stop previews on `rig` and restore its rest pose.\n" +
    "• info: keyframe times, markers, length, loop, priority of `animation`.\n" +
    "• publish: upload `animation` as an Animation asset via Open Cloud (needs ROBLOX_OPEN_CLOUD_API_KEY/CREATOR_ID) and return its id; without a key, opens Studio's publish dialog for the user.\n" +
    "R15 joint axes (rest pose): +X rotation swings a hanging limb forward, -X bends the knee back, +Y turns left, +Z raises the right arm sideways (-Z for the left). Verify each pose with preview + a screenshot.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["rig", "joints", "create", "preview", "stop", "info", "publish"]),
      kind: { type: "string", enum: ["R15", "R6", "custom"], description: "rig: rig type." },
      user_id: num("rig: build the rig with this player's avatar."),
      name: str("rig/create/publish: name."),
      parent: str("rig: parent (default Workspace)."),
      position: nums("rig: where the feet stand [x,y,z] (default origin)."),
      root: str("rig custom: root part path."),
      joints: objs("rig custom: [{part0, part1, name, pivot}]; part1 rotates around pivot relative to part0."),
      rig: str("joints/create/preview/stop: rig Model path."),
      keyframes: objs("create: [{time, poses{}, easing, direction}]."),
      markers: objs("create: [{time, name, value}]."),
      looped: bool("create: loop the animation."),
      priority: { type: "string", enum: ["Idle", "Movement", "Action", "Action2", "Action3", "Action4", "Core"], description: "create: AnimationPriority (default Action)." },
      save_to: str("create: parent for the KeyframeSequence (default ServerStorage.RBX_ANIMSAVES.<rig name>)."),      animation: str("preview/info/publish: KeyframeSequence path (or an Animation instance for preview)."),
      asset_id: num("preview: published animation id."),
      time: num("preview: pose at this time (seconds) and pause."),
      play_seconds: num("preview: play in real time for this long."),
      speed: num("preview: playback speed (default 1)."),
      description: str("publish: asset description."),
    },
    required: ["action"],
  },
};

// ── vfx ────────────────────────────────────────────────────────────────────
const VFX = {
  name: "vfx",
  description:
    "Visual effects from tuned presets. One undo step per create.\n" +
    "• create: `preset` on `parent` (a Part, Attachment, or Model; an Attachment is added to parts) or at `position` (adds an invisible anchored holder part). Presets: sparkles, fire, smoke, embers, explosion, hit, dust, heal, magic_aura, confetti, rain, snow, bubbles, light_flash, beam, trail. rain/snow fall from an 80x80 area (a part, or `position` high above the play area). beam needs `from` and `to`; trail goes on the moving `parent`. `properties` overrides properties on every emitter/light/beam/trail that has them, plus `scale` (multiplies sizes and speeds). `template:true` saves the effect to ReplicatedStorage.VFX.<name> for scripts to clone (not placed in the world).\n" +
    "• emit: burst `count` particles (default: each emitter's EmitCount attribute) from every emitter under `paths`; previews in Edit mode, take a screenshot right after. Burst presets (explosion, hit, dust, confetti, light_flash) show nothing until emitted; in scripts: emitter:Emit(emitter:GetAttribute(\"EmitCount\")).\n" +
    "• presets: list presets with what they contain.\n" +
    VALUE_FORMATS,
  inputSchema: {
    type: "object",
    properties: {
      action: action(["create", "emit", "presets"]),
      preset: { type: "string", enum: ["sparkles", "fire", "smoke", "embers", "explosion", "hit", "dust", "heal", "magic_aura", "confetti", "rain", "snow", "bubbles", "light_flash", "beam", "trail"], description: "create: effect preset." },
      parent: str("create: Part/Attachment/Model to attach to."),
      position: nums("create: world position when there is no parent."),
      from: str("create beam: start part."),
      to: str("create beam: end part."),
      properties: obj("create: property overrides (color, size, rate, ...)."),
      name: str("create: effect name (default: the preset name)."),
      template: bool("create: save to ReplicatedStorage.VFX instead of placing it."),
      paths: strs("emit: emitters, attachments, or effect folders."),
      count: num("emit: particles per emitter (default: the preset burst size, or 20)."),
    },
    required: ["action"],
  },
};

// ── audio ──────────────────────────────────────────────────────────────────
const AUDIO = {
  name: "audio",
  description:
    "Sounds and mixing. Sound ids come from the user, the Creator Store (asset search category Audio), or asset upload; check them with preview before using them.\n" +
    "• preview: play `sound_id` for `duration` seconds (default 3) and report whether it loaded, its length, and name; with `position` it plays in 3D at that point.\n" +
    "• create: `items` [{sound_id, name, parent, volume, looped, playback_speed, rolloff {min, max, mode}, group, effects [{type: Reverb|Equalizer|Compressor|Echo|Chorus|Distortion|Flange|PitchShift|Tremolo, ...props}], properties{}}] and optional `groups` [{name, volume, effects}] (SoundGroups under SoundService). One undo step.\n" +
    "• inspect: every Sound and SoundGroup under `root` (default game) with id, volume, loop, group.\n" +
    "• stop: stop all previews.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["preview", "create", "inspect", "stop"]),
      sound_id: num("preview: audio asset id."),
      duration: num("preview: seconds to play (default 3)."),
      volume: num("preview: volume 0-10 (default 0.5)."),
      position: nums("preview: play in 3D at [x,y,z]."),
      items: objs("create: sound specs."),
      groups: objs("create: SoundGroup specs [{name, volume, effects}]."),
      root: str("inspect: where to look (default game)."),
    },
    required: ["action"],
  },
};

// ── asset ──────────────────────────────────────────────────────────────────
const ASSET = {
  name: "asset",
  description:
    "Roblox assets. Never invent an asset id: find it with search, take it from the user, or upload it.\n" +
    "• search: the Creator Store (works without Studio). `query` in `category` Model (default) | MeshPart | Decal | Audio | Video | FontFamily; only free assets by verified creators unless `free_only:false` / `verified_only:false`. `sort` (most orders only apply when browsing without a query), `limit` (default 10, max 30), `page` = the last result's next_page; for Audio `audio_type` and `duration` [min,max] s. Results: id, name, creator, votes, scripts + triangles (models), seconds (audio), price + store link when paid (only the user can buy), thumbnail URL (look with design fetch). Use them: Model/MeshPart/Decal → insert; Audio → audio preview/create; Video → VideoFrame.Video; FontFamily → a FontFace {family: \"rbxassetid://<id>\"}.\n" +
    "• info: name, creator, type, price of `asset_id`.\n" +
    "• insert: put `asset_id` (a model, mesh part, decal, or package: the user's own or any free Creator Store asset) into `parent` (default Workspace) where it was saved; move it with build pivot/drop. Lists the scripts inside and flags risky ones (remote requires, getfenv, obfuscation), since free models can carry backdoors; a decal also returns the `image` id that ImageLabel.Image needs. `retry:true` waits for a fresh upload to finish moderation.\n" +
    "• upload: upload a local `file` via Open Cloud (needs ROBLOX_OPEN_CLOUD_API_KEY + ROBLOX_OPEN_CLOUD_CREATOR_ID): .png/.jpg/.bmp/.tga → Decal (image), .mp3/.ogg/.wav/.flac → Audio, .fbx/.glb/.gltf/.obj/.rbxm → Model, .rbxm with `asset_type: Animation`. Returns the asset id.\n" +
    "• import: bring a Blender export (`file`, .glb) into Studio as a mesh under `parent`, via Open Cloud, or an EditableMesh without a key (first mesh only, geometry only).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["search", "info", "insert", "upload", "import"]),
      query: str("search: keywords (leave out to browse the category)."),
      category: { type: "string", enum: ["Model", "MeshPart", "Decal", "Audio", "Video", "FontFamily"], description: "search: asset type (default Model)." },
      sort: { type: "string", enum: ["Relevance", "Trending", "Top", "Ratings", "CreateTime", "UpdatedTime"], description: "search: order (default Relevance; CreateTime/UpdatedTime = newest first)." },
      limit: num("search: results per page (default 10, max 30)."),
      page: str("search: next_page from the previous search."),
      free_only: bool("search: only free assets (default true)."),
      verified_only: bool("search: only verified creators (default true)."),
      audio_type: { type: "string", enum: ["Music", "SoundEffect"], description: "search Audio: kind of sound." },
      duration: nums("search Audio: [min, max] length in seconds."),
      asset_id: num("info/insert: asset id."),
      info_type: { type: "string", enum: ["Asset", "Bundle"], description: "info: kind of id (default Asset)." },
      parent: str("insert/import: parent path (default Workspace)."),
      name: str("upload/import: asset or instance name."),
      file: str("upload/import: absolute path of the local file."),
      asset_type: { type: "string", enum: ["Model", "Decal", "Audio", "Animation"], description: "upload: override the type inferred from the extension." },
      description: str("upload: asset description."),
      retry: bool("insert: retry while a new upload finishes moderation."),
    },
    required: ["action"],
  },
};

// ── mesh ───────────────────────────────────────────────────────────────────
const MESH = {
  name: "mesh",
  description:
    "Model, sculpt and vertex-paint quad MeshParts (EditableMesh). " +
    "The source saves with the place; the shown mesh lasts the session until `publish`. One undo step per call. Max 20,000 triangles (quad = 2) per part.\n" +
    "• create: MeshPart from `shape` or `from`, then `ops`.\n" +
    "• edit: run `ops` on `path` (or just set `collision`); a failing op changes nothing.\n" +
    "• info: every mesh part's state, or stats and origin of `path`/`paths`.\n" +
    "• restore: rebake meshes lost when the place reopened.\n" +
    "• publish: upload `path` as a Mesh asset (moderated) and show it in live games. Ask the user first.\n" +
    "ops {op,...} in local coordinates (origin = pivot) unless `space` world; all parameters in the studio-tools skill §11: " +
    "add {shape…,position,rotation | span [a,b],color | from}, move {offset}, rotate {rotation,about}, scale {factor}, twist/taper/bend {axis,angle|factor}, " +
    "noise {amount,scale}, jitter, inflate, spherify, smooth {iterations}, flatten {axis,value}, wave {axis,along,amplitude,wavelength}, " +
    "stroke {brush draw|layer|inflate|crease|blob|clay|smooth|flatten|scrape|fill|pinch|nudge|grab,points,radius,strength}, " +
    "subdivide {levels}, extrude {where,distance}, inset {where,amount}, delete {where}, flip, triangulate, quadify, mirror {axis,side}, solidify {thickness}, weld, clean, " +
    "paint {color,where}, gradient {axis,stops}, color_noise, cavity, uv {mode}, shade {smooth}, origin {to}, run {code: Luau on `mesh` with `kit`}, settle (sinks floating pieces into what holds them). " +
    "`where`: sphere {center,radius}, box {min,max}, above/below, side top|bottom|front|back|left|right|sides, normal, random, invert, blend.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["create", "edit", "info", "restore", "publish"]),
      path: str("edit/info/publish: the mesh part."),
      paths: strs("info/restore: mesh parts."),
      ops: objs("create/edit: operations in order."),
      space: { type: "string", enum: ["local", "world"], description: "create/edit: op coordinates." },
      shape: str("create: box (default)|sphere|cylinder|cone|torus|plane|capsule|wedge."),
      size: anyValue("create: [x,y,z] or n."),
      segments: anyValue("create: n or [x,y,z]."),
      bevel: num("create box: corner radius."),
      bevel_segments: num("create box: bevel steps."),
      sides: num("create: segments around."),
      rings: num("create: capsule/torus/cap rings."),
      detail: num("create sphere: resolution."),
      kind: str("create sphere: quad (default)|uv|ico."),
      top_scale: num("create: top radius scale (cone 0)."),
      caps: bool("create: cylinder end caps."),
      from: str("create: Part/MeshPart/Model to convert."),
      replace: bool("create from: remove the original."),
      position: nums("create: pivot position (default: on the ground, or at `from`)."),
      rotation: nums("create: degrees."),
      span: anyValue("create shape: [a, b] instead of position/rotation (as add)."),
      cframe: anyValue("create: placement."),
      name: str("create: part name. publish: asset name."),
      parent: str("create: parent (default Workspace, or beside `from`)."),
      color: anyValue("create: part Color."),
      material: str("create: Material."),
      properties: obj("create: other properties."),
      smooth: anyValue("create: flat|smooth|degrees."),
      collision: { type: "string", enum: ["box", "hull", "default", "precise"], description: "create/edit/publish: collision fidelity (else kept)." },
      description: str("publish: asset description."),
      force: bool("restore: also rebake shown parts (not published ones)."),
    },
    required: ["action"],
  },
};

// ── playtest ───────────────────────────────────────────────────────────────
const PLAYTEST = {
  name: "playtest",
  description:
    "Run the game and act like a player.\n" +
    "• start: begin a play test (`mode` start_play default | run_server). The character appears 1-3 s later. • stop: end it (send once; a stop with nothing running ends the NEXT test early).\n" +
    "• run: one whole test in one call: starts Play, runs `code` as a server function body, stops, returns {success, value, error, logs, errors}. `return x` → value. Players join after start: `Players:GetPlayers()[1] or Players.PlayerAdded:Wait()`. Set `timeout` (default 30); Studio answers nothing else while it runs.\n" +
    "• console: recent output (`lines` default 30, `channels` Output|Info|Warning|Error, `since_seconds`, `pattern`). `clear:true` empties it instead (do that right before a test).\n" +
    "• input: real OS keyboard/mouse (Windows): `actions` [{type: key_press|key_hold|key_down|key_up|mouse_click|mouse_move|mouse_drag|wait, key, duration, x, y, from_x, from_y, to_x, to_y, button}]. Keys: A-Z, Zero-Nine, Space, Enter, Tab, Escape, Backspace, Delete, Left/Right Shift/Control/Alt, Up/Down/Left/Right, F1-F12. Screen pixels; map screenshot pixels with the scale in the view tool's result. Max 120 s.\n" +
    "• player: live state of `player` (default first): health, walk speed, position, velocity, leaderstats.\n" +
    "• move: Humanoid:Move in world `direction` for `duration` s (`jump`), for the player or the NPC at `npc`.\n" +
    "• walk: check a course is walkable without keys. Call it in Edit mode (it errors while a test runs): it starts its own Run session, spawns an R15 NPC at `start`, walks a PathfindingService path to `goal` (jumping at edges where the path jumps) within `timeout` s, then stops. Returns {reached, waypoints_total, waypoints_reached, final_position, duration}.\n" +
    "• npc: spawn a character model (`user_id` avatar) at `position`.\n" +
    "• give_tool: clone the Tool at `tool` into the player's Backpack (`destination` Character equips it).\n" +
    "• fire_remote: fire the RemoteEvent/BindableEvent at `remote` with `args` (server → client; FireClient when `player` is set). It can't imitate a client's FireServer.\n" +
    "• profile: FPS and memory over `duration` s (needs a running test).\n" +
    "player, move, give_tool, fire_remote, and profile need a running play test; if one reports Edit mode while a test runs, pass the play session's studio (studio list) as studio_target, or check it inside run.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["start", "stop", "run", "console", "input", "player", "move", "walk", "npc", "give_tool", "fire_remote", "profile"]),
      mode: { type: "string", enum: ["start_play", "run_server"], description: "start/run: play (client+server, default) or server only." },
      code: str("run: Luau body run on the server during the test."),
      timeout: num("run/walk: seconds before giving up (default 30)."),
      lines: num("console: entries to return (default 30)."),
      channels: { type: "array", items: { type: "string", enum: ["Output", "Info", "Warning", "Error"] }, description: "console: channels to include." },
      since_seconds: num("console: only the last N seconds."),
      pattern: str("console: only messages containing this text."),
      clear: bool("console: empty the log instead of reading it."),
      actions: {
        type: "array",
        description: "input: steps in order.",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["key_press", "key_hold", "key_down", "key_up", "mouse_click", "mouse_move", "mouse_drag", "wait"] },
            key: str("Key name, e.g. W, Space, LeftShift, One."),
            duration: num("key_hold/wait seconds."),
            x: num("mouse_click/mouse_move: screen x."),
            y: num("mouse_click/mouse_move: screen y."),
            from_x: num("mouse_drag start x."),
            from_y: num("mouse_drag start y."),
            to_x: num("mouse_drag end x."),
            to_y: num("mouse_drag end y."),
            button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left). Right-drag turns the camera." },
          },
          required: ["type"],
        },
      },
      player: str("player/move/give_tool/fire_remote: player name (default: the first player)."),
      npc: str("move: path of an NPC model to move instead of the player."),
      direction: nums("move: world direction [x,y,z]."),
      duration: num("move/profile: seconds (default 1 / 3)."),
      jump: bool("move: jump at the start."),
      start: nums("walk: NPC start [x,y,z]."),
      goal: nums("walk: goal [x,y,z]."),
      user_id: num("npc: avatar user id (default: a plain dummy)."),
      name: str("npc: model name."),
      position: nums("npc: spawn position [x,y,z]."),
      tool: str("give_tool: Tool path (e.g. ServerStorage.Tools.Sword)."),
      destination: { type: "string", enum: ["Backpack", "Character"], description: "give_tool: where the copy goes (default Backpack)." },
      remote: str("fire_remote: RemoteEvent or BindableEvent path."),
      args: { type: "array", items: {}, description: "fire_remote: arguments." },
    },
    required: ["action"],
  },
};

// ── view ───────────────────────────────────────────────────────────────────
const VIEW = {
  name: "view",
  description:
    "See Studio and point at things.\n" +
    "• screenshot: `source` studio (default: the window of the Studio the call targets, works unfocused; `window_title` names it) or screen (with optional `region` {x,y,width,height} crop). Image width is capped at `max_width` (default 1280); the result includes the window rect and the scale for mapping image pixels to screen pixels: screen_x = window.left + x·scale.\n" +
    "• diff: two shots `delay_seconds` apart (fractions allowed, max 60) and the % of pixels changed; shows whether something moves on its own, not the effect of your last action.\n" +
    "• camera: frame `target` (path) from `preset` (front = facing the model's front, the -Z side; back, left, right, top, bottom, isometric = front-right from above), fitted to its size unless `distance`, or place it at `position` looking at `look_at`. `save` / `restore` a named camera. Moves the Edit camera (in a play test the camera follows the character).\n" +
    "• select: select `paths` in Studio (`focus` zooms to the first).\n" +
    "• highlight: outline `paths` (`color`).\n" +
    "• marker: labeled debug ball `label` at `position` or above `target`.\n" +
    "• clear: remove all highlights and markers (debug-only; they are never saved with the place).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["screenshot", "diff", "camera", "select", "highlight", "marker", "clear"]),
      source: { type: "string", enum: ["studio", "screen"], description: "screenshot/diff: Studio window (default) or the whole screen." },
      region: {
        type: "object",
        description: "screenshot source screen: crop in screen pixels.",
        properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" } },
      },
      max_width: num("screenshot: max image width (default 1280; don't raise it)."),
      format: { type: "string", enum: ["jpeg", "png"], description: "screenshot: image format (default jpeg)." },
      delay_seconds: num("diff: seconds between the shots (default 1, e.g. 0.5)."),
      threshold: num("diff: RGB delta that counts as changed (default 10)."),
      preset: { type: "string", enum: ["front", "back", "left", "right", "top", "bottom", "isometric"], description: "camera: angle." },
      target: str("camera: instance to frame. marker: instance to mark."),
      distance: num("camera: distance from the target (auto-fit if omitted)."),
      position: nums("camera: camera position. marker: marker position."),
      look_at: nums("camera: point to look at."),
      save: str("camera: save the current camera under this name."),
      restore: str("camera: restore a saved camera."),
      paths: strs("select/highlight: instance paths."),
      focus: bool("select: zoom the camera to the first path."),
      color: str("highlight/marker: \"#RRGGBB\" (default cyan / orange)."),
      label: str("marker: text."),
    },
    required: ["action"],
  },
};

// ── design (local: references and concept images) ──────────────────────────
const DESIGN = {
  name: "design",
  description:
    "Design references and concept images, kept on this machine (ROBLOX_MCP_REFS_DIR, default %LOCALAPPDATA%/Roblox-MCP/refs). Use before building UI, models, or maps: find references, generate or sketch a concept, and agree on it with the user.\n" +
    "• fetch: download the image at `url`, or the main images of a web page (`max_images`, default 4), save them as references, and show them to you.\n" +
    "• generate: make a concept image from `prompt` (`size` 1024x1024 | 1536x1024 | 1024x1536) with the configured provider: OpenAI (OPENAI_API_KEY) or Gemini (GEMINI_API_KEY); `references` (names of images saved on the board) guide Gemini.\n" +
    "• sketch: draw a PNG yourself: `pixels` (rows of characters) + `palette` {char: \"#hex\"} for pixel art (scaled up by `scale`), or `shapes` [{type: rect|circle|ellipse|line|polygon|text, x, y, w, h, r, rx, ry, points, x2, y2, fill, stroke, width, text, size}] on a `width`×`height` canvas with `background`. Use it for layout wireframes, silhouettes, palettes, and pixel sprites.\n" +
    "• list: saved references (name, file, source, note).\n" +
    "• show: view a saved reference again by `name` or `path`.\n" +
    "Every saved image gets a `name` (use it to refer back) and an optional `note` (what it is, what the user said about it).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["fetch", "generate", "sketch", "list", "show"]),
      url: str("fetch: image or web page URL (http/https)."),
      max_images: num("fetch: images to take from a page (default 4, max 8)."),
      name: str("fetch/generate/sketch: name to save under. show: saved name."),
      note: str("fetch/generate/sketch: what this reference is for."),
      prompt: str("generate: what to draw. Include style, view (front/side/3-4), background, and colors."),
      size: { type: "string", enum: ["1024x1024", "1536x1024", "1024x1536"], description: "generate: image size (default 1024x1024)." },
      provider: { type: "string", enum: ["openai", "gemini"], description: "generate: override the provider picked from the API keys." },
      references: strs("generate: names (or file paths) of images saved on the design board that guide the image (Gemini). Other files are refused."),
      pixels: strs("sketch: pixel rows; each character is a palette key; space or '.' = transparent."),
      palette: obj("sketch: {char: \"#RRGGBB\" or \"#RRGGBBAA\"}."),
      scale: num("sketch pixels: output pixels per pixel (default 16)."),
      shapes: objs("sketch: drawing commands in order."),
      width: num("sketch shapes: canvas width (default 512)."),
      height: num("sketch shapes: canvas height (default 512)."),
      background: str("sketch: background color (default white; \"transparent\" for none)."),
      path: str("show: saved image path."),
    },
    required: ["action"],
  },
};

// ── monetize (Open Cloud) ──────────────────────────────────────────────────
const MONETIZE = {
  name: "monetize",
  description:
    "Sell things in a published experience and set its server size, through Open Cloud (ROBLOX_OPEN_CLOUD_API_KEY with scopes developer-product:read/write, game-pass:read/write, universe.place:write). `universe` defaults to the universe of the place open in Studio (publish it first). create, update, and settings with server_size change the live game: ask the user first, naming the experience (universe), kind, name, and price.\n" +
    "• list: developer products and game passes (`kind` product|pass narrows it): id, name, price, for_sale.\n" +
    "• create: a `kind` product or pass called `name` for `price` Robux (whole, 1+); optional `description`, `icon` (local .png/.jpg/.bmp, 512x512 max), `for_sale` (default: products on sale, passes off sale since an on-sale pass shows in the Store tab at once; off sale needs no price). Returns the id: put it where the game reads it (script edit), then run check.\n" +
    "• update: change `id` (+`kind`): name, price, description, icon, for_sale. Nothing can be deleted; for_sale:false takes it off sale.\n" +
    "• check: compare the ids in the scripts of the place open in Studio (it must belong to `universe`) with the universe: unknown ids, placeholders still 0, items on sale that no script mentions, used items off sale, a product used as a pass or back, script prices that differ.\n" +
    "• settings: `place` (default: the Studio place, or the root place when `universe` is given): name and server_size; `server_size` sets max players per server. Fails while Team Create has the place open.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["list", "create", "update", "check", "settings"]),
      universe: num("Universe (experience) id; default: the Studio place's."),
      kind: { type: "string", enum: ["product", "pass"], description: "list/create/update: developer product or game pass." },
      id: num("update: product or pass id."),
      name: str("create/update: name players see."),
      price: num("create/update: price in Robux."),
      description: str("create/update: description players see."),
      icon: str("create/update: absolute path of a local image."),
      for_sale: bool("create/update: on sale (create default: products yes, passes no)."),
      place: num("settings: place id."),
      server_size: num("settings: max players per server."),
    },
    required: ["action"],
  },
};

// ── uikit (the UI kit: a component compiler) ───────────────────────────────
const UIKIT = {
  name: "uikit",
  description:
    "Build Roblox GUIs from components. You choose components and write their text; the kit sets every size, gap, colour and font from the place's theme, checks the result on 7 screens and from world cameras, repairs what it can, and replies {status, made, left_out, fixed, issues, tell_user}. PASS: stop and give the user tell_user. NEEDS: make each issue's `next` change, then call again. WAIT_SCREEN: Studio's display is asleep; wait, then check (don't build again).\n" +
    "• catalog: the components (screen: Panel, Button, Bar, ItemGrid, ListRow, Tabs, Group, Text; world: Nameplate, Marker, Sign), their slots and limits, one example each, and the themes; `component` gives one in full.\n" +
    "• build: `spec` = a list of components, e.g. [{\"use\":\"Panel\",\"name\":\"Shop\",\"title\":\"Armory\",\"content\":[{\"use\":\"ItemGrid\",\"items\":[{\"name\":\"Iron Sword\",\"price\":120,\"currency\":\"Coins\"}]}]}]. `theme` (after-hours, candy-night or gacha-gold, from the game's DESIGN.md) is needed on the place's first build and is kept after that. A GUI that already exists needs `replace`: true; when the reply lists hand edits, ask the user first.\n" +
    "• check: the problems in `path` (default: StarterGui and every world GUI), kit-built or not.\n" +
    "• retheme: rebuild the kit-built GUI at `path` in `theme`, keeping hand edits.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["catalog", "build", "check", "retheme"]),
      spec: objs("build: the components to make (see catalog)."),
      theme: str("build, retheme, catalog: after-hours, candy-night or gacha-gold."),
      replace: bool("build: rebuild GUIs that already exist."),
      path: str("check, retheme: a GUI's path, e.g. StarterGui.Shop."),
      component: str("catalog: one component's full entry."),
    },
    required: ["action"],
  },
};

// ── assembly ───────────────────────────────────────────────────────────────
// Tools whose actions never reach a Studio plugin get no `studio_target`.
export const LOCAL_ONLY_TOOLS = new Set(["design"]);

const STUDIO_TARGET_PROP = {
  studio_target: {
    type: "string",
    description: "Route to one Studio (id or label) or \"all\"; omit normally.",
  },
};

function injectStudioTarget(tool) {
  if (LOCAL_ONLY_TOOLS.has(tool.name)) return tool;
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: { ...tool.inputSchema.properties, ...STUDIO_TARGET_PROP },
    },
  };
}

export const TOOLS = [
  STUDIO, EXPLORE, INSTANCE, BUILD, TERRAIN, ENVIRONMENT, SCRIPT, UI,
  ANIMATION, VFX, AUDIO, ASSET, MESH, PLAYTEST, VIEW, DESIGN, MONETIZE, UIKIT,
].map(injectStudioTarget);

export const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

/** Enum of actions for a tool (used by the translator and tests). */
export function actionsOf(toolName) {
  const t = TOOLS.find((x) => x.name === toolName);
  return t ? t.inputSchema.properties.action.enum : [];
}
