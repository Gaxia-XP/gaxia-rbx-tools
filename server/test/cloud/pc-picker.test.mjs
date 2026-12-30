// Which PC a cloud chat works on (server/cloud/pc-picker.mjs), with a fake relay and fake
// companion sessions. The whole way through /mcp is in test/companion/companion-session.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPcPicker } from "../../cloud/pc-picker.mjs";

/** An account with PCs, all on unless in `off`. */
function account(names, { off = [], settling = false } = {}) {
  const devices = names.map((name) => ({ id: `id-${name}`, name }));
  const state = { devices, off: new Set(off.map((name) => `id-${name}`)), settling, opened: [], closed: [], ran: [], answer: null };
  const picker = createPcPicker({
    companions: async () => [...state.devices],
    relay: { online: (id) => (state.off.has(id) ? null : { version: "9.0.0" }) },
    settling: () => state.settling,
    openSession(device) {
      state.opened.push(device.name);
      return {
        async callTool(req) {
          state.ran.push(device.name);
          return state.answer?.(device) ?? { content: [{ type: "text", text: JSON.stringify({ ran: req.params.name }) }] };
        },
        close: () => state.closed.push(device.name),
      };
    },
  });
  const call = async (name, args) => {
    const { pc, run } = await picker.pick({ params: { name, arguments: args } });
    const result = await run({});
    const texts = result.content.map((block) => block.text);
    return { pc: pc?.name ?? null, isError: result.isError === true, ...JSON.parse(texts[0]), said: texts[1] };
  };
  return {
    state, picker,
    status: () => call("studio", { action: "status" }),
    pcs: () => call("studio", { action: "pcs" }),
    use: (pc) => call("studio", { action: "use_pc", pc }),
    add: (name) => state.devices.push({ id: `id-${name}-${state.devices.length}`, name }),
    drop: (name) => { state.devices.splice(state.devices.findIndex((d) => d.name === name), 1); },
    turn: (name, on) => { state.off[on ? "delete" : "add"](state.devices.find((d) => d.name === name).id); },
  };
}

test("no companion: nothing to pick, the call isn't taken", async () => {
  const { picker } = account([]);
  assert.equal(await picker.pick({ params: { name: "studio", arguments: { action: "use_pc", pc: "A" } } }), null);
  assert.equal(await picker.any(), false);
});

test("one PC: used without a word, also while it is off", async () => {
  const a = account(["Home"], { off: ["Home"], settling: true });
  assert.deepEqual([(await a.status()).pc, (await a.status()).said], ["Home", undefined]);
  a.turn("Home", true);
  assert.equal((await a.status()).said, undefined);
  assert.deepEqual(a.state.opened, ["Home"]);
});

test("one of several is on: used, and the first result says so once", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home"] });
  const first = await a.status();
  assert.equal(first.pc, "Notebook");
  assert.match(first.said, /"Notebook".*only one of the 2 paired PCs that is on.*worked on another PC before, stop and tell the user/s);
  assert.equal((await a.status()).said, undefined);
});

test("several are on: nothing runs until the chat picks, then everything runs there", async () => {
  const a = account(["Home", "Notebook"]);
  const refused = await a.status();
  assert.equal(refused.code, "PC_NOT_CHOSEN");
  assert.equal(refused.isError, true);
  assert.match(refused.error, /nothing ran.*ask the user which.*"use_pc"/s);
  assert.deepEqual(refused.pcs, [{ name: "Home", online: true }, { name: "Notebook", online: true }]);
  assert.deepEqual([a.state.opened, a.state.ran], [[], []]);

  const used = await a.use(" notebook ");
  assert.deepEqual([used.ok, used.pc, used.online, used.isError], [true, "Notebook", true, false]);
  assert.equal((await a.status()).pc, "Notebook");
  assert.deepEqual(a.state.ran, ["Notebook"]);
});

test("pcs lists them, says which one the chat uses, and picks nothing", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home"] });
  assert.deepEqual((await a.pcs()).pcs, [{ name: "Home", online: false, current: false }, { name: "Notebook", online: true, version: "9.0.0", current: false }]);
  await a.use("Home");
  assert.deepEqual((await a.pcs()).pcs.map((pc) => pc.current), [true, false]);
  assert.deepEqual(a.state.ran, []);
});

