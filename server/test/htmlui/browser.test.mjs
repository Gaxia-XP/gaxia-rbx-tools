import { test } from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { readPage } from "../../lib/htmlui/read.mjs";
import { pageWith, skip } from "./page.mjs";

// The deadline is long, because the other test files' browsers can keep every core busy.
const SIZE = { width: 844, height: 390, deadline: 60_000 };
// Longer than the wait for a free browser slot, which it counts too.
const limits = { skip, timeout: 240_000 };

/** withBrowser for one test. The browser is closed too when the test runs out of time. */
const browserFor = (t, fn) => withBrowser((browser) => Promise.race([
  fn(browser),
  new Promise((_, stop) => t.signal.addEventListener("abort", () => stop(new Error("the test ran out of time")))),
]));

test("alert() on load doesn't stop the reading", limits, (t) => browserFor(t, async (browser) => {
  const page = await browser.newPage(SIZE);
  const s = await readPage(page, pageWith('<div data-ui="A">x</div><script>alert("hi")</script>'), "phone");
  assert.deepEqual([s.nodes.map((node) => node.ui), s.errors], [["A"], ["the page opened an alert: take it off"]]);
}));

test("dialogs are kept apart from what the console says, each kind named once", limits, (t) => browserFor(t, async (browser) => {
  const page = await browser.newPage(SIZE);
  const file = pageWith('<div data-ui="A">x</div><script>alert(1); alert(2); confirm("sure?"); throw new Error("oops")</script>');
  await page.goto(pathToFileURL(file).href);
  assert.deepEqual(page.errors, ["the page opened an alert: take it off", "the page opened a confirm: take it off"]);
  assert.match(page.console.join("\n"), /oops/);
  await page.goto("about:blank");
  assert.deepEqual([page.errors, page.console], [[], []]);
}));

