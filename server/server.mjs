#!/usr/bin/env node
/**
 * MCP server for Roblox Studio (Node.js).
 *
 *   Claude Code  <--stdio (MCP)-->  server.mjs  <--HTTP-->  Roblox Studio plugin
 *
 * MCP side exposes one tool per discipline (studio, explore, instance, build,
 * terrain, environment, script, ui, animation, vfx, audio, asset, mesh,
 * playtest, view, design, monetize), each with an `action`. lib/actions.mjs translates a call into
 * a plugin command or a local operation; this file executes it.
 * HTTP side runs on 127.0.0.1:8765 — the Studio plugin polls /poll for commands
 * and posts results to /result/<id>.
 */

import { runHeadlessTest } from "./lib/luau/headless-test.mjs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { createBridge } from "./lib/broker/http-bridge.mjs";
import { ensureBroker, loadOrMintMachineToken, loadOrMintSessionId, appendNotices, createNoticeCollector, mergeBrokerNotice } from "./lib/broker/broker-client.mjs";
import { routeCall, normTarget } from "./lib/broker/dispatch-routing.mjs";
import { openCloudCreds, fillOpenCloudEnv, takeImportCreds } from "./lib/assets/open-cloud.mjs";
import { askImage, NOT_CONFIGURED, openUploader } from "./lib/assets/image-upload.mjs";
import { modelName, modelFile, readModel } from "./lib/cloud/cloud-models.mjs";
import { tmpdir } from "node:os";
import { writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseGlb } from "./lib/assets/glb.mjs";
import { toInt, sanitizeRegion, coerceMcpValue, toolTimeoutMs } from "./lib/helpers.mjs";
import { TOOLS, TOOL_NAMES } from "./tools.mjs";
import { translate } from "./lib/actions.mjs";
import { createScriptHashes, scriptScope, SCRIPT_HASH_COMMANDS } from "./lib/luau/script-hashes.mjs";
import { elicitorFor, runGuardedCall, guardCall, withGuard, GUARDED_COMMANDS } from "./lib/luau/script-guard.mjs";
import { selectTools } from "./lib/toolsets.mjs";
import { compareRelease, versionHint } from "./lib/version.mjs";
import { screenshotDiff, captureStudioWindow } from "./os-tools.mjs";
import { designFetch, designGenerate, designSketch, designList, designShow } from "./lib/assets/design.mjs";
import { searchCreatorStore } from "./lib/assets/creator-store.mjs";
import { runMonetize, openCloudKey, missingKey } from "./lib/assets/monetize.mjs";
import { runConvert } from "./lib/htmlui/index.mjs";
import { runUikit } from "./lib/uikit/index.mjs";
import { runAssetInsert, runAssetScan } from "./lib/assets/asset-vet.mjs";
import { labelUntrusted } from "./lib/luau/lures.mjs";
import { runKitAudit } from "./lib/assets/kit-audit.mjs";
import { runScriptLint } from "./lib/luau/luau-lint.mjs";
import { burstGifSaver, captureViewport, diffViewport, inPlayNote } from "./lib/studio/viewport-capture.mjs";
import { runScriptTypecheck } from "./lib/luau/luau-typecheck.mjs";
import { runGaxiaInstall } from "./lib/luau/gaxia.mjs";
import { clearSkip, createGaxiaRule, gaxiaNotice, gaxiaState, skipGaxia } from "./lib/luau/gaxia-rule.mjs";
import { runInstall } from "./lib/luau/kits.mjs";
import { runSync, runSyncPull, runSyncRelease, runSyncStatus } from "./lib/luau/studio-sync.mjs";
import { studioPlaceName, resolveCaptureTarget, captureWarning } from "./lib/studio/screenshot-target.mjs";

const SERVER_VERSION = "8.23.0";

// ---------------------------------------------------------------------------
// HTTP bridge (Roblox plugin talks to this)
// ---------------------------------------------------------------------------

const HTTP_PORT = (() => {
  const p = Number(process.env.ROBLOX_MCP_PORT);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 8765;
})();

// ── Session identity + per-session studio pin ──
// A session is identified by its Claude Code session (CLAUDE_CODE_SESSION_ID),
// else its working directory; the id is persisted by the broker-client helper.
// Reusing the id on MCP restart preserves an established pairing.
const SESSION_ID = loadOrMintSessionId();

// Optional per-session studio pin (mode-2 convenience). Empty → null. Read by the
// routing chokepoint as the fallback when a call carries no `studio_target`.
const SESSION_TARGET = (process.env.ROBLOX_MCP_TARGET || "").trim() || null;

// C4: resolve the outer/machine token ONCE so both modes agree on one secret.
// An explicit ROBLOX_MCP_TOKEN wins; otherwise mint/load the persisted machine
// token (the same single source the detached broker child uses).
const OUTER_TOKEN = (process.env.ROBLOX_MCP_TOKEN || "").trim() || loadOrMintMachineToken();

// ROBLOX_MCP_MODE: `inline` = the one-env single-session rollback (today's
// createBridge); anything else (default) = the multi-session broker.
const BROKER_MODE = (process.env.ROBLOX_MCP_MODE || "broker").trim().toLowerCase() !== "inline";

