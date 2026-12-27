/**
 * server/lib/assets/agy-image.mjs
 * Images from the Antigravity CLI (agy). They count toward the user's Google plan, so
 * there is no API key and no bill per image.
 *
 * agy is an agent, and a prompt or a reference from the web can carry instructions for
 * it. So each run gets an empty folder of its own and settings of its own: no commands,
 * web pages or MCP servers, and strict mode, where a tool that needs a yes ends the run
 * because nobody can answer. That covers reading any file, even in its own folder and with
 * an allow rule (agy 1.6.4); the image tool still takes the references. agy's default mode
 * is no choice here: it reads files anywhere and can search the web.
 * The user's own agy rules and hooks still load.
 * It stays on the plan: no AI credits, no key, and neither a setting nor a variable that
 * would make it use a Google Cloud project.
 */
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { inOwnFolder, newestImage, runCli, withoutSecrets } from "./image-cli.mjs";

const PRINT_TIMEOUT = "5m";       // an image takes about 40 seconds
const TIMEOUT_MS = 5.5 * 60_000;  // for one that doesn't stop by itself
const LOGIN_TIMEOUT_MS = 20_000;
const MAX_REFERENCES = 3;         // the image tool's own limit
const CONVERSATION_ID = /^[0-9a-f-]{36}$/i;
const GOOGLE_SETTING = /^(AGY|ANTIGRAVITY|GEMINI|GOOGLE|CLOUDSDK)_/i;

const SETTINGS = {
  agentMode: "", toolPermission: "strict", allowNonWorkspaceAccess: false, useG1Credits: false, modelProvider: "", gcp: {},
  permissions: { deny: ["command(*)", "execute_url(*)", "read_url(*)", "mcp(*)"] },
};

// An agy that doesn't know a flag says so first and prints its whole usage after it.
const whyFrom = (stderr) => /flag provided but not defined.*/.exec(stderr)?.[0] || stderr.trim().slice(-400) || "it gave no reason";

const userHome = (env) => env.USERPROFILE || env.HOME || homedir();

/** How to start agy: {exe, args}, or null when it isn't installed. */
export function findAgy(env = process.env, platform = process.platform) {
  const name = platform === "win32" ? "agy.exe" : "agy";
  // A program that a desktop app starts may have a PATH without the folder of agy's installer.
  const installed = platform !== "win32" ? [join(userHome(env), ".local", "bin")] : env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "agy", "bin")] : [];
  const dirs = [...(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean), ...installed, join(userHome(env), ".gemini", "bin")];
  const exe = dirs.map((d) => join(d, name)).find((f) => existsSync(f));
  return exe ? { exe, args: [] } : null;
}

/**
 * Makes one image and returns its bytes; throws an Error that says why it can't.
 * `references`: [{bytes, ext}]. deps (tests): env, agy, agyTimeoutMs.
 */
export async function agyImage({ prompt, shape, references = [] }, deps = {}) {
  const from = deps.env || process.env;
  const agy = deps.agy !== undefined ? deps.agy : findAgy(from);
  if (!agy) throw new Error("the Antigravity CLI (agy) wasn't found on this computer");
  if (references.length > MAX_REFERENCES || references.some((r) => !/^\.(png|jpg|webp)$/.test(r.ext))) throw new Error(`agy takes at most ${MAX_REFERENCES} references (PNG, JPEG or WebP)`);
  const env = Object.fromEntries(Object.entries(withoutSecrets(from)).filter(([name]) => !GOOGLE_SETTING.test(name)));
  env.AGY_CLI_DISABLE_AUTO_UPDATE = "true"; // else a run can leave agy's updater behind
  return inOwnFolder("gaxia-agy-", async (cwd) => {
    // Without a sign-in agy would open one in the browser. What it prints names the account, so it isn't repeated.
    const login = await runCli("agy", agy, ["login", "--status"], { env, cwd, timeoutMs: deps.agyTimeoutMs ?? LOGIN_TIMEOUT_MS });
    if (login.late) throw new Error(login.late);
    if (login.code === 1) throw new Error(`agy is not signed in: the user runs \`agy login\` in a terminal (agy is at ${agy.exe}, if it isn't in PATH)`);
    if (login.code !== 0) throw new Error(`agy couldn't check its sign-in: ${whyFrom(login.stderr)}`);
    if (!/\(Google OAuth\)/i.test(login.stdout)) throw new Error("agy isn't signed in with a Google plan, so an image could be billed per use");
    const settings = join(cwd, "settings.json");
    writeFileSync(settings, JSON.stringify(SETTINGS));
    const files = references.map((r, i) => {
      const file = join(cwd, `reference-${i + 1}${r.ext}`);
      writeFileSync(file, r.bytes);
      return file;
    });
    const input = [
      "Use your image generation tool to make exactly one picture, in one attempt, without checking it or making another version. Don't run commands and don't ask questions: nobody can answer here. If you can't make it, say why in one sentence.",
      `Shape: ${shape}.`,
      files.length ? `Give the image tool these reference images by path, without opening them yourself (reading files is refused here):\n${files.join("\n")}` : "",
      `The picture:\n${prompt}`,
    ].filter(Boolean).join("\n\n");
    const args = ["--settings", settings, "--no-server", "--disable-slash-commands", "--print-timeout", PRINT_TIMEOUT, "--output-format", "json", "-p", input];
    const { stdout, stderr, late } = await runCli("agy", agy, args, { env, cwd, timeoutMs: deps.agyTimeoutMs ?? TIMEOUT_MS });
    if (late) throw new Error(late);
    let result = {};
    try { result = JSON.parse(stdout); } catch { /* stderr says why */ }
    // agy saves every image in a folder named after the conversation.
    const id = result.conversation_id;
    const bytes = CONVERSATION_ID.test(id || "") ? newestImage(join(userHome(from), ".gemini", "antigravity-cli", "brain", id)) : null;
    // agy's own words about a refused tool advise switching the permissions off.
    const refused = /headless mode cannot prompt for/.test(stderr);
    if (!bytes) throw new Error(`agy made no image: ${(result.error || result.response)?.slice(0, 400).trim() || (refused && "it wanted a permission that it doesn't get here") || whyFrom(stderr)}`);
    return bytes;
  });
}