test("a page that never finishes loading is an error in 20 s", limits, async (t) => {
  const server = createServer(() => {}).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await browserFor(t, async (browser) => {
      const page = await browser.newPage({ ...SIZE, deadline: 1000 });
      const file = pageWith(`<img data-ui="A" src="http://127.0.0.1:${server.address().port}/a.png">`);
      await assert.rejects(readPage(page, file, "phone"), { message: "the page didn't answer in 1 s" });
      await assert.rejects(page.eval("new Promise(() => {})"), { message: "the page didn't answer in 1 s" });
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("every command to a page stuck in an endless script rejects", limits, (t) => browserFor(t, async (browser) => {
  const page = await browser.newPage({ ...SIZE, deadline: 1000 });
  const late = { message: "the page didn't answer in 1 s", late: true };
  await assert.rejects(page.eval("while (true);"), late);
  await assert.rejects(page.zoom(2), late);
  await assert.rejects(page.resize(100, 100), late);
  await assert.rejects(page.send("Page.captureScreenshot"), late);
}));

test("a call after the browser died rejects", limits, (t) => browserFor(t, async (browser) => {
  const page = await browser.newPage(SIZE);
  // SIGKILL: on Linux, Chrome closes in order after SIGTERM and still answers for a moment.
  process.kill(browser.pid, "SIGKILL");
  // The first may still be on its way when the connection ends. The page's own deadline would say something else.
  await assert.rejects(page.eval("1"), /the browser went away/);
  // The others come after it and wait for nothing: not even for the next turn of the event loop.
  const atOnce = (call) => Promise.race([call, new Promise((_, late) => { setImmediate(late, new Error("it waited")); })]);
  await assert.rejects(atOnce(page.eval("1")), /the browser went away/);
  await assert.rejects(atOnce(page.send("Page.captureScreenshot")), /the browser went away/);
}));

/** A temp folder of the test's own, so that its slots and profiles aren't those of the other converts on this PC. */
function ownTemp(t) {
  const folder = mkdtempSync(join(tmpdir(), "htmlui-temp-"));
  const before = ["TEMP", "TMP", "TMPDIR"].map((name) => [name, process.env[name]]);
  for (const [name] of before) process.env[name] = folder;
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {} // on a busy PC, Chrome's helper processes can still have it
  });
  return folder;
}

/** What withBrowser has in that folder. Chrome puts files of its own there too. */
const ours = (temp) => readdirSync(temp).filter((name) => name.startsWith("gaxia-chrome-")).sort();

/** Whether that process runs. */
function lives(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** `start` in the place of the browser's start. */
function startedBy(t, start) {
  const { spawn } = childProcess;
  const { CHROME } = process.env;
  t.after(() => {
    childProcess.spawn = spawn;
    syncBuiltinESMExports();
    if (CHROME === undefined) delete process.env.CHROME;
    else process.env.CHROME = CHROME;
  });
  // A file that is there, on a machine with no browser too.
  process.env.CHROME = process.execPath;
  childProcess.spawn = (exe, args, options) => start(spawn, options);
  syncBuiltinESMExports();
}

test("a browser that can't be started gives its slot and its profile back", { timeout: 20_000 }, async (t) => {
  const temp = ownTemp(t);
  startedBy(t, () => {
    throw new Error("spawn EINVAL");
  });
  // More often than there are slots.
  for (let k = 0; k < 4; k += 1) await assert.rejects(withBrowser(() => assert.fail("no browser runs"), { slotMs: 1000 }), { message: "spawn EINVAL" });
  assert.deepEqual(readdirSync(temp), []);
});

test("a browser that starts and says no DevTools address is an error with what it said, and is stopped", { timeout: 20_000 }, async (t) => {
  const temp = ownTemp(t);
  let child;
  startedBy(t, (spawn, options) => (child = spawn(process.execPath, ["-e", 'console.error("remote debugging is disallowed"); setInterval(() => {}, 1000)'], options)));
  await assert.rejects(withBrowser(() => assert.fail("no browser runs"), { startMs: 1500 }), ({ message }) => {
    assert.ok(message.startsWith(`the browser wasn't ready in 1.5 s: ${process.execPath}`), message);
    assert.match(message, /remote debugging is disallowed/);
    return true;
  });
  assert.deepEqual([child.signalCode !== null || child.exitCode !== null, readdirSync(temp)], [true, []]);
});

/** For what a browser that ignores SIGTERM does: on Windows every kill ends a process at once. */
const ignoresTerm = { skip: process.platform === "win32" && "Windows has no SIGTERM to ignore", timeout: 20_000 };
const STUBBORN = 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);';

test("a browser that ignores SIGTERM is stopped before its profile goes", ignoresTerm, async (t) => {
  const temp = ownTemp(t);
  let child;
  startedBy(t, (spawn, options) => (child = spawn(process.execPath, ["-e", `${STUBBORN} console.error("I stay")`], options)));
  t.after(() => child.kill("SIGKILL"));
  await assert.rejects(withBrowser(() => assert.fail("no browser runs"), { startMs: 1500 }), /I stay/);
  assert.deepEqual([child.signalCode, readdirSync(temp)], ["SIGKILL", []]);
});

test("a browser that ignores SIGTERM goes with its profile when the server's process ends in the middle", ignoresTerm, async (t) => {
  const temp = ownTemp(t);
  const [browser, note] = [join(temp, "browser"), join(temp, "pid")];
  writeFileSync(browser, `#!${process.execPath}\n${STUBBORN} const fs = require("node:fs"); fs.writeFileSync(${JSON.stringify(`${note}.new`)}, String(process.pid)); fs.renameSync(${JSON.stringify(`${note}.new`)}, ${JSON.stringify(note)});`, { mode: 0o755 });
  const server = childProcess.spawn(process.execPath, ["--input-type=module", "-e", `
    import { withBrowser } from ${JSON.stringify(new URL("../../lib/htmlui/browser.mjs", import.meta.url).href)};
    process.stdin.once("data", () => process.exit(0));
    withBrowser(() => {});`], { stdio: ["pipe", "ignore", "inherit"], env: { ...process.env, CHROME: browser } });
  t.after(() => server.kill());
  for (let k = 0; k < 100 && !existsSync(note); k += 1) await sleep(100);
  const pid = Number(readFileSync(note, "utf8"));
  // Of 0 a kill would end this process and its whole group.
  assert.ok(pid > 0);
  t.after(() => lives(pid) && process.kill(pid, "SIGKILL"));
  assert.equal(ours(temp).length, 2, "a slot and a profile");
  server.stdin.write("x");
  await once(server, "exit");
  assert.deepEqual(ours(temp), []);
  for (let k = 0; k < 20 && lives(pid); k += 1) await sleep(100);
  assert.equal(lives(pid), false);
});

test("with every slot taken it stops after a while, and says which processes have them", { timeout: 20_000 }, async (t) => {
  const temp = ownTemp(t);
  startedBy(t, () => assert.fail("there is no slot for it"));
  for (let slot = 0; slot < 3; slot += 1) writeFileSync(join(temp, `gaxia-chrome-slot-${slot}.lock`), String(process.ppid));
  await assert.rejects(withBrowser(() => {}, { slotMs: 600 }), ({ message }) => {
    assert.match(message, /^no browser was free in 0\.6 s: 3 may run at once on this PC/);
    assert.ok(message.includes(`process ${process.ppid}`) && message.includes(temp), message);
    return true;
  });
});

test("a browser that doesn't open a page is an error in 20 s too", limits, (t) => browserFor(t, async (browser) => {
  const { send } = WebSocket.prototype;
  t.after(() => (WebSocket.prototype.send = send));
  WebSocket.prototype.send = function (text) {
    if (!text.includes("Target.createTarget")) send.call(this, text);
  };
  await assert.rejects(browser.newPage({ ...SIZE, deadline: 500 }), { message: "the page didn't answer in 0.5 s" });
}));

test("a page can't put a file in the Downloads folder", limits, async (t) => {
  const { WebSocket: Socket } = globalThis;
  t.after(() => (globalThis.WebSocket = Socket));
  const sent = [];
  let ended;
  const end = new Promise((resolve) => (ended = resolve));
  globalThis.WebSocket = class extends Socket {
    constructor(url) {
      super(url);
      this.addEventListener("message", ({ data }) => {
        const { method, params } = JSON.parse(data);
        if (method === "Page.downloadProgress" && params.state !== "inProgress") ended(params.state);
      });
    }
    send(text) {
      sent.push(JSON.parse(text));
      super.send(text);
    }
  };
  await browserFor(t, async (browser) => {
    const page = await browser.newPage(SIZE);
    // First, as without it the click below writes into the real folder.
    assert.deepEqual(sent.find(({ method }) => method === "Browser.setDownloadBehavior")?.params, { behavior: "deny" });
    await page.goto(pathToFileURL(pageWith('<a data-ui="A" download="gaxia-test-probe.txt" href="data:text/plain,x">x</a>')).href);
    await page.eval('document.querySelector("a").click()');
    assert.equal(await end, "canceled");
  });
});

test("profiles that were left behind go after a day; a newer one, a slot and other folders stay", limits, async (t) => {
  const temp = ownTemp(t);
  const wasMade = (name, hours) => {
    mkdirSync(join(temp, name));
    writeFileSync(join(temp, name, "x"), "x");
    utimesSync(join(temp, name), Date.now() / 1000 - hours * 3600, Date.now() / 1000 - hours * 3600);
  };
  wasMade("gaxia-chrome-Old123", 25);
  wasMade("gaxia-chrome-New123", 23);
  wasMade("gaxia-chrome-mine-of-a-user", 25);
  await browserFor(t, async () => {});
  assert.deepEqual(ours(temp), ["gaxia-chrome-New123", "gaxia-chrome-mine-of-a-user"]);
});

// Not its profile: on a busy PC, Chrome's helper processes can hold it for longer than an ending process waits. The browser above has none.
test("the browser and its slot go when the server's process ends in the middle", limits, async (t) => {
  const temp = ownTemp(t);
  const server = childProcess.spawn(process.execPath, ["--input-type=module", "-e", `
    import { withBrowser } from ${JSON.stringify(new URL("../../lib/htmlui/browser.mjs", import.meta.url).href)};
    withBrowser(async ({ pid, newPage }) => {
      await newPage(${JSON.stringify(SIZE)});
      console.log(pid);
      process.stdin.once("data", () => process.exit(0));
      await new Promise(() => {});
    });`], { stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => server.kill());
  const pid = Number(await once(server.stdout, "data"));
  assert.equal(ours(temp).length, 2, "a slot and a profile");
  server.stdin.write("x");
  await once(server, "exit");
  assert.deepEqual(ours(temp).filter((name) => name.includes("slot")), []);
  for (let k = 0; k < 20 && lives(pid); k += 1) await sleep(100);
  assert.equal(lives(pid), false);
});