// In broker mode the FE is an HTTP client of (or in-proc leader for) the broker.
// In inline mode it is byte-for-bit today's single-session createBridge server.
// Both expose `submit(type,payload,timeout)` with the IDENTICAL public signature.
const bridge = BROKER_MODE
  ? await ensureBroker({
      port: HTTP_PORT,
      host: "127.0.0.1",
      authToken: OUTER_TOKEN,
      brandPrefix: "[gaxia-rbx-tools]",
      sessionId: SESSION_ID,
    })
  : (() => {
      // Inline rollback: createBridge returns a SYNC getStatus; wrap it in a
      // Promise so the single call site can `await getStatus()` uniformly, and
      // shim the broker-only methods so the chokepoint has one shape. A stray
      // `studio_target` in inline mode degrades to a plain single-studio submit —
      // byte-identical to today for the no-target single-session path.
      const b = createBridge({
        port: HTTP_PORT,
        authToken: OUTER_TOKEN,
        brandPrefix: "[gaxia-rbx-tools]",
      });
      const noBroker = (op) => ({ error: `${op} requires broker mode (ROBLOX_MCP_MODE=broker)`, code: "INLINE_MODE" });
      return {
        httpServer: b.httpServer,
        submit: b.submit,
        submitTo: (_studioId, type, payload, timeoutMs) => b.submit(type, payload, timeoutMs),
        submitControl: (_t, type, payload, timeoutMs) => b.submit(type, payload, timeoutMs),
        fanoutSubmit: async (type, payload, timeoutMs) => {
          const r = await b.submit(type, payload, timeoutMs);
          return { fanout: true, results: [{ studioId: "inline", label: "inline", result: r }], ok: r && r.error ? 0 : 1, failed: r && r.error ? 1 : 0 };
        },
        getStatus: async () => b.getStatus(),
        resolveSessionTarget: async () => ({ ok: true, studioId: "inline", via: "inline" }),
        listStudios: async () => noBroker("list_studios"),
        attachStudio: async () => noBroker("attach_studio"),
        detachStudio: async () => noBroker("detach_studio"),
        sessionStatus: async () => noBroker("session_status"),
        joinStudio: async () => noBroker("studio join"),
        renameSession: async () => noBroker("studio name"),
        leasePaths: async () => noBroker("studio lease"),
        releaseLeases: async () => noBroker("studio release"),
        who: async () => noBroker("studio who"),
        drainNotices: () => [],
        stopHeartbeat: () => {},
      };
    })();

const {
  resolveSessionTarget, getStatus,
  listStudios, attachStudio, detachStudio, sessionStatus,
  joinStudio, renameSession, leasePaths, releaseLeases, who, drainNotices,
} = bridge;

// Every plugin result of one tool call gives its broker_notice lines to that
// call (a composite call sends several commands); the final result shows them all.
const callNotices = createNoticeCollector();
const submit = callNotices.wrap(bridge.submit);
const submitTo = callNotices.wrap(bridge.submitTo);
const submitControl = callNotices.wrap(bridge.submitControl);
const fanoutSubmit = callNotices.wrap(bridge.fanoutSubmit);

// ---------------------------------------------------------------------------
// MCP tools
// ---------------------------------------------------------------------------

// ROBLOX_MCP_TOOLSETS narrows what the client sees (tool-count caps, context cost).
const { tools: ENABLED_TOOLS, unknown: UNKNOWN_TOOLSETS } = selectTools(TOOLS, process.env.ROBLOX_MCP_TOOLSETS);
if (UNKNOWN_TOOLSETS.length) {
  console.error(`[gaxia-rbx-tools] ROBLOX_MCP_TOOLSETS: ignoring unknown name(s): ${UNKNOWN_TOOLSETS.join(", ")}`);
}
const ENABLED_TOOL_NAMES = new Set(ENABLED_TOOLS.map((t) => t.name));

const server = new Server(
  { name: "roblox-studio", version: SERVER_VERSION },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: ENABLED_TOOLS }));

// Compact JSON: results land in the model's context, so no pretty-printing.
const jsonResult = (v) => ({
  content: [{ type: "text", text: JSON.stringify(v) }],
  ...(v && typeof v === "object" && v.error ? { isError: true } : {}),
});
const errorText = (text) => ({ content: [{ type: "text", text }], isError: true });

// A plugin that doesn't know a command predates it.
const PLUGIN_OUTDATED_HINT = versionHint("plugin", undefined, SERVER_VERSION);

function withHints(result) {
  if (result && typeof result.error === "string" && /^unknown command:/.test(result.error)) {
    return { ...result, hint: PLUGIN_OUTDATED_HINT };
  }
  return result;
}

// Some MCP clients stringify array/object arguments. Parse them back using the
// tool's schema so the translators always see real structures.
function normalizeArgs(toolName, args) {
  const tool = TOOLS.find((t) => t.name === toolName);
  const props = tool?.inputSchema?.properties || {};
  const out = { ...args };
  for (const [key, schema] of Object.entries(props)) {
    if (!(key in out)) continue;
    if (schema.type === "array" || schema.type === "object" || schema.type === undefined) {
      out[key] = coerceMcpValue(out[key]);
    }
  }
  return out;
}

