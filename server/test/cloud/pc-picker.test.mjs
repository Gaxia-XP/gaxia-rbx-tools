// Which PC a cloud call runs on (server/cloud/pc-picker.mjs), with a fake relay and fake
// companion sessions. The whole way through /mcp is in test/companion/companion-session.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPcPicker, withPc } from "../../cloud/pc-picker.mjs";
import { companionTools } from "../../cloud/companion-session.mjs";

/** An account with PCs, all on unless in `off`. */
function account(names, { off = [] } = {}) {
  const state = { devices: names.map((name) => ({ id: `id-${name}`, name })), off: new Set(off.map((name) => `id-${name}`)), opened: [], closed: [], ran: [], answer: null };
  const picker = createPcPicker({
    companions: async () => [...state.devices],
    relay: { online: (id) => (state.off.has(id) ? null : { version: "9.0.0" }) },
    openSession(device) {
      state.opened.push(device.name);
      return {
        async callTool({ params }) {
          state.ran.push([device.name, params.arguments]);
          return state.answer?.(device) ?? { content: [{ type: "text", text: JSON.stringify({ ran: params.name }) }] };
        },
        close: () => state.closed.push(device.name),
      };
    },
  });
  const call = async (args) => {
    const picked = await picker.pick({ params: { name: "studio", arguments: args } });
    if (!picked) return null;
    const result = await picked.run({});
    return { on: picked.pc?.name ?? null, isError: result.isError === true, ...JSON.parse(result.content[0].text) };
  };
  return {
    state, picker, call,
    status: (pc) => call({ action: "status", ...(pc !== undefined && { pc }) }),
    drop: (name) => { state.devices.splice(state.devices.findIndex((d) => d.name === name), 1); },
    turnOff: (name) => { state.off.add(`id-${name}`); },
  };
}
const ON = [{ name: "Home", online: true }, { name: "Notebook", online: true }];

test("one PC: no `pc` needed, also while it is off; its own name is fine", async () => {
  const a = account(["Home"], { off: ["Home"] });
  for (const pc of [undefined, null, "", "Home", " home "]) assert.equal((await a.status(pc)).on, "Home", String(pc));
  assert.deepEqual(a.state.opened, ["Home"]);
  assert.deepEqual(a.state.ran[4], ["Home", { action: "status" }], "the PC's own tools don't know `pc`");
});

