/**
 * server/lib/headless-test.mjs
 * `script test`: runs Luau in a separate Roblox Studio started from the command
 * line (`--task RunScript --quitAfterExecution`), in Edit mode, then reads what
 * it printed. The user's open Studio windows are not touched.
 *
 * What Studio does (checked on Studio 0.751, Windows):
 * - `--outputFile` must end in `.log`; any other name writes nothing (Studio
 *   only logs "Output file must have a .log extension"). The file holds the
 *   Output window's text: the script echoed after "> ", then everything printed,
 *   other plugins' lines included, with no level marks.
 * - Studio waits for the script's yields (task.wait) before it quits. An error
 *   the script doesn't catch is not written anywhere, so the harness catches it.
 * - Redirecting Studio's stdout kept it from quitting, so stdio is ignored.
 * - User plugins load into that Studio too, about a second after the script
 *   starts. The harness sets the DataModel attribute HEADLESS_ATTR, which keeps
 *   the Gaxia RBX Tools plugin there off the server.
 *
 * The harness puts the caller's code on its own first line, so error line
 * numbers ("RunScript:12") match the caller's code. print/warn are wrapped to
 * write one marked line per output line; the marker is built at run time, so
 * Studio's echo of the source never contains it.
 */
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { randomBytes } from "node:crypto";

export const HEADLESS_ATTR = "GaxiaRbxToolsHeadless";
export const TEST_TIMEOUT = { def: 120, min: 10, max: 600 };
const OUTPUT_CAP = 400; // lines
const LINE_CAP = 2000; // chars
const OTHER_CAP = 40; // other Output lines while the script ran

/** The Luau that runs `code` and reports through marked lines. */
export function buildHarness(code, id) {
  const head =
    `local __gxM="GX".."T${id}|";local __gxP=print;` +
    `local function __gxE(k,...)local p=table.pack(...);local t=table.create(p.n);for i=1,p.n do t[i]=tostring(p[i]) end;` +
    `for l in string.gmatch(table.concat(t," ").."\\n","(.-)\\n") do __gxP(__gxM..k.."|"..l) end end;` +
    `local print=function(...)__gxE("o",...)end;local warn=function(...)__gxE("w",...)end;` +
    `pcall(function()game:SetAttribute("${HEADLESS_ATTR}",true)end);__gxP(__gxM.."b|");` +
    `local function __gxMain(...) `;
  const tail =
    `\nend;local __gxOk,__gxRes=xpcall(__gxMain,function(m)return debug.traceback(tostring(m),2)end);` +
    `local __gxH=game:GetService("HttpService");local __gxR={ok=__gxOk};` +
    `if __gxOk then if __gxRes~=nil then local ok,j=pcall(__gxH.JSONEncode,__gxH,{v=__gxRes});if ok then __gxR.value=j else __gxR.text=tostring(__gxRes) end end ` +
    `else __gxR.error=tostring(__gxRes) end;` +
    `local okR,js=pcall(__gxH.JSONEncode,__gxH,__gxR);__gxP(__gxM.."r|"..(if okR then js else '{"ok":false,"error":"the result could not be encoded"}'))`;
  return head + String(code).replace(/\r\n?/g, "\n") + tail;
}

const clip = (s) => (s.length > LINE_CAP ? s.slice(0, LINE_CAP) + "…" : s);

/**
 * Reads the output file. `sourceLines` is the harness's line count, to skip
 * Studio's echo of it. Returns {started, finished, passed, output, error,
 * return_value, other, compile}.
 */
export function parseOutput(text, id, sourceLines) {
  const marker = `GXT${id}|`;
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const output = [];
  const other = [];
  const compile = [];
  let started = false;
  let result = null;
  let echoLeft = 0;
  let truncated = 0;
  for (const line of lines) {
    if (echoLeft > 0) { echoLeft--; continue; }
    if (line.startsWith("> ") && !started) { echoLeft = Math.max(0, sourceLines - 1); continue; }
    if (line.startsWith(marker)) {
      const rest = line.slice(marker.length);
      const kind = rest.slice(0, 1);
      const body = rest.slice(2);
      if (kind === "b") started = true;
      else if (kind === "r") { try { result = JSON.parse(body); } catch { result = { ok: false, error: `unreadable result: ${clip(body)}` }; } }
      else if (kind === "o" || kind === "w") {
        if (output.length < OUTPUT_CAP) output.push(kind === "w" ? { warn: clip(body) } : clip(body));
        else truncated++;
      }
      continue;
    }
    if (!line.trim()) continue;
    if (!started && /RunScript:\d+/.test(line)) compile.push(clip(line));
    else if (started && !result && other.length < OTHER_CAP && !line.startsWith("[Gaxia RBX Tools]")) other.push(clip(line));
  }
  const out = { started, finished: result !== null, passed: result?.ok === true, output };
  if (truncated) out.output_truncated = truncated;
  if (result && result.ok === false) out.error = result.error;
  if (result && "value" in result) {
    try { out.return_value = JSON.parse(result.value).v; } catch { out.return_value = result.value; }
  } else if (result && "text" in result) out.return_value = result.text;
  if (other.length) out.other_output = other;
  if (compile.length) out.compile = compile;
  return out;
}