// ── plugin execution ───────────────────────────────────────────────────────
// The routing chokepoint: `studio_target` is read for routing only and is never
// written into the plugin payload. The per-command wall-clock budget clears the
// command's own deadline plus slack (toolTimeoutMs).
async function runPlugin(command, payload, studioTarget, budgetOverride) {
  const budget = budgetOverride ?? toolTimeoutMs(command, payload);
  const route = routeCall({ name: command, args: { ...payload, studio_target: studioTarget }, sessionTarget: SESSION_TARGET });
  let result;
  switch (route.kind) {
    case "stop_control":
      // start_stop_play{stop} rides the studio's CONTROL queue in broker mode so
      // it reaches a plugin whose command loop is yielded inside a play test.
      result = BROKER_MODE
        ? await submitControl(route.target, "__stop_play", {}, budget)
        : await submit(command, payload, budget);
      break;
    case "fanout":
      result = await fanoutSubmit(command, payload, budget);
      break;
    case "submit_to": {
      const sel = await resolveSessionTarget(route.target);
      if (sel && sel.error) { result = sel; break; }
      result = await submitTo(sel.studioId, command, payload, budget);
      break;
    }
    case "submit_default":
    default:
      result = await submit(command, payload, budget);
      break;
  }
  return withHints(result);
}

// Resolve the studio ONCE for multi-step operations so every step lands on the
// same Studio even if the pairing changes mid-sequence.
async function pinnedSubmitter(studioTarget) {
  // The same precedence as routeCall: `studio_target`, else ROBLOX_MCP_TARGET.
  const pin = await resolveSessionTarget(normTarget(studioTarget) ?? SESSION_TARGET ?? undefined);
  if (pin && pin.error) return { error: pin };
  if (pin && pin.studioId) {
    return { submit: (type, payload, timeoutMs) => submitTo(pin.studioId, type, payload, timeoutMs) };
  }
  return { submit };
}

// ── local operations ───────────────────────────────────────────────────────

async function opStatus(args) {
  const status = await getStatus();
  const out = { ...status, serverVersion: SERVER_VERSION };
  const session = await sessionStatus();
  if (session && !session.code) out.session = session;
  // Only an idle Studio is asked: plugin_info would wait behind queued and
  // running commands (minutes). A `run` test blocks the command loop; a started
  // test (or a play flag an old plugin left after a manual Stop) does not.
  const running = !!(status.play && status.play.kind === "run");
  if (status.ready && !running) {
    const info = await runPlugin("plugin_info", {}, args.studio_target, 8_000);
    if (info && !info.error) {
      out.plugin = info;
      const hint = versionHint("plugin", info.version, SERVER_VERSION);
      if (hint) out.hint = hint;
    } else if (info && info.hint) {
      out.plugin = { error: info.error };
      out.hint = info.hint;
    }
  } else if (status.pluginConnected && running) {
    out.note = "A play test is running; mode not queried.";
  } else if (status.pluginConnected) {
    out.note = `Studio is busy (${status.queued || 0} queued, ${status.inFlight || 0} running); plugin not queried. studio who shows what is running.`;
  }
  const companion = BROKER_MODE ? await companionHint() : null;
  if (companion) out.hint = [out.hint, companion].filter(Boolean).join(" ");
  return jsonResult(out);
}

// The hint for a companion on this PC older than this server, from its last report
// to the broker; null when it is current, not running, or the broker can't say.
async function companionHint() {
  try {
    const res = await fetch(`http://127.0.0.1:${HTTP_PORT}/studio/companion`, {
      headers: { "x-mcp-token": OUTER_TOKEN },
      signal: AbortSignal.timeout(2_000),
    });
    const report = await res.json();
    if (!report?.running || typeof report.version !== "string" || compareRelease(report.version, SERVER_VERSION) >= 0) return null;
    return versionHint("companion", report.version, SERVER_VERSION);
  } catch {
    return null;
  }
}

// The Studio a capture targets: the one this call is routed to (see
// resolveCaptureTarget). `place` is its window's place name, or null to capture
// the fallback window; `error` when an explicit target doesn't resolve.
async function captureTarget(studioTarget) {
  const t = await resolveCaptureTarget({ studioTarget, sessionTarget: SESSION_TARGET }, { resolveSessionTarget, listStudios });
  return t.error ? t : { ...t, place: studioPlaceName(t.label) };
}

