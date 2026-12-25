---
name: reference-design
description: "Create visual references from a brief, images, or video frames. Use for concept art, model sheets, multi-view turnarounds and reference-only requests for props, vehicles, characters, architecture or environments (เจนรูปเรฟ, ทำภาพรอบตัว, ขอแบบก่อนปั้น)."
---

# Reference design

Start with the requested deliverable. A concept or reference-only request ends with images and a brief. It needs no place edit, Blender session or Studio connection. For UI choices use the dedicated `mocking-up-game-ui` workflow.

1. Identify what the user has already settled. Keep an approved design. If they ask to derive more angles, preserve that design's identity. Assign each source a role such as shape, palette, materials or pose. For clips use [frame selection](references/video-reference.md).
2. Choose [concept art](references/concept-art.md) to decide a look or composition, or [turnarounds](references/turnaround.md) to define the same asset across views. Pick the fewest views that resolve the ambiguity.
3. Use the host's image tools or the plugin's design board. For the board, inspect `design list`, use `design show` to see saved images and `design fetch` for authorized sources. Follow the user's provider choice. In this plugin `design generate` sends saved board images in `references` to Flow (first when the user set it up, one image), Codex (at most 5), agy (at most 3) or Gemini. The OpenAI board route uses text only. Do not silently discard a required image or send private inputs to another provider. If generation is unavailable or at its limit, tell the user the cause and the options first ([orchestrator, Design images](../orchestrator/SKILL.md#design-images)); a subagent reports them. Existing images, a labeled sketch via `design sketch` or a prompt are stand-ins. Say what was actually generated.
4. Inspect the result at full size and thumbnail size. Reject accidental redesigns, cropped tips, inconsistent counts or unreadable silhouettes. Correct the failed view or record the uncertainty. Keep source images, concepts and later model renders distinct.
5. Show the design with its source roles, palette, key proportions and unresolved choices. Record the user's choice and scope in the brief. If they asked to see it first, stop here. On a build request follow the [design gate](../orchestrator/SKILL.md#design-gate), reusing prior approvals. Pass the approved board names or file paths and intended viewing distance to [modeling](../modeling/SKILL.md).
