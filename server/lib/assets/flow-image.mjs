/**
 * server/lib/assets/flow-image.mjs
 * Images from Google Flow, through a program of the user's own that ROBLOX_MCP_FLOW_CLI
 * names. It is run as
 *   node <it> image --size 1k --ratio 3:2 --count 1 [--ref picture.png] --out <folder> "<prompt>"
 * and leaves the picture in the folder, or prints why it can't and exits with an error code.
 *
 * That program works in a browser window signed in to the user's Google account, so:
 *  - one picture at a time;
 *  - it never gets --yes, its leave to spend Flow credits;
 *  - once Flow refuses ("unusual activity", the daily limit), no session tries it again
 *    for a day: asking on could get the account limited.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inOwnFolder, runCli, withoutSecrets } from "./image-cli.mjs";

const TIMEOUT_MS = 8 * 60_000; // a picture takes 1-3 minutes, and its steps have limits of their own
const PAUSE_MS = 24 * 3_600_000;
const REFUSED = /Flow ปฏิเสธ.*|unusual activity|daily limit/i;
// The program looks for these on Flow's page, which shows the prompt as well.
const MISREAD = /unusual activity|daily limit|กิจกรรม(?:ที่)?ผิดปกติ|ขีดจำกัดรายวัน|ครบโควต้า|\d+\s*(?:credits?|เครดิต)|เครดิต\s*\d+/i;

// What it printed, without colours and the line naming its screenshot, which goes with the folder.
const tidy = (printed) => printed.replace(/\u001b\[\d*m/g, "").split("\n").filter((l) => !l.startsWith("ภาพหน้าจอ")).join(" ").replace(/\s+/g, " ").trim();

// One for the whole computer: a refusal is about the Google account, whatever the board.
const markFile = (env) => join(env.LOCALAPPDATA || join(homedir(), ".local", "share"), "Roblox-MCP", "flow-refused.txt");

function stopWhilePaused(mark) {
  if (!existsSync(mark)) return;
  const until = statSync(mark).mtimeMs + PAUSE_MS;
  if (Date.now() < until) throw new Error(`Flow refused (${readFileSync(mark, "utf8")}). Leave Flow alone, in the browser too, until ${new Date(until).toLocaleString("sv")}`);
}

async function make({ script, prompt, ratio, references }, { env = process.env, flowTimeoutMs = TIMEOUT_MS }) {
  const mark = markFile(env);
  stopWhilePaused(mark);
  return inOwnFolder("gaxia-flow-", async (cwd) => {
    const out = join(cwd, "out");
    mkdirSync(out);
    const ref = references.map((r) => join(cwd, `reference${r.ext}`));
    if (ref.length) writeFileSync(ref[0], references[0].bytes);
    // The prompt goes last, so one that looks like an option can't take the next argument as its value.
    const args = ["image", "--size", "1k", "--ratio", ratio, "--count", "1", ...ref.flatMap((f) => ["--ref", f]), "--out", out, prompt];
    const { code, stdout, stderr, late } = await runCli("Flow", { exe: process.execPath, args: [script] }, args, { env: withoutSecrets(env), cwd, timeoutMs: flowTimeoutMs });
    const [picture] = readdirSync(out);
    if (code === 0 && picture) return readFileSync(join(out, picture));
    const said = tidy(`${stderr}\n${stdout}`);
    const refusal = REFUSED.exec(said)?.[0];
    if (refusal) {
      mkdirSync(join(mark, ".."), { recursive: true });
      writeFileSync(mark, refusal.slice(0, 200));
      stopWhilePaused(mark);
    }
    throw new Error(`Flow made no picture: ${late || said.slice(0, 400) || "it gave no reason"}`);
  });
}

let line = Promise.resolve();

/**
 * Makes one image and returns its bytes; throws an Error that says why it can't.
 * `ratio`: "3:2". `references`: [{bytes, ext}]. deps (tests): env, flowTimeoutMs.
 */
export async function flowImage(job, deps = {}) {
  if (!existsSync(job.script)) throw new Error(`ROBLOX_MCP_FLOW_CLI names a file that isn't there: ${job.script}`);
  if (job.references.length > 1 || job.references.some((r) => !/^\.(png|jpg|webp)$/.test(r.ext))) throw new Error("Flow takes one reference (PNG, JPEG or WebP)");
  const misread = MISREAD.exec(job.prompt)?.[0];
  if (misread) throw new Error(`the prompt says "${misread}", which the Flow program would read as Flow's own words`);
  const turn = line.then(() => make(job, deps));
  line = turn.catch(() => {});
  return turn;
}