// view screenshot / diff: the plugin's own capture of the routed Studio's 3D view
// (lib/studio/viewport-capture.mjs). The OS window capture below stays for `source: "window"`
// (the whole window, with screen coordinates for playtest input), for an older
// plugin or Studio that can't capture, and for a play test this Studio gives plugins no view of.
async function pluginCapture(kind, a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return { unsupported: true, error: pin.error.error || "no Studio to capture" };
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  // Not for a cloud session: the user's whole Studio window goes there only when it is asked for.
  const inPlay = process.env.ROBLOX_MCP_SESSION_KIND === "cloud" ? undefined : async () => {
    const shot = await (kind === "diff" ? opWindowScreenshotDiff : opWindowScreenshot)({ ...a, region: undefined }, studioTarget);
    if (shot.isError) throw new Error((shot.content || []).map((c) => c.text || "").join(" "));
    return { ...shot, content: [{ type: "text", text: inPlayNote(a) }, ...(shot.content || [])] };
  };
  return kind === "diff" ? diffViewport(send, a, { inPlay }) : captureViewport(send, a, { saveGif: burstGifSaver(saveBurstGif), inPlay });
}

// A burst's GIF goes to a file the person can open or share.
function saveBurstGif(buf) {
  const dir = join(tmpdir(), "gaxia-rbx-tools-bursts");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `burst-${new Date().toISOString().replace(/[:.]/g, "-")}.gif`);
  writeFileSync(file, buf);
  return { file };
}

const withFallbackNote = (result, why) => {
  const note = { type: "text", text: `Used the window capture: the plugin couldn't capture (${why}). Update the plugin (sync-plugin.ps1) and Studio for the plugin's own capture.` };
  return { ...result, content: [note, ...(result.content || [])] };
};

async function opScreenshot(a, studioTarget) {
  if (a.source !== "window") {
    const r = await pluginCapture("screenshot", a, studioTarget);
    if (!r.unsupported) return r;
    return withFallbackNote(await opWindowScreenshot(a, studioTarget), r.error);
  }
  return opWindowScreenshot(a, studioTarget);
}

async function opScreenshotDiff(a, studioTarget) {
  if (a.source !== "window") {
    const r = await pluginCapture("diff", a, studioTarget);
    if (!r.unsupported) return r;
    return withFallbackNote(await opWindowScreenshotDiff(a, studioTarget), r.error);
  }
  return opWindowScreenshotDiff(a, studioTarget);
}

async function opWindowScreenshot(a, studioTarget) {
  const maxWidth = toInt(a.max_width, 1280, { max: 4096 });
  const format = a.format === "png" ? "png" : "jpeg";
  // Only the Studio window, never the screen, so windows on top don't show.
  const region = sanitizeRegion(a.region);
  const t = await captureTarget(studioTarget);
  if (t.error) return jsonResult(t);
  const { label, place } = t;
  const shot = captureStudioWindow({ format, maxWidth, place, region });
  const w = shot.window || {};
  const imageWidth = w.width ? Math.min(w.width, maxWidth || w.width) : null;
  const scale = w.width && imageWidth ? +(w.width / imageWidth).toFixed(4) : 1;
  const warning = captureWarning({ label, code: t.code, title: shot.title, matches: shot.matches, match: shot.match });
  const info = { source: "studio", window_title: shot.title, studio: label, window: w, image_width: imageWidth, scale, note: "screen_x = window.left + x*scale, screen_y = window.top + y*scale" };
  if (warning) info.warning = warning;
  return {
    content: [
      { type: "text", text: JSON.stringify(info) },
      { type: "image", data: shot.base64, mimeType: shot.mimeType },
    ],
  };
}

async function opWindowScreenshotDiff(a, studioTarget) {
  const threshold = toInt(a.threshold, 10, { min: 0, max: 765 });
  const delayMs = Math.round(Math.min(60, Math.max(0, Number(a.delay_seconds ?? 1) || 0)) * 1000);
  const t = await captureTarget(studioTarget);
  if (t.error) return jsonResult(t);
  const r = screenshotDiff({ delay_ms: delayMs, threshold, output_max_width: 800, place: t.place });
  let text = `Diff: ${r.percent_changed}% of ${r.pixels_sampled} sampled pixels changed over ${delayMs} ms (threshold ${threshold}, ${r.width}x${r.height}).`;
  text += ` Window: ${JSON.stringify(r.window_title)}.`;
  const warning = captureWarning({ label: t.label, code: t.code, title: r.window_title, matches: r.matches, match: r.match });
  if (warning) text += ` Warning: ${warning}.`;
  return {
    content: [
      { type: "text", text: `${text} Images: before, after.` },
      { type: "image", data: r.before_b64, mimeType: "image/png" },
      { type: "image", data: r.after_b64, mimeType: "image/png" },
    ],
  };
}

// A failed listing is not "none": then a place may be open.
async function noStudioConnected() {
  if (!BROKER_MODE) return !(await getStatus()).pluginConnected;
  const { studios } = await listStudios();
  return Array.isArray(studios) && studios.length === 0;
}

