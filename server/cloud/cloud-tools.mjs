/**
 * server/cloud/cloud-tools.mjs
 * The MCP tools as the cloud server offers them, and the per-session runner
 * that executes a call against the user's paired Studio through the relay.
 * It reuses the local server's translation, script guard, script hashes and
 * untrusted-text labels unchanged; only the transport and the local operations
 * that need the user's PC differ.
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOOLS, TOOL_NAMES } from "../tools.mjs";
import { translate } from "../lib/actions.mjs";
import { coerceMcpValue, toolTimeoutMs } from "../lib/helpers.mjs";
import { createScriptHashes, SCRIPT_HASH_COMMANDS } from "../lib/luau/script-hashes.mjs";
import { elicitorFor, runGuardedCall, GUARDED_COMMANDS } from "../lib/luau/script-guard.mjs";
import { labelUntrusted } from "../lib/luau/lures.mjs";
import { versionHint } from "../lib/version.mjs";
import { TEST_LOG_WAIT_MS, WHILE_PLAYING, asEditLog, editFallback } from "../lib/broker/play-route.mjs";
import { searchCreatorStore } from "../lib/assets/creator-store.mjs";
import { runMonetize, openCloudKey, missingKey } from "../lib/assets/monetize.mjs";
import { runUikit } from "../lib/uikit/index.mjs";
import { runAssetInsert, runAssetScan } from "../lib/assets/asset-vet.mjs";
import { runKitAudit } from "../lib/assets/kit-audit.mjs";
import { runScriptLint } from "../lib/luau/luau-lint.mjs";
import { runScriptTypecheck } from "../lib/luau/luau-typecheck.mjs";
import { runGaxiaInstall } from "../lib/luau/gaxia.mjs";
import { captureViewport, diffViewport } from "../lib/studio/viewport-capture.mjs";

export const SERVER_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

// Actions that need the user's own PC (its screen, keyboard, files, luau-lsp,
// the local broker's sharing) and so don't exist on the cloud server.
export const CLOUD_HIDDEN_ACTIONS = Object.freeze({
  studio: ["join", "name", "lease", "release", "who"],
  script: ["install", "sync", "sync_pull", "sync_status", "sync_release", "test"],
  asset: ["upload", "import"],
  ui: ["convert"],
});
export const CLOUD_HIDDEN_TOOLS = new Set(["design"]);

const NOT_ON_CLOUD = "is not available on the cloud server (it needs the local Gaxia RBX Tools server on the PC)";

const CLOUD_STUDIO_NOTE =
  "\nCloud server: list shows the Studio windows paired to this account (target, device, place); " +
  "attach `studio` (a target, device name or place label) picks one for this session; detach clears it.";

const STUDIO_TARGET_CLOUD = {
  type: "string",
  description: "Target id, device name or place label from studio list; omit normally.",
};

/** TOOLS without what the cloud can't run, and with studio_target described for the cloud. */
export function cloudTools(tools = TOOLS) {
  return tools
    .filter((t) => !CLOUD_HIDDEN_TOOLS.has(t.name))
    .map((t) => {
      const hidden = new Set(CLOUD_HIDDEN_ACTIONS[t.name] ?? []);
      const props = { ...t.inputSchema.properties };
      if (props.action?.enum) props.action = { ...props.action, enum: props.action.enum.filter((a) => !hidden.has(a)) };
      if (props.studio_target) props.studio_target = STUDIO_TARGET_CLOUD;
      const description = t.name === "studio" ? t.description + CLOUD_STUDIO_NOTE : t.description;
      return { ...t, description, inputSchema: { ...t.inputSchema, properties: props } };
    });
}

const jsonResult = (v) => ({
  content: [{ type: "text", text: JSON.stringify(v) }],
  ...(v && typeof v === "object" && v.error ? { isError: true } : {}),
});
const errorText = (text) => ({ content: [{ type: "text", text }], isError: true });

const PLUGIN_OUTDATED_HINT = versionHint("plugin", undefined, SERVER_VERSION);
function withHints(result) {
  if (result && typeof result.error === "string" && /^unknown command:/.test(result.error)) return { ...result, hint: PLUGIN_OUTDATED_HINT };
  return result;
}

function normalizeArgs(toolName, args) {
  const tool = TOOLS.find((t) => t.name === toolName);
  const props = tool?.inputSchema?.properties || {};
  const out = { ...args };
  for (const [key, schema] of Object.entries(props)) {
    if (!(key in out)) continue;
    if (schema.type === "array" || schema.type === "object" || schema.type === undefined) out[key] = coerceMcpValue(out[key]);
  }
  return out;
}

/**
 * One MCP session's runner. `server` is that session's MCP Server (for
 * elicitation); `user` is { id, name } from its access token.
 */
