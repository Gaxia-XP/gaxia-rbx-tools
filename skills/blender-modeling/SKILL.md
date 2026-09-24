---
name: blender-modeling
description: Router skill for Blender work through the Roblox MCP Blender bridge — modeling, texturing, rigging, and animation rules for Roblox-ready meshes. Use before any Blender task, especially as the blender-builder agent.
---

# Blender Modeling — Router Skill

**Purpose:** Guide Blender work (the `blender-builder` agent or the main session) through modeling, texturing, rigging, and animation.

**When to use:** Read this BEFORE starting any Blender task. It points to 4 domain-specific references.

---

## How This Skill Works

This is a **router skill**. It doesn't contain the rules itself; it tells you which reference to read for your task.

Each reference follows the same structure:
1. **Core Rules** (3–5 rules)
2. **Before/After Examples**
3. **Red Flags** (the points where things break)
4. **Tools Mapping** (the relevant Blender MCP tools)

---

## Domain References

### 1. Modeling Essentials
**File:** `references/blender-modeling-essentials.md`

**Use for:**
- Topology (quads, n-gons, poles)
- Box modeling workflow
- Modifiers (Boolean, Array, Mirror, Subdivide, Bevel)
- Quality checks before export

**Tools:** `blender_create_primitive`, `blender_boolean`, `blender_array`, `blender_mirror`, `blender_subdivide`, `blender_bevel`, `blender_execute_python`

---

### 2. Texturing
**File:** `references/blender-texturing.md`

**Use for:**
- UV unwrapping
- Smart UV vs manual seams
- PBR material workflow (base color, roughness, metallic)
- Texture resolution budget

**Tools:** `blender_set_material`, `blender_execute_python` (UV operations)

---

### 3. Rigging
**File:** `references/blender-rigging.md`

**Use for:**
- Armature placement
- Weight painting
- IK vs FK chains
- Bone constraints

**Tools:** `blender_execute_python` (armature/bone operations)

---

### 4. Animation
**File:** `references/blender-animation.md`

**Use for:**
- Keyframe fundamentals
- Animation curves and easing
- Constraints (Track To, Copy Location, etc.)
- Timeline management

**Tools:** `blender_execute_python` (keyframe/constraint operations)

---

## Workflow

**Before starting any Blender task:**

1. **Identify the domain(s)** the task touches (modeling / texturing / rigging / animation).
2. **Read the reference(s)** for every domain involved.
3. **Apply the rules** from those references while you work.
4. **Check the red flags** before and after every step.

**During work:**
- Hit an edge case → go back and re-read the reference.
- Not sure → ask the user before continuing.

**Before export:**
- Run the quality checklist in `blender-modeling-essentials.md`.
- Make sure no red flags are still open.

---

## Progressive Disclosure

**First time:** Read all 4 references to get the full picture.

**Later tasks:** Read only the references relevant to the task.

**Re-read:** Whenever you hit a problem a reference might answer.