// Upload a local file through Open Cloud; images are resolved to their image id
// (a Decal id doesn't display in ImageLabel.Image) when the plugin is connected.
// With no Studio connected the configured creator owns the asset.
async function opAssetUpload(a, studioTarget) {
  const configured = openCloudCreds();
  if (!configured) return jsonResult({ ok: false, error: NOT_CONFIGURED });
  let send = null;
  if (!(await noStudioConnected())) {
    const pin = await pinnedSubmitter(studioTarget);
    if (pin.error) return jsonResult({ ...pin.error, ok: false, error: `Nothing was uploaded: no single Studio says who owns the open place (${pin.error.code}: ${pin.error.message ?? pin.error.error}). Pass studio_target, or studio attach first.` });
    send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  }
  const uploader = await openUploader({ configured, send });
  if (uploader.problem) return jsonResult({ ...uploader.problem, ok: false });
  const { assetId, assetType, owner } = await uploader.upload({
    filePath: a.file, displayName: a.name, description: a.description ?? "", assetType: a.asset_type,
  });
  const out = { ok: true, asset_type: assetType, asset_id: assetId, owner };
  if (!send) out.note = "No Studio is connected, so the asset went to the configured creator; a group's game can't load a user's asset.";
  if (assetType === "Decal") {
    out.decal_id = assetId;
    const r = await askImage(send, assetId);
    if (r && r.image_id) {
      out.image_id = r.image_id;
      out.image = `rbxassetid://${r.image_id}`;
    } else {
      out.note = [out.note, `Uploaded as Decal ${assetId}. Couldn't resolve its image id yet (${r?.error || "plugin not reachable"}); retry asset upload later or look it up with asset insert.`].filter(Boolean).join(" ");
    }
  } else if (assetType === "Audio") {
    out.sound = `rbxassetid://${assetId}`;
  } else if (assetType === "Animation") {
    out.animation = `rbxassetid://${assetId}`;
  }
  return jsonResult(out);
}

const EM_VERT_BATCH = 4000; // triangles ride the final vertex batch; no separate tri batching in v1.

// EditableMesh fallback for asset import when Open Cloud isn't configured. `send`
// is pinned to ONE studio so every batch of a single mesh lands on the same Studio.
async function importViaEditableMesh(args, send) {
  let mesh;
  try {
    mesh = parseGlb(args.bytes ?? await readFile(args.local_path));
  } catch (e) {
    return { ok: false, via: "editable_mesh", error: `glb parse failed: ${e.message}` };
  }
  // Guard: a valid glb whose first primitive has no geometry would otherwise send
  // zero batches and report a false success (no MeshPart created).
  if (mesh.vertices.length === 0 || mesh.triangles.length === 0) {
    return { ok: false, via: "editable_mesh", error: "parsed mesh has no geometry (0 verts/tris)" };
  }
  if (mesh.triangles.length > 20000 || mesh.vertices.length > 60000) {
    return { ok: false, via: "editable_mesh", error: "exceeds EditableMesh limits (20k tris / 60k verts) — decimate in Blender" };
  }
  const sessionId = randomUUID();
  // Stream vertices in batches; triangles ride along with the LAST batch so all
  // vertex ids exist before any triangle references them.
  let last;
  for (let v = 0; v < mesh.vertices.length; v += EM_VERT_BATCH) {
    const isLastVertBatch = v + EM_VERT_BATCH >= mesh.vertices.length;
    last = await send("editable_mesh_build", {
      sessionId,
      name: args.name || "BlenderMesh",
      parent: args.parent_path || "Workspace",
      vertexBase: v,
      vertices: mesh.vertices.slice(v, v + EM_VERT_BATCH),
      triangles: isLastVertBatch ? mesh.triangles : [],
      finalize: isLastVertBatch,
    }, 120_000);
    if (last && last.error) return { ok: false, via: "editable_mesh", ...withHints(last) };
  }
  if (!last) return { ok: false, via: "editable_mesh", error: "no batches sent (empty mesh)" };
  return { ok: true, via: "editable_mesh", ...last };
}

const cloudSession = process.env.ROBLOX_MCP_SESSION_KIND === "cloud";
const cloudImportCreds = cloudSession ? takeImportCreds() : null;
fillOpenCloudEnv();
const NO_IMPORT_KEY = `${cloudSession ? "The PC has" : "This server found"} no Open Cloud key and creator id, so only part of the model came in: the faces of the first mesh's first material, without colors, textures or other objects. For the whole model, the user sets ROBLOX_OPEN_CLOUD_API_KEY and ROBLOX_OPEN_CLOUD_CREATOR_ID ${cloudSession ? "in the Windows user environment, then signs out and in" : "in the Windows user environment (on another system, where this server is started), then restarts the app that runs it"}.`;

// A cloud session names a model it exported (lib/cloud/cloud-models.mjs), never a file.
async function opAssetImport(a, studioTarget) {
  if (cloudSession) {
    const model = modelName(a.local_path);
    const { problem, bytes } = model === null ? { problem: "is not a plain model name" } : readModel(modelFile(model));
    if (problem) return jsonResult({ ok: false, error: `The model ${JSON.stringify(String(a.local_path).slice(0, 80))} ${problem}. Export it with blender_export export first, and give the same name here.` });
    a = { ...a, local_path: modelFile(model), bytes, name: a.name || model };
  }
  const configured = cloudSession ? cloudImportCreds : openCloudCreds();
  if (configured) {
    // The place says who must own the asset, so nothing is uploaded until its Studio answers.
    const pin = await pinnedSubmitter(studioTarget);
    if (pin.error) return jsonResult({ ok: false, via: "open_cloud", ...pin.error });
    const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
    const uploader = await openUploader({ configured, send });
    if (uploader.problem) return jsonResult({ ...uploader.problem, ok: false, via: "open_cloud" });
    const { assetId } = await uploader.upload({ filePath: a.local_path, bytes: a.bytes, displayName: a.name || "BlenderModel", assetType: "Model" });
    // the upload goes through the same vetted insert as asset insert (keep: it's the user's own)
    const result = await runAssetInsert({ asset_id: Number(assetId), parent: a.parent_path || "Workspace", name: a.name, uploaded: true }, { send });
    return jsonResult({ ...result, via: "open_cloud", asset_id: assetId });
  }
  // All EditableMesh batches must land on one Studio: resolve it once, then pin.
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult({ ok: false, via: "editable_mesh", ...pin.error });
  const result = await importViaEditableMesh(a, pin.submit);
  if (result.ok) result.note = [result.note, NO_IMPORT_KEY].filter(Boolean).join(" ");
  return jsonResult(result);
}

