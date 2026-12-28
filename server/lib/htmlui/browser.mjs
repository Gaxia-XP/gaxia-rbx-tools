import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tryLock } from "./lock.mjs";

// Headless Chrome or Edge, driven over the DevTools protocol with Node's own WebSocket, so no browser package is needed.

/** The places skills/mocking-up-game-ui/scripts/render.py looks, in its order. */
const INSTALLED = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

/** The browser to use: the one CHROME names, else an installed one, else null. */
export const findBrowser = () => [process.env.CHROME, ...INSTALLED].find((file) => file && existsSync(file)) ?? null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What `promise` gives, or an error with what `message()` says when that takes longer than `ms`. */
function withDeadline(promise, ms, message) {
  let timer;
  const late = new Promise((_, reject) => (timer = setTimeout(() => reject(Object.assign(new Error(message()), { late: true })), ms)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** How many of these may run at once on this machine, over all sessions: each is a dozen processes. */
const MAX_BROWSERS = 3;

/** How long the browser has to start, and how long a convert waits for a free one: about three ordinary converts. In ms. */
const START_MS = 30_000;
const SLOT_MS = 180_000;

/** Waits for a free slot: a lock file in the temp folder. Returns its release. */
async function takeSlot(ms) {
  const files = Array.from({ length: MAX_BROWSERS }, (_, slot) => join(tmpdir(), `gaxia-chrome-slot-${slot}.lock`));
  const end = Date.now() + ms;
  for (;;) {
    for (const file of files) {
      const release = tryLock(file, { beats: true });
      if (release) return release;
    }
    if (Date.now() >= end) break;
    await sleep(500);
  }
  const holders = files.map((file) => {
    try {
      return `process ${readFileSync(file, "utf8").trim()}`;
    } catch {
      return "one that has just ended";
    }
  });
  throw new Error(`no browser was free in ${ms / 1000} s: ${MAX_BROWSERS} may run at once on this PC, and other converts have them (${[...new Set(holders)].join(", ")}; their files are ${join(tmpdir(), "gaxia-chrome-slot-*.lock")}). Wait until they are done, then try again`);
}

/** How old a profile is that a run left behind, in ms. */
const LEFT_BEHIND = 24 * 3600 * 1000;
/** Removes the profiles of runs that were ended before they could do it. */
function removeOldProfiles() {
  for (const name of readdirSync(tmpdir()).filter((one) => /^gaxia-chrome-[A-Za-z0-9]{6}$/.test(one))) {
    const folder = join(tmpdir(), name);
    try {
      if (Date.now() - statSync(folder).mtimeMs > LEFT_BEHIND) rmSync(folder, { recursive: true, force: true });
    } catch {} // the next start tries again
  }
}

/**
 * Starts the browser, runs `fn(browser)`, and stops the browser, also after an error.
 * `browser.newPage({ width, height, scale, deadline })` opens a page. `startMs` and `slotMs`: how long it waits for the
 * browser to start, and before that for a free one.
 */
export async function withBrowser(fn, { startMs = START_MS, slotMs = SLOT_MS } = {}) {
  if (typeof WebSocket === "undefined") throw new Error(`driving a browser needs Node 22 or newer, and this server runs on ${process.version}: install a newer Node`);
  const exe = findBrowser();
  if (!exe) throw new Error("no Chrome, Chromium or Edge found: install one, or set the CHROME environment variable to its file");
  const release = await takeSlot(slotMs);
  let [profile, child, exited, send] = [null, null, null, null];
  // The server's process can end in the middle, and nothing below runs then.
  const stopNow = () => {
    // SIGKILL here and below: a browser can ignore SIGTERM or take its time over it, and its profile goes now.
    child?.kill("SIGKILL");
    try {
      if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {} // a later start removes it
  };
  process.on("exit", stopNow);
  try {
    removeOldProfiles();
    profile = mkdtempSync(join(tmpdir(), "gaxia-chrome-"));
    // Without --disable-gpu a picture takes about a second beside an open Studio, and 50 ms with it.
    // Without --disable-partial-raster a change is patched into the last picture, with other pixels at the patch's edges.
    const flags = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync", "--hide-scrollbars", "--disable-gpu", "--disable-partial-raster"];
    child = spawn(exe, [...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    exited = new Promise((resolve) => {
      child.on("exit", resolve);
      child.on("error", resolve);
    });
    const connection = await connect(child, exited, exe, startMs);
    send = connection.send;
    // A page's script would write into the user's own folder.
    await withDeadline(send("Browser.setDownloadBehavior", { behavior: "deny" }), startMs, () => notReady(exe, startMs));
    return await fn({ pid: child.pid, newPage: connection.newPage });
  } finally {
    if (child) {
      send?.("Browser.close").catch(() => {});
      await Promise.race([exited, sleep(send ? 5000 : 0)]);
      child.kill("SIGKILL");
      await Promise.race([exited, sleep(5000)]);
    }
    release();
    // Its helper processes let go of the profile a moment later. One that can't be removed stays in the temp folder.
    for (let tries = 0; profile && tries < 25; tries += 1) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(200);
      }
    }
    process.off("exit", stopNow);
  }
}

const notReady = (exe, ms) => `the browser wasn't ready in ${ms / 1000} s: ${exe}`;

async function connect(child, exited, exe, startMs) {
  let said = "";
  const inStartTime = (promise) => withDeadline(promise, startMs, () => `${notReady(exe, startMs)}${said && `, and it said: ${said.trim().slice(-300)}`}`);
  // The browser says where its DevTools endpoint is on its error stream.
  const endpoint = await inStartTime(new Promise((resolve, reject) => {
    child.stderr.on("data", (chunk) => {
      said += chunk;
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(said);
      if (found) resolve(found[1]);
    });
    exited.then(() => reject(new Error(`the browser stopped before it was ready: ${said.slice(-300)}`)));
  }));
  const ws = new WebSocket(endpoint);
  try {
    await inStartTime(new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error("can't reach the browser")), { once: true });
    }));
  } catch (error) {
    // One that opens after all would keep this process alive.
    ws.close();
    throw error;
  }

  let lastId = 0;
  const waiting = new Map();
  const sessions = new Map();
  ws.addEventListener("message", (message) => {
    const msg = JSON.parse(message.data);
    if (msg.id === undefined) return void sessions.get(msg.sessionId)?.(msg.method, msg.params);
    const call = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
    else call.resolve(msg.result);
  });
  ws.addEventListener("close", () => {
    for (const call of waiting.values()) call.reject(new Error(`${call.method}: the browser went away`));
    waiting.clear();
  });
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolve, reject) => {
      // A closed socket drops what it is given without a word, and the answer would be waited for forever.
      if (ws.readyState !== WebSocket.OPEN) throw new Error(`${method}: the browser went away`);
      lastId += 1;
      waiting.set(lastId, { resolve, reject, method });
      ws.send(JSON.stringify({ id: lastId, method, params, sessionId }));
    });

  /**
   * A page `width` x `height` CSS px, drawn at `scale`; each call to it waits `deadline` ms at most. `errors` names the
   * dialogs it opened, `console` what Chrome logs about it: its exceptions and the files that don't load, and `sheets`
   * the urls of the stylesheets among those.
   */
  async function newPage({ width, height, scale = 1, deadline = 20_000 }) {
    const inTime = (promise) => withDeadline(promise, deadline, () => `the page didn't answer in ${deadline / 1000} s`);
    const { targetId } = await inTime(send("Target.createTarget", { url: "about:blank" }));
    const { sessionId } = await inTime(send("Target.attachToTarget", { targetId, flatten: true }));
    const call = (method, params) => inTime(send(method, params, sessionId));
    const page = { errors: [], console: [], sheets: [], send: call };
    let loaded = () => {};
    /** The stylesheets that are loading, by request. */
    const loading = new Map();
    sessions.set(sessionId, (method, params) => {
      if (method === "Page.loadEventFired") loaded();
      else if (method === "Page.javascriptDialogOpening") {
        // The page stands still until its dialog is closed.
        call("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
        const opened = `the page opened ${params.type === "alert" ? "an" : "a"} ${params.type}: take it off`;
        if (!page.errors.includes(opened)) page.errors.push(opened);
      } else if (method === "Runtime.exceptionThrown") page.console.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      else if (method === "Log.entryAdded" && params.entry.level === "error") page.console.push(`${params.entry.text} ${params.entry.url ?? ""}`.trim());
      else if (method === "Network.requestWillBeSent" && params.type === "Stylesheet") loading.set(params.requestId, params.request.url);
      else if ((method === "Network.loadingFailed" || (method === "Network.responseReceived" && params.response.status >= 400)) && loading.has(params.requestId)) {
        page.sheets.push(loading.get(params.requestId));
        loading.delete(params.requestId);
      }
    });
    for (const domain of ["Page", "Runtime", "Log", "Network"]) await call(`${domain}.enable`);

    const metrics = { width, height, deviceScaleFactor: scale, mobile: false };
    const measure = (change) => call("Emulation.setDeviceMetricsOverride", Object.assign(metrics, change));
    page.resize = (w, h) => measure({ width: w, height: h });
    /** Draws the page at `by` device px a CSS px. */
    page.zoom = (by) => measure({ deviceScaleFactor: by });
    await measure({});

    /** Loads a URL and waits for its load event. */
    page.goto = (url) => {
      page.errors.length = 0;
      page.console.length = 0;
      page.sheets.length = 0;
      loading.clear();
      const done = new Promise((resolve) => (loaded = resolve));
      const load = async () => {
        const { errorText } = await call("Page.navigate", { url });
        if (errorText) throw new Error(`${url}: ${errorText}`);
        await done;
      };
      return inTime(load());
    };

    /** The value of an expression in the page; a promise is awaited. */
    page.eval = async (expression) => {
      const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };

    page.close = async () => {
      sessions.delete(sessionId);
      await send("Target.closeTarget", { targetId }).catch(() => {});
    };
    return page;
  }
  return { send, newPage };
}
