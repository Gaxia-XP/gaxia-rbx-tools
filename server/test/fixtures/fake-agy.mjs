// A stand-in for the Antigravity CLI: prints what agy 1.6.4 prints and saves the picture where
// it does. FAKE_AGY picks the case; every call is logged to FAKE_AGY_LOG.
import { appendFileSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { encodePng } from "../../lib/studio/png.mjs";

const args = process.argv.slice(2);
const kind = process.env.FAKE_AGY || "ok";
const keys = Object.keys(process.env).filter((k) => k !== "AGY_CLI_DISABLE_AUTO_UPDATE" && /KEY|TOKEN|SECRET|^(OPENAI|ROBLOX|AGY|ANTIGRAVITY|GOOGLE|GEMINI|CLOUDSDK)_/i.test(k));
const log = (entry) => appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify({ args, keys, updates: process.env.AGY_CLI_DISABLE_AUTO_UPDATE !== "true", cwd: process.cwd(), ...entry })}\n`);
const USAGE = `Usage of agy:\n${"  --flag  What it does\n".repeat(40)}`;
const png = (w, h) => encodePng(w, h, new Uint8Array(w * h * 4).fill(255));

if (args[0] === "login") {
  log();
  if (kind === "login-hang") await sleep(15_000);
  if (kind === "no-status") {
    process.stderr.write(`flag provided but not defined: -status\n${USAGE}`);
    process.exit(2);
  }
  if (kind === "signed-out") {
    console.log("Not signed in.");
    process.exit(1);
  }
  console.log(`Signed in as player@example.com (${kind === "cloud" ? "Application Default Credentials" : "Google OAuth"}).`);
  process.exit(0);
}

const value = (name) => args[args.indexOf(name) + 1];
const prompt = value("-p");
const images = prompt.split("\n").filter((l) => /reference-\d+\.\w+$/.test(l));
log({ prompt, settings: JSON.parse(readFileSync(value("--settings"), "utf8")), images: images.map((f) => existsSync(f)) });
if (kind === "hang") await sleep(15_000); // ends by itself, so a broken stop leaves nothing behind

const id = kind === "odd-id" ? "../../elsewhere" : "d7a134a5-8278-4f36-b188-88e48c5615b2";
const failed = { limit: "Model quota reached. Resets on 2026-12-28 12:21 UTC." }[kind];
if (kind === "ok") {
  const dir = join(process.env.USERPROFILE || process.env.HOME, ".gemini", "antigravity-cli", "brain", id);
  mkdirSync(join(dir, "scratch"), { recursive: true });
  writeFileSync(join(dir, "dragon_2.png"), png(3, 2));
  writeFileSync(join(dir, "dragon_1.png"), png(1, 1)); // an earlier try
  utimesSync(join(dir, "dragon_1.png"), 1, 1);
}
if (kind === "odd-id") { // a picture outside agy's folder, where that id points
  const dir = join(process.env.USERPROFILE || process.env.HOME, ".gemini", "elsewhere");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "other.png"), png(1, 1));
}
if (failed) process.stderr.write(`error: ${failed}\n`);
if (kind === "asked") {
  process.stderr.write('agy: no output produced — a tool required the "read_file" permission that headless mode cannot prompt for, so it was auto-denied. Add an allow-rule under permissions.allow in settings.json (e.g. read_file(<target>)). Alternatively, re-run with --dangerously-skip-permissions to auto-approve all tools.\n');
}
if (kind === "asked-two") process.stderr.write('agy: no output produced — tools required the "read_file", "write_file" permissions that headless mode cannot prompt for, so they were auto-denied. Alternatively, re-run with --dangerously-skip-permissions to auto-approve all tools.\n');
if (kind === "asked-approval") process.stderr.write('agy: the "X" tool(s) required approval that headless mode cannot prompt for, so they were auto-denied. Settings allow-rules do not apply; re-run with --dangerously-skip-permissions to auto-approve all tools.\n');
if (kind === "old") {
  process.stderr.write(`flag provided but not defined: -settings\n${USAGE}`);
  process.exit(2);
}
const result = {
  conversation_id: id, status: failed ? "ERROR" : "SUCCESS",
  response: failed || kind.startsWith("asked") ? "" : kind === "refused" ? "I can't make that picture." : "Generated: [dragon](file:///dragon_2.png)\n", error: failed,
};
console.log(value("--output-format") === "json" ? JSON.stringify(result) : result.response);
process.exit(failed ? 1 : 0);