// Publish a KeyframeSequence: the plugin serializes it to .rbxm bytes, then Open
// Cloud uploads it as an Animation. Without Open Cloud, Studio's own publish
// dialog opens for the user.
async function opAnimPublish(a, studioTarget) {
  const configured = openCloudCreds();
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult({ ok: false, ...pin.error });
  if (!configured) {
    const r = await pin.submit("anim_publish_dialog", { animation: a.animation }, 30_000);
    return jsonResult({
      ...withHints(r),
      note: "Open Cloud isn't configured, so Studio's publish dialog was opened. Ask the user to finish it and give you the animation id (or set ROBLOX_OPEN_CLOUD_API_KEY + ROBLOX_OPEN_CLOUD_CREATOR_ID to publish automatically).",
    });
  }
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  const uploader = await openUploader({ configured, send });
  if (uploader.problem) return jsonResult({ ...uploader.problem, ok: false });
  const ser = await send("anim_serialize", { animation: a.animation }, 60_000);
  if (!ser || ser.error || !ser.base64) return jsonResult({ ok: false, step: "serialize", ...ser });
  const file = join(tmpdir(), `mcp_anim_${randomUUID()}.rbxm`);
  writeFileSync(file, Buffer.from(ser.base64, "base64"));
  try {
    const { assetId, owner } = await uploader.upload({
      filePath: file, displayName: a.name || ser.name || "Animation",
      description: a.description ?? "", assetType: "Animation",
    });
    return jsonResult({ ok: true, asset_id: assetId, animation_id: `rbxassetid://${assetId}`, name: ser.name, owner });
  } finally {
    try { unlinkSync(file); } catch {}
  }
}

// Open Cloud products, passes, and place settings (lib/assets/monetize.mjs). `send`
// reaches the routed Studio, which names the universe when the call doesn't;
// check pins it so the place and its scripts come from the same window.
async function opMonetize(action, a, studioTarget) {
  let send = (command, payload, timeoutMs) => runPlugin(command, payload, studioTarget, timeoutMs);
  if (action === "check") {
    // A missing key is reported before any Studio problem, as for the other actions.
    if (!openCloudKey()) return jsonResult(missingKey());
    const pin = await pinnedSubmitter(studioTarget);
    if (pin.error) return jsonResult(pin.error);
    send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  }
  return jsonResult(await runMonetize(action, a, { send }));
}

// asset insert, scan and kit_audit (lib/assets/asset-vet.mjs, lib/assets/kit-audit.mjs): the
// plugin collects, the judge in lib/luau/vet.mjs decides, and an insert's release
// (or a kit audit's pages and lookups) lands on the same Studio.
async function opAssetVet(op, a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  if (op === "asset_kit_audit") return jsonResult(await runKitAudit(a, { send }));
  return jsonResult(op === "asset_scan" ? await runAssetScan(a, { send }) : await runAssetInsert(a, { send }));
}

// script lint (lib/luau/luau-lint.mjs): every page of the place's scripts comes
// from the same Studio, and the rules run here, in a worker.
async function opScriptLint(a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  return jsonResult(await withGaxiaNotice(await runScriptLint(a, { send }), send));
}

// script lint and script sync say it when the place has no Gaxia Packages (lib/luau/gaxia-rule.mjs).
async function withGaxiaNotice(result, send) {
  if (!result || result.error || result.ok === false) return result;
  const notice = gaxiaNotice(await gaxiaState(send));
  return notice ? { ...result, gaxia: notice } : result;
}

// script install (lib/luau/kits.mjs): several plugin calls, so it pins one Studio for all of them.
async function opScriptInstall(a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  return jsonResult(await runInstall(a, { send }));
}

// script typecheck (lib/luau/luau-typecheck.mjs): the same feed from one Studio,
// checked here by luau-lsp.
async function opScriptTypecheck(a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  return jsonResult(await runScriptTypecheck(a, { send, elicit: elicitorFor(server) }));
}

// script install_gaxia (lib/luau/gaxia.mjs), and its skip (lib/luau/gaxia-rule.mjs).
async function opGaxiaInstall(a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  gaxiaRule.forget();
  if (a.skip) return jsonResult(await skipGaxia(a.skip, { send }));
  const result = await runGaxiaInstall(a, { send });
  if (result.ok && result.status !== "up_to_date") await clearSkip(send);
  return jsonResult(result);
}