export function createCloudRunner({ relay, user, server = null, store = null, env = process.env, log = () => {}, saveGif = null }) {
  let pinnedKey = null; // `studio attach`
  const scriptHashes = createScriptHashes();
  const elicit = () => (server ? elicitorFor(server, env) : null);

  const audit = (kind, detail, deviceId = null) => {
    store?.addAudit({ user_id: user.id, device_id: deviceId, kind, detail }).catch((e) => log(`[cloud] audit failed: ${e.message}`));
  };

  function target(studioTarget) {
    const t = typeof studioTarget === "string" ? studioTarget.trim() : "";
    if (t === "all") return { error: "studio_target \"all\" is not available on the cloud server; call each Studio by its target.", code: "NO_FANOUT" };
    return relay.resolveTarget(user.id, t, pinnedKey);
  }

  // One command to the window `key`, or to its play-test copy for in-test
  // commands (player, move, input, ...). A screenshot the test's client can't take,
  // or a log its server doesn't send, comes from the Edit window instead.
  async function sendRouted(key, command, payload, timeoutMs) {
    const route = relay.routeKey(key, command);
    if (route.error) return route;
    const onCopy = route.key !== key;
    const testLog = WHILE_PLAYING.has(command) && relay.hasTestAround(key);
    // one timer here covers both taking the command and answering it
    const result = await relay.submit(route.key, command, payload, onCopy && testLog ? Math.min(timeoutMs, 2 * TEST_LOG_WAIT_MS) : timeoutMs);
    if (!onCopy) return testLog ? asEditLog(result) : result;
    if (!editFallback(command, payload) || !result || !result.error) return result;
    const edit = await relay.submit(key, command, payload, timeoutMs);
    return testLog ? asEditLog(edit) : edit;
  }

  async function runPlugin(command, payload, studioTarget, budgetOverride) {
    const budget = budgetOverride ?? toolTimeoutMs(command, payload);
    const sel = target(studioTarget);
    if (sel.error) return sel;
    const deviceId = sel.key.split("/")[0];
    const result = command === "start_stop_play" && String(payload?.mode || "") === "stop"
      ? await relay.submitControl(sel.key, "__stop_play", {}, budget)
      : await sendRouted(sel.key, command, payload, budget);
    audit("command", { type: command, ok: !(result && result.error) }, deviceId);
    return withHints(result);
  }

  // Several plugin calls that must all reach one Studio.
  function pinned(studioTarget) {
    const sel = target(studioTarget);
    if (sel.error) return { error: sel };
    return { submit: async (type, payload, timeoutMs) => withHints(await sendRouted(sel.key, type, payload, timeoutMs)) };
  }

  async function runScriptAware(command, payload, studioTarget) {
    if (!SCRIPT_HASH_COMMANDS.has(command)) return runPlugin(command, payload, studioTarget);
    const sel = target(studioTarget);
    const scope = sel.error ? String(studioTarget ?? "") : sel.key;
    return scriptHashes.run(command, payload, scope, (sent) => runPlugin(command, sent, studioTarget));
  }

  async function opStatus(args) {
    const studios = relay.listWindows(user.id).map(({ key, ...w }) => ({ ...w, attached: key === pinnedKey }));
    const out = { mode: "cloud", serverVersion: SERVER_VERSION, user: user.name, pluginConnected: studios.length > 0, studios };
    const sel = target(args.studio_target);
    if (sel.error) {
      out.note = sel.error;
      return jsonResult(out);
    }
    const info = await runPlugin("plugin_info", {}, args.studio_target, 8_000);
    if (info && !info.error) {
      out.plugin = info;
      const hint = versionHint("plugin", info.version, SERVER_VERSION);
      if (hint) out.hint = hint;
    } else if (info) {
      out.plugin = { error: info.error };
      if (info.hint) out.hint = info.hint;
    }
    return jsonResult(out);
  }

  async function withPin(studioTarget, fn) {
    const pin = pinned(studioTarget);
    if (pin.error) return jsonResult(pin.error);
    return jsonResult(await fn(pin.submit));
  }

  async function runLocal(op, a, rawArgs) {
    const studioTarget = rawArgs.studio_target;
    switch (op) {
      case "status": return opStatus(rawArgs);
      case "list_studios": {
        const studios = relay.listWindows(user.id).map(({ key, ...w }) => ({ ...w, attached: key === pinnedKey }));
        return jsonResult({ ok: true, mode: "cloud", studios });
      }
      case "attach_studio": {
        const sel = relay.resolveTarget(user.id, a.target, null);
        if (sel.error) return jsonResult(sel);
        pinnedKey = sel.key;
        const { key, ...w } = sel.window;
        return jsonResult({ ok: true, attached: w });
      }
      case "detach_studio":
        pinnedKey = null;
        return jsonResult({ ok: true, attached: null });
      case "asset_search": return jsonResult(await searchCreatorStore(a));
      case "asset_insert":
      case "asset_scan":
      case "asset_kit_audit":
        return withPin(studioTarget, (send) =>
          op === "asset_kit_audit" ? runKitAudit(a, { send }) : op === "asset_scan" ? runAssetScan(a, { send }) : runAssetInsert(a, { send }));
      case "script_lint": return withPin(studioTarget, (send) => runScriptLint(a, { send }));
      case "script_typecheck":
        // luau-lsp runs on this server: it downloads itself (pinned by digest) on
        // first use into LUAU_LSP_DIR or a temp folder, with no question to the user.
        return withPin(studioTarget, (send) => runScriptTypecheck({ ...a, install: true }, {
          send, env, root: env.LUAU_LSP_DIR || join(tmpdir(), "gaxia-luau-lsp"),
        }));
      case "screenshot":
      case "screenshot_diff": {
        // The plugin captures its own Studio's 3D view; there is no window capture here.
        if (a.source === "window") return errorText(`view source "window" ${NOT_ON_CLOUD}; omit source for the 3D view.`);
        const pin = pinned(studioTarget);
        if (pin.error) return jsonResult(pin.error);
        const r = op === "screenshot" ? await captureViewport(pin.submit, a, { saveGif }) : await diffViewport(pin.submit, a);
        if (r.unsupported) {
          return errorText(`the plugin couldn't capture (${r.error}). Update the Gaxia RBX Tools plugin and Roblox Studio, then try again.`);
        }
        return r;
      }
      case "gaxia_install": return withPin(studioTarget, (send) => runGaxiaInstall(a, { send }));
      case "anim_publish": {
        // Open Cloud upload needs a temp file and the server's key; Studio's own publish dialog works without either.
        const pin = pinned(studioTarget);
        if (pin.error) return jsonResult(pin.error);
        const r = await pin.submit("anim_publish_dialog", { animation: a.animation }, 30_000);
        return jsonResult({ ...r, note: "Studio's publish dialog was opened (the cloud server doesn't upload animations). Ask the user to finish it and give you the animation id." });
      }
      case "monetize_list":
      case "monetize_create":
      case "monetize_update":
      case "monetize_check":
      case "monetize_settings": {
        if (a.icon !== undefined) return errorText("monetize `icon` is a file on the PC; the cloud server can't read it. Set the icon in Creator Hub, or use the local server.");
        const action = op.slice("monetize_".length);
        if (action === "check") {
          if (!openCloudKey()) return jsonResult(missingKey());
          return withPin(studioTarget, (send) => runMonetize(action, a, { send }));
        }
        return jsonResult(await runMonetize(action, a, { send: (command, payload, timeoutMs) => runPlugin(command, payload, studioTarget, timeoutMs) }));
      }
      case "uikit_catalog":
      case "uikit_build":
      case "uikit_check":
      case "uikit_retheme": {
        const action = op.slice("uikit_".length);
        if (action === "catalog") return jsonResult(await runUikit(action, a, { send: null }));
        return withPin(studioTarget, (send) => runUikit(action, a, { send }));
      }
      default:
        return errorText(`this action ${NOT_ON_CLOUD}.`);
    }
  }

  async function callTool(req) {
    const { name, arguments: rawArgs = {} } = req.params;
    if (!TOOL_NAMES.has(name) || CLOUD_HIDDEN_TOOLS.has(name)) {
      return errorText(TOOL_NAMES.has(name) ? `tool ${name} ${NOT_ON_CLOUD}.` : `unknown tool: ${name}`);
    }
    const args = normalizeArgs(name, rawArgs);
    if ((CLOUD_HIDDEN_ACTIONS[name] ?? []).includes(args.action)) return errorText(`${name} ${args.action} ${NOT_ON_CLOUD}.`);
    const d = translate(name, args);
    if (d.kind === "error") return errorText(d.error);
    try {
      if (d.kind === "local") return await runLocal(d.op, d.args, args);
      let result;
      if (GUARDED_COMMANDS.has(d.command)) {
        // The Studio is resolved once, so the preview, the scan and the call land on the same one.
        const sel = target(args.studio_target);
        const studioTarget = sel.error ? args.studio_target : sel.key;
        result = await runGuardedCall(d.command, d.payload, d.approve, {
          send: (command, payload) => runScriptAware(command, payload, studioTarget),
          elicit: elicit(),
          label: `${name} ${args.action}`,
        });
      } else {
        result = await runScriptAware(d.command, d.payload, args.studio_target);
      }
      return jsonResult(await labelUntrusted(d.command, result));
    } catch (err) {
      return errorText(`${name} ${args.action} failed: ${err && err.message ? err.message : String(err)}`);
    }
  }

  return { callTool, get pinnedKey() { return pinnedKey; } };
}
