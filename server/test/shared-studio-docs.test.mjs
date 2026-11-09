// The Shared Studio docs an agent reads (multi-studio.md, studio-tools) must match the
// broker: no blind resend after a dropped broker, the restart / outdated-broker codes,
// where ROBLOX_MCP_LEASE_IDLE_MS goes, and the detection, timeout and disconnect behavior.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const MULTI = read("skills/orchestrator/references/multi-studio.md");
const TOOLS = read("skills/studio-tools/SKILL.md");
const row = (doc, code) => doc.split("\n").find((l) => l.startsWith(`| \`${code}\``));

test("D1: NO_BROKER never says to rerun blindly; BROKER_RESTARTED and BROKER_OUTDATED have rows", () => {
  for (const [name, doc] of [["multi-studio.md", MULTI], ["studio-tools", TOOLS]]) {
    const noBroker = row(doc, "NO_BROKER");
    assert.ok(noBroker, `${name}: NO_BROKER row`);
    assert.doesNotMatch(noBroker, /Rerun the tool|Retry the call/, name);
    assert.match(noBroker, /studio who` \/ `studio status` first; resend only if the change is absent/, name);
    const restarted = row(doc, "BROKER_RESTARTED");
    assert.ok(restarted, `${name}: BROKER_RESTARTED row`);
    assert.match(restarted, /delivered: "unknown"/, name);
    const outdated = row(doc, "BROKER_OUTDATED");
    assert.ok(outdated, `${name}: BROKER_OUTDATED row`);
    assert.match(outdated, /close the old sessions or restart Claude Code/, name);
  }
});

test("D2: ROBLOX_MCP_LEASE_IDLE_MS goes in the shell that starts Claude Code", () => {
  const r = row(MULTI, "ROBLOX_MCP_LEASE_IDLE_MS");
  assert.match(r, /shell that starts Claude Code/);
  assert.match(r, /any session may end up hosting the broker/);
  assert.doesNotMatch(r, /session that hosts it\. \|$/);
});

test("D3: detection, timed-out commands, JOIN_TARGET_GONE, panel Disconnect and broker restarts", () => {
  assert.match(MULTI, /origin: "unpaired"/);
  assert.match(MULTI, /`hint` \(`studio join studio:"<label>"`\)/);
  assert.match(MULTI, /`candidates` lists each one's `studio_id`, `label`, `owner` and `members`/);
  assert.match(row(MULTI, "TIMEOUT"), /timed_out: true/);
  assert.match(row(MULTI, "TIMEOUT"), /outcome unknown/);
  assert.match(row(MULTI, "JOIN_TARGET_GONE"), /candidates/);
  assert.match(MULTI, /\*\*Disconnect\*\* removes that session from the Studio entirely/);
  assert.match(MULTI, /\*\*Broker restarts\.\*\*[^\n]*up to 60 s/);
  assert.match(MULTI, /features:\["shared-studio"\]/);
  assert.match(TOOLS, /`in_flight` keeps it with `timed_out: true`/);
});
