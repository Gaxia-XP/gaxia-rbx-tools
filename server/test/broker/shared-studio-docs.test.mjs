// The Shared Studio docs an agent reads (multi-studio.md, studio-tools) must match the
// broker: no blind resend after a dropped broker, the restart / outdated-broker codes,
// where ROBLOX_MCP_LEASE_IDLE_MS goes, and the detection, timeout and disconnect behavior.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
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
  assert.match(MULTI, /\*\*Disconnect\*\* on a session removes that session from the Studio entirely/);
  assert.match(MULTI, /\*\*Broker restarts\.\*\*[^\n]*up to 60 s/);
  assert.match(MULTI, /features:\["shared-studio"\]/);
  assert.match(TOOLS, /`in_flight` keeps it with `timed_out: true`/);
});

test("D4: play_act, STUDIO_STALE threshold, panel connect, PAIR_TAKEN/PAIR_GIVEN, restart replay", () => {
  // K3: acting on another session's running test is refused.
  assert.match(row(MULTI, "PLAYTEST_OWNED"), /`move`, `give_tool`, `fire_remote`, `console clear:true`/);
  assert.match(MULTI, /act on it: `playtest move`, `give_tool`, `fire_remote` and `console clear:true` \(`PLAYTEST_OWNED`\)/);
  assert.match(TOOLS, /`move`, `give_tool`, `fire_remote` and `console clear:true` in it \(`PLAYTEST_OWNED`\)/);
  // K5: about 30 s without polls; the control-plane stop never gets STUDIO_STALE.
  const stale = row(MULTI, "STUDIO_STALE");
  assert.match(stale, /about 30 s/);
  assert.match(stale, /`playtest stop` is never refused this way/);
  assert.match(TOOLS, /`STUDIO_STALE` means no poll for about 30 s; `playtest stop` never gets it/);
  // G5: a panel pick adds the session beside the owner; nobody is replaced.
  assert.match(MULTI, /\*\*Connect\*\* on another one adds it beside the owner as a member/);
  assert.match(MULTI, /several can be connected at once and nobody is replaced/);
  // G13: PAIR_TAKEN names the new owner and how; PAIR_GIVEN to the new owner.
  assert.match(MULTI, /`PAIR_TAKEN` \(names the new owner as `label #tag` and how: `studio attach`, so you are a member now[^)]*\)/);
  assert.match(MULTI, /`PAIR_GIVEN` \(the user connected you in the Studio's panel: as its owner, or as a member beside the owner it names; or the owner left and you, the first member, own it now\)/);
  assert.match(row(MULTI, "PANEL_DISCONNECTED"), /Only their Connect on this session/);
  assert.match(MULTI, /the member who joined first becomes the owner/);
  assert.doesNotMatch(MULTI, /`PAIR_TAKEN` \(you are a member now\)/);
  // G11: BROKER_RESTARTED when the replay starts; routing errors carry a restart hint meanwhile.
  assert.match(MULTI, /`BROKER_RESTARTED` arrives as soon as the restore starts/);
  assert.match(MULTI, /`NO_TARGET`, `UNKNOWN_TARGET`, `STUDIO_STALE` and `JOIN_TARGET_GONE` carry a restart hint/);
  assert.match(row(MULTI, "NO_TARGET"), /the broker just restarted/);
  assert.match(TOOLS, /hint `the broker just restarted`: wait up to 60 s/);
  // G9/K2: the owner stays owner across a restart; undo protection carries over.
  assert.match(MULTI, /\*\*Broker restarts\.\*\*[^\n]*owner gets its Studio back as owner even when a member reconnects first, and undo protection carries over/);
});