test("several PCs: a call without `pc` runs nothing and says what to do", async () => {
  const a = account(["Home", "Notebook"]);
  for (const pc of [undefined, null, ""]) {
    const answer = await a.status(pc);
    assert.deepEqual([answer.code, answer.isError, answer.pcs], ["PC_NOT_CHOSEN", true, ON]);
    assert.match(answer.error, /nothing ran\. If this chat ran something before, name the PC it ran on, and ask the user when you don't know which that was\. If it ran nothing yet, ask the user which\..*same `pc`.*subagents/);
  }
  assert.deepEqual([a.state.opened, a.state.ran], [[], []]);
});

test("only one of several is on: named, but still nothing runs without `pc`", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home"] });
  const answer = await a.status();
  assert.equal(answer.code, "PC_NOT_CHOSEN");
  assert.match(answer.error, /nothing ran\. If this chat ran something before, name the PC it ran on, and ask the user when you don't know which that was\. If it ran nothing yet, use "Notebook", the only one that is on, and tell the user\./);
  assert.deepEqual(a.state.ran, []);
});

test("chats that share one MCP session each stay on the PC they name", async () => {
  const a = account(["Home", "Notebook"]);
  const answers = await Promise.all(["Home", "notebook", "HOME ", "Notebook"].map((pc) => a.status(pc)));
  assert.deepEqual(answers.map(({ on }) => on), ["Home", "Notebook", "Home", "Notebook"]);
  assert.deepEqual(a.state.opened, ["Home", "Notebook"], "one session on each PC");
  a.picker.close();
  assert.deepEqual(a.state.closed, ["Home", "Notebook"]);
});

test("a PC that was unpaired is refused, whatever is left", async () => {
  const a = account(["Home", "Notebook"]);
  await a.status("Home");
  a.drop("Home");
  const oneLeft = await a.status("Home");
  assert.deepEqual([oneLeft.code, oneLeft.isError, oneLeft.pcs], ["PC_UNKNOWN", true, [ON[1]]]);
  assert.match(oneLeft.error, /"Home"; nothing ran\..*stop and ask the user/);
  assert.deepEqual(a.state.closed, ["Home"]);
  a.drop("Notebook");
  assert.equal((await a.status("Home")).code, "PC_UNKNOWN", "not on to a directly paired Studio");
  assert.equal(await a.status(), null, "a call that names none goes there, as before");
  assert.equal(a.state.ran.length, 1);
});

test("a `pc` that is no name is refused", async () => {
  const a = account(["Home", "2"]);
  for (const pc of ["Office", {}, ["Home"], true]) assert.equal((await a.status(pc)).code, "PC_UNKNOWN", JSON.stringify(pc));
  assert.equal((await a.status(2)).on, "2", "a client may send a name of digits as a number");
});

test("two names that JavaScript folds to one: each call goes to the PC it spells out", async () => {
  const a = account(["ΟΔΟΣ", "οδος"]);
  assert.equal((await a.status("οδος")).on, "οδος");
  assert.equal((await a.status("ΟΔΟΣ")).on, "ΟΔΟΣ");
  assert.equal((await a.status("Οδος")).code, "PC_UNKNOWN", "either could be meant");
});

test("names from before the server tidied spaces are told apart", async () => {
  const a = account(["My  PC", "My PC"]);
  assert.equal((await a.status("my pc")).on, "My PC");
  assert.equal((await a.status("my  pc")).on, "My  PC");
});

test("a pick says whether the account has a companion, a refused one too", async () => {
  const a = account(["Home"]);
  const picked = (args) => a.picker.pick({ params: { name: "studio", arguments: args } });
  assert.equal((await picked({ action: "status" })).companion, true);
  a.drop("Home");
  assert.equal((await picked({ action: "status", pc: "Home" })).companion, false);
});

test("pcs lists them, with or without `pc`", async () => {
  const a = account(["Home", "Notebook"], { off: ["Home"] });
  for (const args of [{ action: "pcs" }, { action: "pcs", pc: "Office" }]) {
    assert.deepEqual((await a.call(args)).pcs, [{ name: "Home", online: false }, { name: "Notebook", online: true, version: "9.0.0" }]);
  }
  assert.deepEqual(a.state.opened, []);
  assert.equal(await account([]).call({ action: "pcs" }), null);
});

test("its PC is off: the answer names the others that are on", async () => {
  const a = account(["Home", "Notebook"]);
  a.turnOff("Home");
  a.state.answer = ({ name }) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: `${name} is off.`, code: "COMPANION_OFFLINE" }) }] });
  const answer = await a.status("Home");
  assert.deepEqual([answer.on, answer.code], ["Home", "COMPANION_OFFLINE"]);
  assert.equal(answer.error, 'Home is off. "Notebook" is on: ask the user before this chat goes on there.');
  a.turnOff("Notebook");
  assert.equal((await a.status("Home")).error, "Home is off.");

  const busy = account(["Home", "Notebook"]); // the relay's answer for a full queue has that code too
  busy.state.answer = a.state.answer;
  assert.equal((await busy.status("Home")).error, "Home is off.", "it is on: no reason to move");
});

test("a call that waited while the MCP session ended leaves no open session", async () => {
  const a = account(["Home"]);
  const picking = a.picker.pick({ params: { name: "studio", arguments: { action: "status" } } });
  a.picker.close();
  await picking;
  assert.deepEqual([a.state.opened, a.state.closed], [["Home"], ["Home"]]);
});

test("a call without arguments", async () => {
  const picked = await account(["Home"]).picker.pick({ params: { name: "studio" } });
  assert.equal(picked.pc.name, "Home");
});

test("every tool of a companion takes `pc`, and none had one of its own", () => {
  for (const { name, inputSchema } of companionTools) assert.ok(!("pc" in inputSchema.properties), name);
  for (const { name, inputSchema } of withPc(companionTools)) {
    assert.equal(inputSchema.properties.pc.type, "string", name);
    assert.ok(!inputSchema.required?.includes("pc"), name);
  }
});
