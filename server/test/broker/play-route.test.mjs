// Play-window routing: commands that only work inside a play test go to the
// test's server or client copy of the plugin, never to a window the caller names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickPlayCopy, sideFrom, isPlaySide, PLAY_SIDE, PLAY_REQUIRED, WHILE_PLAYING, readsNow } from "../../lib/broker/play-route.mjs";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { createCommandQueue } from "../../lib/broker/http-bridge.mjs";

const edit = { id: "E1", place: 5, playing: true };

test("sideFrom keeps only play sides", () => {
  assert.equal(sideFrom("Play_Client"), "play_client");
  assert.equal(sideFrom("edit"), "");
  assert.equal(sideFrom(undefined), "");
  assert.ok(isPlaySide("play_solo") && !isPlaySide("edit"));
  assert.equal(PLAY_SIDE.virtual_input, "client");
  assert.ok(PLAY_REQUIRED.has("virtual_input") && !PLAY_REQUIRED.has("capture_viewport"));
  assert.ok(WHILE_PLAYING.has("get_console_output") && !WHILE_PLAYING.has("get_player_info"));
  // the console of a running test is its server's; with no test the Edit window's is read
  assert.equal(PLAY_SIDE.get_console_output, "server");
  assert.ok(!PLAY_REQUIRED.has("get_console_output"));
});

test("a copy linked to the edit window wins, newest first, on the right side", () => {
  const copies = [
    { id: "S1", side: "play_server", parent: "E1", place: 5, seenAt: 1 },
    { id: "C1", side: "play_client", parent: "E1", place: 5, seenAt: 1 },
    { id: "C2", side: "play_client", parent: "E1", place: 5, seenAt: 9 },
    { id: "C3", side: "play_client", parent: "OTHER", place: 5, seenAt: 20 },
  ];
  assert.equal(pickPlayCopy(edit, copies, "client"), "C2");
  assert.equal(pickPlayCopy(edit, copies, "server"), "S1");
  // a linked copy counts even while the edit window hasn't reported play yet
  assert.equal(pickPlayCopy({ ...edit, playing: false }, copies, "client"), "C2");
});

test("the console goes to the test's copy only while the edit window reports a test", () => {
  const copies = [{ id: "S1", side: "play_server", parent: "E1", place: 5, seenAt: 1 }];
  assert.equal(pickPlayCopy(edit, copies, "server", true), "S1");
  // just stopped: the copy is still listed as live, but nothing answers there
  assert.equal(pickPlayCopy({ ...edit, playing: false }, copies, "server", true), null);
});

test("a copy reads its queue now when a poll waits there, or one came a moment ago", () => {
  const queue = createCommandQueue();
  assert.equal(readsNow(queue, 50_000, 60_000), false);
  assert.equal(readsNow(queue, 59_500, 60_000), true);
  queue.waiters.push(() => true);
  assert.equal(readsNow(queue, 50_000, 60_000), true);
  queue.deliverOrQueue({ id: "1" });
  assert.equal(queue.waiters.length, 0);
  assert.equal(readsNow(queue, 50_000, 60_000), true, "busy with the command it just took");
});

test("a solo copy serves both sides", () => {
  const copies = [{ id: "P", side: "play_solo", parent: "E1", place: 5, seenAt: 1 }];
  assert.equal(pickPlayCopy(edit, copies, "client"), "P");
  assert.equal(pickPlayCopy(edit, copies, "server"), "P");
});

test("an unlinked copy is used only while playing, and only when it is the one", () => {
  const one = [{ id: "C", side: "play_client", parent: null, place: 5 }];
  assert.equal(pickPlayCopy(edit, one, "client"), "C");
  assert.equal(pickPlayCopy({ ...edit, playing: false }, one, "client"), null);
  assert.equal(pickPlayCopy(edit, [{ ...one[0], place: 6 }], "client"), null, "another place");
  assert.equal(pickPlayCopy(edit, [...one, { id: "D", side: "play_client", parent: null, place: 5 }], "client"), null, "two fit");
  assert.equal(pickPlayCopy(edit, one, "nope"), null);
});

