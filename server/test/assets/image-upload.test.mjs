import { test } from "node:test";
import assert from "node:assert/strict";
import { NOT_CONFIGURED, openUploader } from "../../lib/assets/image-upload.mjs";
import { fakeRoblox } from "../helpers/fake-roblox.mjs";

const USER = { creator_type: "Enum.CreatorType.User", creator_id: 8 };
const group = (id) => ({ creator_type: "Enum.CreatorType.Group", creator_id: id });
const FILE = { filePath: "Coin.png", displayName: "Hud Coin", bytes: Buffer.from("png") };
/** A Studio with this place open; `image` is what it says of a decal. */
const studio = (place, image = { image_id: 77 }) => async (command) => ({ plugin_info: place, resolve_image_id: image })[command];

test("the open place's group owns an upload; any other place's is the configured creator's, as with no Studio", async (t) => {
  const roblox = await fakeRoblox(t);
  for (const [send, owner, creator] of [
    [studio(group(55)), { type: "Group", id: "55" }, { groupId: "55" }],
    [studio(USER), { type: "User", id: "7" }, { userId: "7" }],
    [null, { type: "User", id: "7" }, { userId: "7" }],
  ]) {
    const uploader = await openUploader({ configured: roblox.creds, send });
    assert.deepEqual(uploader.owner, owner);
    const n = roblox.uploads.length + 1;
    assert.deepEqual(await uploader.upload(FILE), { assetId: `90${n}`, assetType: "Decal", owner });
    assert.deepEqual(roblox.uploads.at(-1), { name: "Hud Coin", creator });
  }
});

test("no key, and a Studio that doesn't say whose place it has open: a problem, and nothing is uploaded", async (t) => {
  const roblox = await fakeRoblox(t);
  assert.deepEqual(await openUploader({ configured: null, send: () => assert.fail("nothing to ask") }), { problem: { error: NOT_CONFIGURED } });
  const said = async (place) => (await openUploader({ configured: roblox.creds, send: studio(place) })).problem;
  assert.match((await said({})).error, /^Nothing was uploaded: the Studio plugin is too old/);
  const busy = await said({ error: "busy", code: "TIMEOUT" });
  assert.deepEqual([busy.error, busy.code], ["Nothing was uploaded: Studio didn't say who owns the open place (busy).", "TIMEOUT"]);
  assert.deepEqual(roblox.uploads, []);
});

test("the operation's id is given before it is polled, and can be asked for again", async (t) => {
  const roblox = await fakeRoblox(t, { poll: () => "waiting" });
  const uploader = await openUploader({ configured: roblox.creds, send: null });
  const started = [];
  await assert.rejects(uploader.upload(FILE, (operation) => started.push([operation, roblox.polls.length])), (error) => /op1 not done after 2 polls/.test(error.message) && !error.failed);
  assert.deepEqual(started, [["op1", 0]]);
  roblox.answers.poll = () => undefined;
  assert.deepEqual(await uploader.resume("op1"), { assetId: "901" });
  roblox.answers.poll = () => "failed";
  await assert.rejects(uploader.resume("op1"), (error) => /^operation failed: .*moderated/.test(error.message) && error.failed === true);
  assert.equal(roblox.uploads.length, 1);
});

test("a key that may not create for the place's group: the error says so, for an upload and for its poll", async (t) => {
  const roblox = await fakeRoblox(t, { upload: () => 403, poll: () => 404 });
  const uploader = await openUploader({ configured: roblox.creds, send: studio(group(66)) });
  await assert.rejects(uploader.upload(FILE), /upload failed: HTTP 403 .*belongs to group 66.*must be allowed to create assets/);
  await assert.rejects(uploader.resume("op1"), /HTTP 404.*belongs to group 66/);
  const own = await openUploader({ configured: roblox.creds, send: null });
  await assert.rejects(own.upload(FILE), (error) => /HTTP 403/.test(error.message) && !/group/.test(error.message));
});

test("a decal's image id, or why there is none", async (t) => {
  const { creds } = await fakeRoblox(t);
  const idOf = async (image) => (await openUploader({ configured: creds, send: studio(USER, image) })).imageOf("901");
  assert.deepEqual(await idOf({ ok: true, image_id: 77 }), { image: "77" });
  assert.deepEqual(await idOf({ error: "command timed out", message: "Studio is closed" }), { error: "command timed out", message: "Studio is closed" });
  const none = { error: "Studio gave no image id" };
  assert.deepEqual([await idOf(null), await idOf({}), await (await openUploader({ configured: creds, send: null })).imageOf("901")], [none, none, none]);
});
