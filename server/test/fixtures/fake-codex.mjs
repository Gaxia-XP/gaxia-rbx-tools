// A stand-in for the Codex CLI: prints what codex-cli 0.179.0 prints and saves the
// image where it does. FAKE_CODEX picks the case; every call is logged to FAKE_CODEX_LOG.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../lib/studio/png.mjs";

const args = process.argv.slice(2);
const kind = process.env.FAKE_CODEX || "ok";
const store = args.find((a) => a.startsWith("cli_auth_credentials_store="))?.split("=")[1];
const log = (entry) => appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify(entry)}\n`);
const keys = Object.keys(process.env).filter((k) => /KEY|TOKEN|SECRET|^OPENAI_|^ROBLOX_/i.test(k));
// Without --json the real one prints plain text.
const say = (event) => process.stdout.write(args.includes("--json") ? `${JSON.stringify(event)}\n` : "Done.\n");
const png = (w, h) => encodePng(w, h, new Uint8Array(w * h * 4).fill(255));

if (args[0] === "login") {
  log({ args, keys });
  const line = {
    "signed-out": "Not logged in",
    "api-key": "Logged in using an API key - sk-proj-***ABCDE",
    keyring: store === "keyring" ? "Logged in using ChatGPT" : "Not logged in",
    "bad-config": "Error loading configuration: config.toml:1:9: string values must be quoted",
  }[kind] || "Logged in using ChatGPT";
  process.stderr.write(`${line}\n`);
  process.exit(/^Logged in/.test(line) ? 0 : 1);
}

const prompt = readFileSync(0, "utf8");
const images = args.flatMap((a, i) => (args[i - 1] === "-i" ? [a] : []));
const entry = { args, keys, store, cwd: process.cwd(), prompt, images: images.map((f) => existsSync(f)) };
if (kind === "hang") {
  // The real one is a launcher around the program that does the work, and passes signals on.
  // It ends by itself in the end, so a broken stop fails its test and leaves nothing behind.
  const worker = spawn(process.execPath, ["-e", "setTimeout(() => {}, 15_000) // fake-codex"], { stdio: "inherit" });
  process.on("SIGTERM", () => { worker.kill(); process.exit(1); });
  entry.worker = worker.pid;
}
log(entry);
if (kind === "old") {
  process.stderr.write(`WARNING: ${"a long warning before the error ".repeat(20)}\nerror: unexpected argument '--ignore-user-config' found\n`);
  process.exit(2);
}
const thread = kind === "odd-thread" ? "../../elsewhere" : "01a2a884-68ef-7b52-be65-a12ecd96b6c1";
say({ type: "thread.started", thread_id: thread });
say({ type: "turn.started" });
if (kind === "limit") {
  const message = "You’ve hit your usage limit. Try again at Dec 27th, 2026 5:04 AM.";
  say({ type: "error", message });
  say({ type: "turn.failed", error: { message } });
  process.exit(1);
}
if (kind !== "hang") {
  if (kind === "ok" || kind === "keyring") {
    const dir = join(process.env.CODEX_HOME, "generated_images", thread);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "exec-2.png"), png(3, 2));
    writeFileSync(join(dir, "exec-1.png"), png(1, 1)); // an earlier try
    utimesSync(join(dir, "exec-1.png"), 1, 1);
  }
  say({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: kind === "refused" ? "I can't make that picture." : "Done." } });
  say({ type: "turn.completed", usage: {} });
}
