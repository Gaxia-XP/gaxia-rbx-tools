/**
 * server/lib/assets/image-cli.mjs
 * What the image programs on the user's computer have in common (flow-image.mjs,
 * codex-image.mjs, agy-image.mjs): how one is run, in a folder of its own and without
 * the user's keys.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SECRET = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^OPENAI_|^ROBLOX_|^BLENDER_MCP_/i;

export const withoutSecrets = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET.test(name)));

/**
 * Runs {exe, args} without a shell: {code, stdout, stderr}. One that hangs is stopped, and `late`
 * says so; one that can't start is an Error.
 */
export function runCli(name, program, args, { env, cwd, input = "", timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(program.exe, [...program.args, ...args], { env, cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      // npm's Codex launcher takes the program down with it: it passes the signal on, or on Windows its job ends.
      child.kill();
      resolve({ stdout, stderr, late: `${name} gave no answer in ${Math.round(timeoutMs / 1000)} s` });
    }, timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`${name} didn't start: ${e.message}`)); });
    if (!child.stdout) return; // out of file handles: "error" follows
    child.stdout.setEncoding("utf8").on("data", (d) => { stdout += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { stderr = (stderr + d).slice(-20_000); });
    child.stdin.on("error", () => {}); // it ended before reading: "close" tells
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.stdin.end(input);
  });
}

/** Gives `fn` a new empty folder and removes it afterwards. */
export async function inOwnFolder(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    // A process that was just stopped can hold the folder for a moment.
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system cleans its temp folder */ }
  }
}

/** The bytes of the newest image in a folder, or null. */
export function newestImage(dir) {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /\.(png|gif|jpe?g|webp)$/i.test(f)).map((f) => join(dir, f));
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files.length ? readFileSync(files[0]) : null;
}
