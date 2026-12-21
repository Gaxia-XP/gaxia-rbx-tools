# The Studio panel as a floating island, in Gaxia Crew's look

Approved by the owner on 2026-12-20: option B of the mockup shown in the session.

**Why.** The dock panel is gray, small and dense. The owner wants it as good-looking as Gaxia Crew's plugin.

**Goals.** Crew's look (Night print in the dark, Paper in the light) and its island: a pill over the viewport that opens
a panel. Everything the dock panel did still works: state and reason, Pause/Resume, sessions, activity, errors to copy.

**Not in scope.** The Blender add-on's panel (Blender draws it), a theme switch, changes to the broker or the tools, leases across the two servers.

**Approaches.** A: the same dock panel, restyled (never covers the viewport, smallest change). B: a floating island
(closest to Crew; covers a part of the viewport; new layout code). The owner picked B.

## Design

- The island is a ScreenGui in CoreGui, Edit mode only: 300 x 48, logo, state dot, one line, chevron. A press opens or
  closes the panel; a drag moves the island, and the spot is kept in the plugin's settings. The panel opens below an
  island in the viewport's upper half and above one in its lower half. It starts closed.
- Unmoved, it sits at the top centre, or under Gaxia Crew's island when that plugin is there too.
- The toolbar button shows or hides the island (kept in the settings); its icon still shows the state.
- The panel is 340 wide: a head (logo, name, Pause/Resume) that stays, and a scrolling part with the connections card, NOW
  (the running command), SESSIONS and ACTIVITY.
- SESSIONS shows only the sessions connected to this window; the others are folded behind "Show N other sessions" (the
  owner, 2026-12-20).
- NOW always shows, idle or not: commands come and go several times a second, and a card that came and went with them
  would make the panel jump.
- Colors follow Studio's theme. Pink is for action and progress only. Motion respects Studio's reduced motion.
- The logo and the dot screen are drawn in code (EditableImage), so nothing is uploaded.
- The plugin hides the island while it takes a screenshot through CaptureService.
- One UI, and nothing to switch (the owner, 2026-12-20): the plugin polls the local server and the paired cloud server
  at the same time. The connections card has a row for each; pairing with the cloud opens inside the card. The cloud
  server's web pages take the same colors.
- The two servers don't know of each other, so the plugin runs one command at a time. One that can't get its turn within
  half its time is answered `STUDIO_BUSY` and not run. While both are connected every command runs as a session of a
  shared Studio, so undo steps back only over the caller's own steps. Leases stay the local broker's.

Colors, fonts and motion come from Gaxia Crew's `plugin/src/Panel.luau` and `plugin/PLUGIN-LOOK.md`.
