// A Node stand-in for blender/addon/headless_runner.py: polls the bridge as a background
// add-on, answers each command, and exits when its stdin ends.
//   --delay-ms N   wait before the first poll (Blender starting)
//   --never-polls  start, print a line, and never poll
//   --quit-ms N    after stdin's end, poll on for N ms and lose what it is given
//   --pause-ms N   wait N ms between polls (default 20)
//   --eager        ask for the next command while one runs, as the real add-on does
// A command's payload may have `hold_ms`: its answer comes that much later; with `crash`
// the process dies then instead of answering. With `pad` the answer is that many bytes longer.
import http from "node:http";

const args = process.argv.slice(2);
const delayMs = args.includes("--delay-ms") ? Number(args[args.indexOf("--delay-ms") + 1]) : 0;
const quitMs = args.includes("--quit-ms") ? Number(args[args.indexOf("--quit-ms") + 1]) : 0;
const pauseMs = args.includes("--pause-ms") ? Number(args[args.indexOf("--pause-ms") + 1]) : 20;
const port = Number(process.env.BLENDER_MCP_PORT);
const headers = {
  "Content-Type": "application/json", "x-blender-mode": "background",
  ...(process.env.BLENDER_MCP_TOKEN && { "x-mcp-token": process.env.BLENDER_MCP_TOKEN }),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path, agent: false, headers }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data ? JSON.parse(data) : null));
    });
    r.on("error", reject);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}

// Like the real runner: a command in hand is finished first.
let ended = false, busy = false, losing = false;
const quit = () => { if (ended && !busy) process.exit(0); };
process.stdin.on("end", () => {
  if (!quitMs) { ended = true; quit(); return; }
  losing = true;
  setTimeout(() => process.exit(0), quitMs);
});
process.stdin.resume();

let work = Promise.resolve(); // commands run one after another
async function run(cmd) {
  busy = true;
  if (cmd.payload.hold_ms) await sleep(cmd.payload.hold_ms);
  if (cmd.payload.crash) { console.error(`crashed with ${process.env.BLENDER_MCP_TOKEN ?? "no token"}`); process.exit(11); }
  try { await request("POST", `/result/${cmd.id}`, { ok: true, mode: "background", ...(cmd.payload.pad && { pad: "x".repeat(cmd.payload.pad) }) }); } catch {}
  busy = false;
  quit();
}

console.error("ready");
if (args.includes("--never-polls")) await new Promise(() => {});
await sleep(delayMs);
while (!ended) {
  let cmd;
  try { cmd = await request("GET", "/poll"); } catch { await sleep(50); continue; }
  if (cmd?.id && !losing) {
    work = work.then(() => run(cmd));
    if (!args.includes("--eager")) await work;
  }
  await sleep(pauseMs);
}
quit();
