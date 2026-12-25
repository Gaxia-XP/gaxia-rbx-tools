/**
 * server/lib/broker/play-route.mjs
 * During a play test Studio runs extra copies of the plugin: one in the test's
 * server and one in its client (or one in a solo test). Each polls with its own
 * studio id, and since plugin 8.4 with x-studio-side (play_server, play_client,
 * play_solo) and x-studio-parent (the Edit window's studio id). Commands that
 * only work inside the test go to the right copy on their own, so callers
 * never name a play window. Shared by the local broker and the cloud relay.
 */

// command -> the side of the test it runs on
export const PLAY_SIDE = Object.freeze({
  get_player_info: "server",
  humanoid_move: "server",
  give_tool: "server",
  fire_remote: "server",
  profile_play_mode: "server",
  virtual_input: "client",
  capture_viewport: "client",
  // the game's log is the test's own; with no test (or no copy) the Edit window's is read
  get_console_output: "server",
});

// Commands that only exist in a test: without a play copy they fail here
// instead of reaching the Edit window.
export const PLAY_REQUIRED = new Set(["virtual_input"]);

// Client commands the test's server copy can pass on to its client copy (a
// play client can't reach the broker over HTTP, so it often has no copy of its own).
export const VIA_SERVER = new Set(["virtual_input"]);

// Commands the Edit window can answer too: they go to the test's copy only while the
// Edit window reports a test, and that copy gets TEST_LOG_WAIT_MS to take one and as
// long to answer. A copy whose test just ended still counts as live for a while and
// never answers; one in a running test can take several seconds between polls.
export const WHILE_PLAYING = new Set(["get_console_output"]);
export const TEST_LOG_WAIT_MS = 8_000;

/** Whether the Edit window does it instead when the test's copy fails. Clearing the Edit window's log wouldn't clear the test's. */
export const editFallback = (type, payload) => type === "capture_viewport" || (WHILE_PLAYING.has(type) && payload?.clear !== true);

/**
 * Whether `edit` ({ id, place, playing }) has a test, or had one moments ago: it says so, or a live
 * copy (as in pickPlayCopy) is its own. Its report can be a whole long-poll old, so right after the
 * user presses Play only the copy shows the test.
 */
export const testAround = (edit, copies) =>
  edit.playing || copies.some((c) => (c.parent ? c.parent === edit.id : (c.place ?? 0) === (edit.place ?? 0)));

/** The Edit window's answer to a WHILE_PLAYING command with a test around, saying whose log it is. */
export const asEditLog = (r) => (r && !r.error ? {
  ...r,
  note: "This is the Edit window's log, not a test's: the test's server gave no log (it may still be starting, be busy, or have just ended). While the test runs, try again.",
} : r);

export const NO_PLAY_COPY =
  "needs a running play test: start one with playtest start (and click once in the game view after Studio opens), then try again";

const SIDES = new Set(["play_server", "play_client", "play_solo"]);

/** The x-studio-side header value, or "" (an Edit window, or an older plugin). */
export function sideFrom(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return SIDES.has(s) ? s : "";
}

export const isPlaySide = (side) => SIDES.has(side);

const fits = (copySide, want) => copySide === "play_solo" || copySide === `play_${want}`;

/**
 * The play copy of `edit` for `want` ("server" | "client"), or null.
 *  edit:   { id, place, playing }
 *  copies: [{ id, side, parent, place, seenAt }] - live play copies only
 * A copy that names `edit` as its parent wins (newest first). A copy with no
 * parent (a test the user started from Studio's buttons before the copy learned
 * its parent, or an older plugin) is used only while `edit` reports a test, and
 * only when exactly one such copy of the same place fits. `whilePlaying` holds a
 * linked copy to the same report (WHILE_PLAYING).
 */
export function pickPlayCopy(edit, copies, want, whilePlaying = false) {
  if (!edit || (want !== "server" && want !== "client")) return null;
  if (whilePlaying && !edit.playing) return null;
  const ok = copies.filter((c) => c && c.id !== edit.id && fits(c.side, want));
  const linked = ok.filter((c) => c.parent === edit.id).sort((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0));
  if (linked.length) return linked[0].id;
  if (!edit.playing) return null;
  const loose = ok.filter((c) => !c.parent && (c.place ?? 0) === (edit.place ?? 0));
  return loose.length === 1 ? loose[0].id : null;
}