// script sync/sync_pull/sync_status/sync_release: several plugin calls that must reach one Studio.
async function opStudioSync(op, a, studioTarget) {
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  const run = { studio_sync: runSync, studio_sync_pull: runSyncPull, studio_sync_status: runSyncStatus }[op] ?? runSyncRelease;
  const result = await run(a, { send });
  return jsonResult(op === "studio_sync" && !a.dry_run ? await withGaxiaNotice(result, send) : result);
}

// The UI kit (lib/uikit). A build probes, builds and checks, so it pins one
// Studio for all three; catalog never reaches Studio.
async function opUikit(action, a, studioTarget) {
  if (action === "catalog") return jsonResult(await runUikit(action, a, {}));
  const pin = await pinnedSubmitter(studioTarget);
  if (pin.error) return jsonResult(pin.error);
  const send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
  return jsonResult(await runUikit(action, a, { send }));
}

async function opConvert(a, studioTarget) {
  let send = null;
  let uploader = null;
  // A plan only reads the page, so it works with no Studio open.
  if (a.apply) {
    const pin = await pinnedSubmitter(studioTarget);
    if (pin.error) return jsonResult(pin.error);
    send = async (command, payload, timeoutMs) => withHints(await pin.submit(command, payload, timeoutMs));
    uploader = () => openUploader({ configured: openCloudCreds(), send });
  }
  const { answer, pictures } = await runConvert(a, { send, uploader });
  const result = jsonResult(answer);
  for (const { png } of pictures) result.content.push({ type: "image", data: png.toString("base64"), mimeType: "image/png" });
  return result;
}

// The studio a lease/release/who call names: `studio_target`, else ROBLOX_MCP_TARGET.
const sessionTarget = (studioTarget) => normTarget(studioTarget) ?? SESSION_TARGET ?? undefined;

async function runLocal(op, a, rawArgs) {
  const studioTarget = rawArgs.studio_target;
  switch (op) {
    case "status": return opStatus(rawArgs);
    case "list_studios": return jsonResult(await listStudios());
    case "attach_studio": return jsonResult(await attachStudio(a.target, a.claim));
    case "detach_studio": return jsonResult(await detachStudio(a.target));
    case "studio_join": return jsonResult(await joinStudio(a.target));
    case "studio_name": return jsonResult(await renameSession(a.name));
    case "studio_lease": return jsonResult(await leasePaths(a.paths, a.note, sessionTarget(studioTarget)));
    case "studio_release": return jsonResult(await releaseLeases(a.paths, a.force, sessionTarget(studioTarget)));
    case "studio_who": return jsonResult(await who(sessionTarget(studioTarget)));
    case "screenshot": return opScreenshot(a, studioTarget);
    case "screenshot_diff": return opScreenshotDiff(a, studioTarget);
    case "asset_search": return jsonResult(await searchCreatorStore(a));
    case "asset_insert":
    case "asset_scan":
    case "asset_kit_audit":
      return opAssetVet(op, a, studioTarget);
    case "script_lint": return opScriptLint(a, studioTarget);
    case "script_typecheck": return opScriptTypecheck(a, studioTarget);
    case "script_install": return opScriptInstall(a, studioTarget);
    case "gaxia_install": return opGaxiaInstall(a, studioTarget);
    case "studio_sync":
    case "studio_sync_pull":
    case "studio_sync_status":
    case "studio_sync_release":
      return opStudioSync(op, a, studioTarget);
    case "asset_upload": return opAssetUpload(a, studioTarget);
    case "asset_import": return opAssetImport(a, studioTarget);
    case "anim_publish": return opAnimPublish(a, studioTarget);
    case "design_fetch": return designFetch(a);
    case "design_generate": return designGenerate(a);
    case "design_sketch": return designSketch(a);
    case "design_list": return designList();
    case "design_show": return designShow(a);
    case "monetize_list":
    case "monetize_create":
    case "monetize_update":
    case "monetize_check":
    case "monetize_settings":
      return opMonetize(op.slice("monetize_".length), a, studioTarget);
    case "uikit_catalog":
    case "uikit_build":
    case "uikit_check":
    case "uikit_retheme":
      return opUikit(op.slice("uikit_".length), a, studioTarget);
    case "ui_convert": return opConvert(a, studioTarget);
    default: return errorText(`unknown local op: ${op}`);
  }
}

// ---------------------------------------------------------------------------
// MCP tool handler
// ---------------------------------------------------------------------------

// The last script hash this session saw per Studio and path: script writes the
// agent sends without expected_hash are guarded with it (lib/luau/script-hashes.mjs).
// It is keyed by the Studio a call resolves to, however the call names it.
const scriptHashes = createScriptHashes();

// New game scripts need Gaxia Packages in the place (lib/luau/gaxia-rule.mjs).
const gaxiaRule = createGaxiaRule();