/** The newest Studio executable: ROBLOX_STUDIO_PATH, else the install folder. */
export function findStudio({ env = process.env, platform = process.platform, fs = { existsSync, readdirSync, statSync } } = {}) {
  if (env.ROBLOX_STUDIO_PATH) return fs.existsSync(env.ROBLOX_STUDIO_PATH) ? env.ROBLOX_STUDIO_PATH : null;
  if (platform === "darwin") {
    const mac = "/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio";
    return fs.existsSync(mac) ? mac : null;
  }
  if (platform !== "win32" || !env.LOCALAPPDATA) return null;
  const root = join(env.LOCALAPPDATA, "Roblox", "Versions");
  let best = null;
  let bestTime = -1;
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) {
    const exe = join(root, d, "RobloxStudioBeta.exe");
    if (!fs.existsSync(exe)) continue;
    const t = fs.statSync(exe).mtimeMs;
    if (t > bestTime) { best = exe; bestTime = t; }
  }
  return best;
}

/** Checks `script test` args; returns an error string or null. */
export function testArgError(a) {
  const hasCode = typeof a.code === "string" && a.code.trim() !== "";
  const hasFile = typeof a.file === "string" && a.file.trim() !== "";
  if (hasCode === hasFile) return "pass `code` (Luau) or `file` (an absolute path to a .lua/.luau file), not both";
  if (hasFile && (!isAbsolute(a.file) || !/\.luau?$/i.test(a.file))) return "`file` must be an absolute path to a .lua or .luau file";
  if (a.place !== undefined && (typeof a.place !== "string" || !isAbsolute(a.place) || !/\.rbxlx?$/i.test(a.place))) {
    return "`place` must be an absolute path to a .rbxl or .rbxlx file";
  }
  if (a.timeout !== undefined && (typeof a.timeout !== "number" || !Number.isFinite(a.timeout) || a.timeout < TEST_TIMEOUT.min || a.timeout > TEST_TIMEOUT.max)) {
    return `\`timeout\` is seconds, ${TEST_TIMEOUT.min}-${TEST_TIMEOUT.max}`;
  }
  return null;
}

function killTree(child, platform, spawn) {
  if (platform === "win32") {
    try { spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch { /* already gone */ }
  } else {
    try { child.kill("SIGKILL"); } catch { /* already gone */ }
  }
}

/**
 * script test {code|file, place?, timeout?}. deps (tests): env, platform,
 * spawn, studio (exe path), tmp (folder), now, id.
 */
export async function runHeadlessTest(a, deps = {}) {
  const bad = testArgError(a);
  if (bad) return { error: `script test: ${bad}` };
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const spawn = deps.spawn ?? nodeSpawn;
  const now = deps.now ?? (() => Date.now());
  const exe = deps.studio ?? findStudio({ env, platform });
  if (!exe) {
    return {
      error: "script test: Roblox Studio wasn't found on this computer",
      code: "STUDIO_NOT_FOUND",
      hint: "It runs Studio from the command line on the computer that runs this server. Install Studio, or set ROBLOX_STUDIO_PATH to its executable.",
    };
  }
  if (a.place !== undefined && !existsSync(a.place)) return { error: `script test: place file not found: ${a.place}` };
  let code = a.code;
  if (a.file !== undefined) {
    try { code = readFileSync(a.file, "utf8"); } catch (e) { return { error: `script test: can't read ${a.file}: ${e.message}` }; }
  }
  const id = deps.id ?? randomBytes(4).toString("hex");
  const dir = deps.tmp ?? mkdtempSync(join(tmpdir(), "gaxia-rbx-test-"));
  const scriptPath = join(dir, "test.luau");
  const outPath = join(dir, "output.log");
  const harness = buildHarness(code, id);
  try {
    writeFileSync(scriptPath, harness, "utf8");
    const args = ["--task", "RunScript", "--runScriptFile", scriptPath, "--outputFile", outPath, "--quitAfterExecution"];
    if (a.place !== undefined) args.push("--localPlaceFile", a.place);
    const timeoutMs = (a.timeout ?? TEST_TIMEOUT.def) * 1000;
    const started = now();
    const exit = await new Promise((resolve) => {
      let child;
      try {
        child = spawn(exe, args, { stdio: "ignore", windowsHide: true });
      } catch (e) {
        resolve({ spawnError: e.message });
        return;
      }
      const timer = setTimeout(() => { killTree(child, platform, spawn); resolve({ timedOut: true }); }, timeoutMs);
      child.on("error", (e) => { clearTimeout(timer); resolve({ spawnError: e.message }); });
      child.on("exit", (codeOut) => { clearTimeout(timer); resolve({ code: codeOut }); });
    });
    const seconds = Math.round((now() - started) / 100) / 10;
    if (exit.spawnError) return { error: `script test: couldn't start Studio (${exe}): ${exit.spawnError}` };
    let text = "";
    try { text = readFileSync(outPath, "utf8"); } catch { /* none written */ }
    const parsed = parseOutput(text, id, harness.split("\n").length);
    const out = { ok: true, passed: parsed.passed, seconds, place: a.place ?? "default Baseplate", ...parsed };
    delete out.started;
    delete out.finished;
    if (exit.timedOut) {
      out.passed = false;
      out.error = out.error ?? `Studio didn't finish within ${timeoutMs / 1000} s and was closed. Code that never stops yielding keeps it open; raise \`timeout\` for slow tests.`;
    } else if (!parsed.started) {
      out.error = parsed.compile?.length ? "the code didn't compile; see `compile`" : "the script didn't start (no output from it). Check `place` opens in Studio, then try again.";
    } else if (!parsed.finished) {
      out.error = out.error ?? "Studio quit before the script finished.";
    }
    return out;
  } finally {
    if (!deps.tmp) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
}