test("registry: play copies are found for their edit window and kept off the studio list", () => {
  let t = 1000;
  const reg = createRegistry({ now: () => t });
  reg.upsertStudio({ studioId: "AAAAAAAA-1", label: "Place", placeId: 7, side: "" }, t);
  reg.upsertStudio({ studioId: "BBBBBBBB-1", label: "Place", placeId: 7, side: "play_client", parentId: "AAAAAAAA-1" }, t);
  reg.upsertStudio({ studioId: "CCCCCCCC-1", label: "Place", placeId: 7, side: "play_server", parentId: "AAAAAAAA-1" }, t);
  assert.equal(reg.playCopyOf("AAAAAAAA-1", "client", t), "BBBBBBBB-1");
  assert.equal(reg.playCopyOf("AAAAAAAA-1", "server", t), "CCCCCCCC-1");
  assert.equal(reg.playCopyOf("BBBBBBBB-1", "client", t), null, "a copy has no copy");
  // the console: only a copy that still reads its queue, while the edit window reports a test
  assert.equal(reg.playCopyOf("AAAAAAAA-1", "server", t, () => true), null, "no test reported");
  reg.reconcilePlay("AAAAAAAA-1", "1", t);
  assert.equal(reg.playCopyOf("AAAAAAAA-1", "server", t, () => true), "CCCCCCCC-1");
  assert.equal(reg.playCopyOf("AAAAAAAA-1", "server", t, () => false), null, "the test ended: nothing reads there");
});

test("cloud relay: with no client copy, input goes through the test's server copy", async () => {
  const { createRelay } = await import("../../cloud/relay.mjs");
  let t = 1000;
  const relay = createRelay({ store: {}, now: () => t, log: () => {} });
  const win = (id, side, parent) => ({
    key: `d1/${id}`, studioId: id, deviceId: "d1", userId: "u1", label: "", placeId: 0, play: false,
    playCopy: side !== "", side, parent, firstSeenAt: 1000, lastPollAt: 1000,
    queue: createCommandQueue(), ctrl: createCommandQueue(),
  });
  relay.windows.set("d1/e1", win("e1", "", null));
  assert.equal(relay.routeKey("d1/e1", "virtual_input").code, "NO_PLAY_TEST");
  relay.windows.set("d1/s1", win("s1", "play_server", "e1"));
  assert.deepEqual(relay.routeKey("d1/e1", "virtual_input"), { key: "d1/s1", play: "server" });
  // a screenshot still stays on the edit window when the test has no client copy
  assert.deepEqual(relay.routeKey("d1/e1", "capture_viewport"), { key: "d1/e1" });
  relay.windows.set("d1/c1", win("c1", "play_client", "e1"));
  assert.deepEqual(relay.routeKey("d1/e1", "virtual_input"), { key: "d1/c1", play: "client" });
  assert.deepEqual(relay.routeKey("d1/e1", "get_console_output"), { key: "d1/e1" }, "no test reported: the Edit window's log");
  relay.windows.get("d1/e1").play = true;
  assert.deepEqual(relay.routeKey("d1/e1", "get_console_output"), { key: "d1/s1", play: "server" });
  t = 5000;
  assert.deepEqual(relay.routeKey("d1/e1", "get_console_output"), { key: "d1/e1" }, "the test ended: nothing reads the copy's queue");
  relay.windows.get("d1/s1").queue.waiters.push(() => true);
  assert.deepEqual(relay.routeKey("d1/e1", "get_console_output"), { key: "d1/s1", play: "server" });
  relay.submitControl("d1/e1", "__stop_play", {}, 1);
  assert.deepEqual(relay.routeKey("d1/e1", "get_console_output"), { key: "d1/e1" }, "just stopped");
  assert.deepEqual(relay.listWindows("u1")[0].play_copies.map((c) => c.side).sort(), ["play_client", "play_server"]);
});
