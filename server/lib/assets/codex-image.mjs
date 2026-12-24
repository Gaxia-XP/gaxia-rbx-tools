/**
 * server/lib/assets/codex-image.mjs
 * Images from the Codex CLI's built-in image tool. They count toward the user's
 * ChatGPT plan, so there is no API key and no bill per image.
 *
 * Codex is an agent, and a prompt or a reference from the web can carry instructions
 * for it. So each run gets as little as it needs: an empty folder of its own, a
 * read-only sandbox, no way to run commands, and none of the user's config.toml, MCP
 * servers, hooks, command rules or ChatGPT connectors (mail, drive, …). Only the
 * user's AGENTS.md and skills still load.
 * API keys and tokens are left out of its environment, which also keeps it on the
 * plan: with CODEX_API_KEY set it would bill that key instead.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const TIMEOUT_MS = 5 * 60_000;   // an image takes about a minute
const LOGIN_TIMEOUT_MS = 20_000;
const MAX_REFERENCES = 5;        // the image tool's own limit
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^OPENAI_|^ROBLOX_|^BLENDER_MCP_/i;
const THREAD_ID = /^[0-9a-f-]{36}$/i;
const EXEC_ARGS = [
  "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only",
  ...["shell_tool", "apps", "plugins", "remote_plugin", "hooks"].flatMap((f) => ["--disable", f]),
  "--json",
];

/** How to start Codex: {exe, args}, or null when it isn't installed. */
export function findCodex(env = process.env, platform = process.platform) {
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
  if (platform !== "win32") {
    const bin = dirs.map((d) => join(d, "codex")).find((f) => existsSync(f));
    return bin ? { exe: bin, args: [] } : null;
  }
  // A program that the Claude desktop app starts may have a PATH without npm's folder.
  if (env.APPDATA) dirs.push(join(env.APPDATA, "npm"));
  for (const d of dirs) {
    if (existsSync(join(d, "codex.exe"))) return { exe: join(d, "codex.exe"), args: [] };
    // npm and pnpm install a .cmd, which only a shell can start: run the script it names.
    const cmd = join(d, "codex.cmd");
    const named = existsSync(cmd) && /"%(?:~dp0|dp0%)([^"]*codex\.js)"/i.exec(readFileSync(cmd, "utf8"))?.[1];
    const script = named && join(d, ...named.split("\\"));
    if (script && existsSync(script)) return { exe: process.execPath, args: [script] };
  }
  return null;
}

function run(codex, args, { env, cwd, input = "", timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(codex.exe, [...codex.args, ...args], { env, cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      // npm's launcher takes the program down with it: it passes the signal on, or on Windows its job ends.
      child.kill();
      reject(new Error(`Codex gave no answer in ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`Codex didn't start: ${e.message}`)); });
    if (!child.stdout) return; // out of file handles: "error" follows
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d) => { stdout += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { stderr = (stderr + d).slice(-2000); });
    child.stdin.on("error", () => {}); // it ended before reading: "close" tells
    child.on("close", () => { clearTimeout(timer); resolve({ stdout, stderr }); });
    child.stdin.end(input);
  });
}

// The thread's id, and what Codex said about it: the failure, else its last message.
function readEvents(stdout) {
  let thread, failure, message;
  for (const line of stdout.split("\n")) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "thread.started") thread = e.thread_id;
    else if (e.type === "turn.failed") failure = e.error?.message;
    else if (e.type === "item.completed" && e.item?.type === "agent_message") message = e.item.text;
  }
  return { thread, said: failure || message };
}

// Where the ChatGPT sign-in is kept: a file or the system's keyring. The image run
// ignores the user's config, which may name the place, so it has to be told.
async function planSignIn(codex, options) {
  let first;
  for (const store of ["file", "keyring"]) {
    const { stdout, stderr } = await run(codex, ["login", "status", "-c", `cli_auth_credentials_store=${store}`], options);
    const status = `${stdout}\n${stderr}`.trim();
    if (/logged in using chatgpt/i.test(status)) return store;
    first ??= status;
  }
  if (/not logged in/i.test(first)) throw new Error("Codex is not signed in: the user runs `codex login` in a terminal");
  if (/^(logged in using|api key)/im.test(first)) throw new Error("Codex isn't signed in with a ChatGPT plan, so an image could be billed per use");
  throw new Error(`Codex couldn't check its sign-in: ${first.slice(-400) || "it gave no reason"}`);
}

// Codex saves every image under its home folder, by thread: the newest is the result.
function newestImage(env, thread) {
  if (!THREAD_ID.test(thread || "")) return null;
  const dir = join(env.CODEX_HOME || join(homedir(), ".codex"), "generated_images", thread);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /\.(png|gif|jpe?g|webp)$/i.test(f)).map((f) => join(dir, f));
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files.length ? readFileSync(files[0]) : null;
}

/**
 * Makes one image and returns its bytes; throws an Error that says why it can't.
 * `references`: [{bytes, ext}]. deps (tests): env, codex, codexTimeoutMs.
 */
export async function codexImage({ prompt, shape, references = [] }, deps = {}) {
  const from = deps.env || process.env;
  const codex = deps.codex !== undefined ? deps.codex : findCodex(from);
  if (!codex) throw new Error("the Codex CLI wasn't found on this computer (npm install -g @openai/codex, then codex login)");
  if (references.length > MAX_REFERENCES) throw new Error(`Codex takes at most ${MAX_REFERENCES} references`);
  const env = Object.fromEntries(Object.entries(from).filter(([name]) => !SECRET.test(name)));
  const cwd = mkdtempSync(join(tmpdir(), "gaxia-codex-"));
  try {
    const store = await planSignIn(codex, { env, cwd, timeoutMs: LOGIN_TIMEOUT_MS });
    const files = references.map((r, i) => {
      const file = join(cwd, `reference-${i + 1}${r.ext}`);
      writeFileSync(file, r.bytes);
      return file;
    });
    const input = [
      "$imagegen Make exactly one image with the built-in image tool, then stop. Nobody can answer a question here, so don't ask one, whatever AGENTS.md says. If you can't make it, say why in one sentence.",
      `Shape: ${shape}.`,
      files.length ? "The attached images are references for the picture." : "",
      `The picture:\n${prompt}`,
    ].filter(Boolean).join("\n\n");
    const args = ["exec", ...files.flatMap((f) => ["-i", f]), ...EXEC_ARGS, "-c", `cli_auth_credentials_store=${store}`, "-"];
    const { stdout, stderr } = await run(codex, args, { env, cwd, input, timeoutMs: deps.codexTimeoutMs ?? TIMEOUT_MS });
    const { thread, said } = readEvents(stdout);
    const bytes = newestImage(from, thread);
    if (!bytes) throw new Error(`Codex made no image: ${said?.slice(0, 400) || stderr.trim().slice(-400) || "it gave no reason"}`);
    return bytes;
  } finally {
    // A process that was just stopped can hold the folder for a moment.
    try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temp folder */ }
  }
}