test("a name that isn't there changes nothing", async () => {
  const a = account(["Home", "Notebook"]);
  await a.use("Home");
  for (const pc of ["Office", "", undefined, null, {}]) {
    const answer = await a.use(pc);
    assert.equal(answer.code, "PC_UNKNOWN");
    assert.deepEqual(answer.pcs.map(({ name }) => name), ["Home", "Notebook"]);
  }
  assert.equal((await a.status()).pc, "Home");
});

test("a chat stays on its PC while that is off, and hears which others are on", async () => {
  const a = account(["Home", "Notebook"]);
  await a.use("Home");
  a.turn("Home", false);
  a.state.answer = ({ name }) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: `${name} is off.`, code: "COMPANION_OFFLINE" }) }] });
  const answer = await a.status();
  assert.equal(answer.pc, "Home");
  assert.equal(answer.code, "COMPANION_OFFLINE");
  assert.equal(answer.error, 'Home is off. "Notebook" is on: ask the user before you move this chat there with studio use_pc.');
  a.turn("Notebook", false);
  assert.equal((await a.status()).error, "Home is off.");
});

test("a PC that is off can be picked: calls then fail there, never on the one before", async () => {
  const a = account(["Home", "Notebook"], { off: ["Notebook"] });
  await a.status();
  const used = await a.use("Notebook");
  assert.deepEqual([used.ok, used.online], [true, false]);
  assert.match(used.note, /Turn it on/);
  assert.equal((await a.status()).pc, "Notebook");
});

test("a second PC that comes later doesn't move the chat; one never reached does", async () => {
  const a = account(["Home"]);
  await a.status();
  a.add("Notebook");
  assert.deepEqual([(await a.status()).pc, (await a.status()).said], ["Home", undefined]);

  const b = account(["Home"], { off: ["Home"] });
  await b.status();
  b.add("Notebook");
  assert.equal((await b.status()).pc, "Notebook", "nothing ever ran on Home");
});

test("all of several are off", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home", "Notebook"] });
  const answer = await a.status();
  assert.equal(answer.code, "COMPANION_OFFLINE");
  assert.match(answer.error, /"Home", "Notebook"/);
  a.turn("Home", true);
  assert.equal((await a.status()).pc, "Home");
});

test("just after the cloud started, one PC that is on may only be the first to be heard", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home"], settling: true });
  assert.equal((await a.status()).code, "PC_NOT_CHOSEN");
  a.state.settling = false;
  assert.equal((await a.status()).pc, "Notebook");
});

test("its PC is unpaired: the chat never goes on to another by itself", async () => {
  const a = account(["Home", "Notebook"]);
  await a.use("Home");
  await a.status();
  a.drop("Home");
  const answer = await a.status();
  assert.equal(answer.code, "PC_NOT_CHOSEN");
  assert.match(answer.error, /"Home".*isn't paired any more/);
  assert.deepEqual(a.state.closed, ["Home"]);
  assert.equal((await a.use("Notebook")).ok, true);
  assert.equal((await a.status()).pc, "Notebook");
});

test("its PC is paired again under the same name: the chat goes on there", async () => {
  const a = account(["Home", "Notebook"]);
  await a.use("Home");
  await a.status();
  a.drop("Home");
  a.add("HOME");
  assert.equal((await a.status()).pc, "HOME");
  assert.deepEqual(a.state.closed, ["Home"], "the old pairing's session ended");
});

test("moving to another PC and back keeps both sessions; the end closes them all", async () => {
  const a = account(["Home", "Notebook"]);
  for (const name of ["Home", "Notebook", "Home"]) { await a.use(name); await a.status(); }
  assert.deepEqual(a.state.opened, ["Home", "Notebook"]);
  assert.deepEqual(a.state.closed, []);
  a.picker.close();
  assert.deepEqual(a.state.closed, ["Home", "Notebook"]);
});

test("a call that waited for its PC while the chat ended leaves no open session", async () => {
  const a = account(["Home"]);
  const picking = a.picker.pick({ params: { name: "studio", arguments: { action: "status" } } });
  a.picker.close();
  await picking;
  assert.deepEqual([a.state.opened, a.state.closed], [["Home"], ["Home"]]);
});

test("a slow lookup can't undo a later choice", async () => {
  const a = account(["Home", "Notebook"]);
  const answers = await Promise.all([a.use("Home"), a.status(), a.use("Notebook"), a.status()]);
  assert.deepEqual(answers.map(({ pc }) => pc), ["Home", "Home", "Notebook", "Notebook"]);
});