async function runScriptAware(command, payload, studioTarget) {
  if (!SCRIPT_HASH_COMMANDS.has(command)) return runPlugin(command, payload, studioTarget);
  const scope = await scriptScope(studioTarget, SESSION_TARGET, resolveSessionTarget);
  return scriptHashes.run(command, payload, scope, (sent) => runPlugin(command, sent, studioTarget));
}

// The capability tripwire (lib/luau/script-guard.mjs). With elicitation the user
// approves in their MCP client; ROBLOX_MCP_ELICIT=0 turns that off, leaving
// the call's `approve` list. The Studio is resolved once, so script edit's
// preview, the ProcessReceipt grep and the call itself land on the same one
// even if the pairing changes while the user reads the dialog.
async function runGuarded(name, args, d) {
  const pinned = await scriptScope(args.studio_target, SESSION_TARGET, resolveSessionTarget);
  const studioTarget = pinned || args.studio_target;
  const rule = await gaxiaRule.before(d.command, d.payload, pinned, (command, payload, timeoutMs) => runPlugin(command, payload, studioTarget, timeoutMs));
  if (rule.refuse) return rule.refuse;
  return gaxiaRule.with(await runGuardedCall(d.command, d.payload, d.approve, {
    send: (command, payload) => runScriptAware(command, payload, studioTarget),
    elicit: elicitorFor(server),
    label: `${name} ${args.action}`,
  }), rule);
}

// script test runs agent code in a Studio of its own: the same tripwire as
// script run checks it first (a `file` is read here so its text is checked).
async function runScriptTest(name, args, d) {
  let a = d.args;
  if (a.file !== undefined) {
    try { a = { ...a, code: await readFile(a.file, "utf8"), file: undefined }; } catch (e) { return errorText(`script test: can't read ${a.file}: ${e.message}`); }
  }
  const g = await guardCall("run_luau", { code: a.code }, d.approve, { elicit: elicitorFor(server), label: `${name} ${args.action}` });
  if (g.refuse) return jsonResult(g.refuse);
  return jsonResult(withGuard(await runHeadlessTest(a), g));
}

// Notices the broker queued for this session (other sessions' changes, lost
// leases, a broker restart) ride the next tool result, once. The broker_notice
// lines of every plugin result of this call are merged into its result.
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const [result, lines] = await callNotices.run(() => callTool(req));
  return appendNotices(mergeBrokerNotice(result, lines), drainNotices());
});

async function callTool(req) {
  const { name, arguments: rawArgs = {} } = req.params;
  if (!TOOL_NAMES.has(name)) return errorText(`unknown tool: ${name}`);
  if (!ENABLED_TOOL_NAMES.has(name)) {
    return errorText(`tool not enabled: ${name} (add it to ROBLOX_MCP_TOOLSETS)`);
  }
  const args = normalizeArgs(name, rawArgs);
  const d = translate(name, args);
  if (d.kind === "error") return errorText(d.error);
  try {
    if (d.kind === "local" && d.op === "script_test") return await runScriptTest(name, args, d);
    if (d.kind === "local") return await runLocal(d.op, d.args, args);
    const result = GUARDED_COMMANDS.has(d.command)
      ? await runGuarded(name, args, d)
      : await runScriptAware(d.command, d.payload, args.studio_target);
    // Third-party and Output text is labelled after the result returns (and
    // after the script hashes learned from it): untrusted, notice and lures
    // are added beside it, and nothing in it changes (lib/luau/lures.mjs).
    return jsonResult(await labelUntrusted(d.command, result));
  } catch (err) {
    return errorText(`${name} ${args.action} failed: ${err && err.message ? err.message : String(err)}`);
  }
}

// ---------------------------------------------------------------------------
// Connect MCP transport
// ---------------------------------------------------------------------------

// ── Session teardown ──
// An in-proc broker leader owns an httpServer with no free-running idle-reaper,
// so it must not outlive THIS session. When the stdio transport ends, leave the
// broker (deregister: the other sessions see MEMBER_LEFT now and this
// session's leases free at once; 500 ms cap), stop the heartbeat and close the
// bound httpServer (if any) so the in-proc broker dies with the session. A
// client session can become the leader later (it re-runs the election when its
// broker dies), so bridge.httpServer is read here, at teardown, not at
// startup. stopHeartbeat() also stops any further election.
// Idempotent; safe in both modes.
let teardown = null;
function teardownBridge() {
  if (!teardown) {
    teardown = (async () => {
      try { await bridge.deregister?.(); } catch {}
      try { bridge.stopHeartbeat?.(); } catch {}
      try { bridge.httpServer?.close?.(); } catch {}
    })();
  }
  return teardown;
}
const exitAfterTeardown = () => { teardownBridge().finally(() => process.exit(0)); };

const transport = new StdioServerTransport();
// server.onclose is the SDK's public teardown hook — it fires when the stdio
// transport closes. The host closing stdin (it disconnects) and signals (an
// external kill) end the process once teardown is done.
server.onclose = () => { teardownBridge(); };
process.once("SIGINT", exitAfterTeardown);
process.once("SIGTERM", exitAfterTeardown);
process.stdin.once("end", exitAfterTeardown);
await server.connect(transport);
