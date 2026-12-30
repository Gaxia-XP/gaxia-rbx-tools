/**
 * server/cloud/companion-session.mjs
 * One cloud MCP session that runs through a companion. The first call of a server
 * (roblox, blender for the blender_* tools, shell, files for files and board, or windows for studio
 * open/close/windows) opens a channel to a local server of that
 * kind on the PC (companion-relay.mjs) and connects an MCP client over it, as the real
 * client; that server's calls then go there, and the child's questions go to the real
 * client. A channel that closed is opened again by the next call of its server.
 *
 * callTool never throws. A failure is a tool result { error, code }:
 *   COMPANION_OFFLINE, NOT_DELIVERED  nothing ran
 *   OUTCOME_UNKNOWN                   it may have run; also a timeout, or an answer that is no result
 *   COMPANION_OUTDATED                a call that a companion older than this cloud doesn't take yet
 *   SERVER_OFF, TOO_MANY_SESSIONS, ANSWER_TOO_LARGE  in the words of the companion or the relay
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { CallToolResultSchema, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { TOOLS } from "../tools.mjs";
import { BLENDER_TOOLS, BLENDER_TOOL_NAMES } from "../../blender/tools.mjs";
import { SHELL_TOOLS } from "../shell-tool.mjs";
import { FILE_TOOLS } from "../files-tool.mjs";
import { UPLOAD_ACTION, WINDOW_ACTIONS, WINDOW_LIMITS, windowArgs, withWindowActions } from "../studio-windows-tool.mjs";
import { placeName } from "../lib/cloud/cloud-places.mjs";
import { allowedTools, checkCall } from "../lib/cloud/companion-policy.mjs";
import { ELICIT_TIMEOUT_MS } from "../lib/luau/script-guard.mjs";
import { compareRelease, versionHint } from "../lib/version.mjs";
import { SERVER_VERSION } from "./cloud-tools.mjs";

// The relay and the link give up long before, unless the command really takes this long.
const CALL_TIMEOUT_MS = 20 * 60_000;
export const GIF_MAX_BYTES = 8 * 1024 * 1024;
const MAX_NAME_CHARS = 200; // the companion takes no longer name
const MAX_TEXT_CHARS = 300;

const LISTED = [...withWindowActions(allowedTools(TOOLS, "roblox")), ...allowedTools(BLENDER_TOOLS, "blender"), ...allowedTools(SHELL_TOOLS, "shell"), ...allowedTools(FILE_TOOLS, "files")];
/** What a session may use, from this server's own definitions: the PC isn't asked. */
export { LISTED as companionTools };
const SINCE = { shell: "8.13.0", windows: "8.20.0", files: "8.24.0" }; // an older companion ignores such a channel, and the caller would wait a minute

const IN_COMPANION = { shell: "shell", files: "files", board: "files" }; // tool -> its server
const CHECK = { files: "the file (files read) or the board (board read)", windows: "studio windows", blender: "Blender (blender_scene list)", shell: "shell output without an id, which lists the commands since a given time, and for one from before it what the command changed," };
const ERROR_TEXT = {
  COMPANION_OFFLINE: (device) => `The companion on ${device} isn't running or has no internet. Turn the PC on and sign in to Windows; it starts by itself.`,
  NOT_DELIVERED: () => "The command didn't reach the PC. Nothing ran; try again.",
  OUTCOME_UNKNOWN: (_device, server) => `The PC went away while this ran. It may have finished: check ${CHECK[server] ?? "the place"} before trying again.`,
  COMPANION_OUTDATED: (device) => `The companion on ${device} is older than the cloud and can't do this yet. Run its install command again on the PC (/gaxia-rbx-tools:setup).`,
};
const OWN_WORDS = new Set(["SERVER_OFF", "ANSWER_TOO_LARGE", "TOO_MANY_SESSIONS"]);

// Counts every channel of this process: no two get the same name, so what an old child
// says late can't be taken for an answer to a new one's request.
let channels = 0;

const textResult = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const errorResult = (error, code) => ({ content: [{ type: "text", text: JSON.stringify({ error, code }) }], isError: true });

/** `result` with `edit` done to the JSON object in its text; as it was when it has none. */
function editJson(result, edit) {
  const index = result.content.findIndex((block) => block.type === "text");
  let info;
  try { info = JSON.parse(result.content[index].text); } catch { return result; }
  if (typeof info !== "object" || info === null || Array.isArray(info)) return result;
  edit(info);
  return { ...result, content: result.content.with(index, { ...result.content[index], text: JSON.stringify(info) }) };
}

/** The bytes of the GIF in `result`, or null. */
function gifIn(result) {
  const block = result.content.find(({ type, mimeType }) => type === "image" && mimeType === "image/gif");
  if (!block || block.data.length > Math.ceil(GIF_MAX_BYTES / 3) * 4) return null;
  const bytes = Buffer.from(block.data, "base64");
  return bytes.length <= GIF_MAX_BYTES && bytes.toString("latin1", 0, 4) === "GIF8" ? bytes : null;
}

/**
 * `server` is the session's MCP Server, `session` its id. `saveGif(bytes)` returns where
 * the GIF can be opened, `uploadLink(name)` where a place file can be sent (null: too many
 * links are open). `callTimeoutMs` is for tests.
 */
export function createCompanionSession({ relay, deviceId, deviceName, server, session, log, saveGif, uploadLink, callTimeoutMs = CALL_TIMEOUT_MS }) {
  // Per server: { client, ready }, the channel that is open or opening; ready resolves when it is open.
  const current = new Map();
  let closed = false;

  function open(serverName) {
    const { elicitation } = server.getClientCapabilities() ?? {};
    const name = (server.getClientVersion()?.name ?? "Claude").slice(0, MAX_NAME_CHARS);
    const client = new Client({ name, version: SERVER_VERSION }, { capabilities: elicitation ? { elicitation } : {} });
    if (elicitation) {
      client.setRequestHandler(ElicitRequestSchema, ({ params }, { signal }) =>
        // The user may be asked by two PCs at once.
        server.elicitInput({ ...params, message: `${deviceName}: ${params.message}` }, { signal, timeout: ELICIT_TIMEOUT_MS }));
    }
    const channel = relay.open(deviceId, { session: `${session}-${++channels}`, identity: session, server: serverName, client: name });
    const opened = { client, ready: client.connect(channel) };
    const forget = () => { if (current.get(serverName) === opened) current.delete(serverName); };
    client.onclose = forget;
    opened.ready.catch(forget);
    return opened;
  }

  async function connected(serverName) {
    if (closed) throw new Error("the session is closed");
    if (!current.has(serverName)) current.set(serverName, open(serverName));
    const { client, ready } = current.get(serverName);
    await ready;
    return client;
  }

  /** `sent`: the call itself was handed to the relay, so it may have run. */
  function failure(e, sent, serverName) {
    const code = typeof e?.data?.code === "string" ? e.data.code : e?.code;
    // A companion from before Blender in the cloud refuses a Blender channel with SERVER_OFF.
    if (code === "SERVER_OFF" && serverName === "blender") return errorResult(ERROR_TEXT.COMPANION_OUTDATED(deviceName), "COMPANION_OUTDATED");
    // While the companion is online, COMPANION_OFFLINE means that too much waits for it.
    if (OWN_WORDS.has(code) || (code === "COMPANION_OFFLINE" && relay.online(deviceId))) {
      return errorResult(String(e.message).replace(/^MCP error -?\d+: /, "").slice(0, MAX_TEXT_CHARS), code);
    }
    let known = code;
    if (!Object.hasOwn(ERROR_TEXT, String(code)) || code === "COMPANION_OUTDATED") {
      log(`[cloud] companion ${sent ? "call" : "session"} failed: ${e?.name}`);
      known = "OUTCOME_UNKNOWN";
    }
    if (known === "OUTCOME_UNKNOWN" && !sent) known = "NOT_DELIVERED";
    return errorResult(ERROR_TEXT[known](deviceName, serverName), known);
  }

  /** Whether the PC refused a call that this cloud's own policy lets through. */
  function refusedByOlder({ name, arguments: args }, result, serverName) {
    if (!result.isError || !checkCall(serverName, name, args).ok) return false;
    try { return JSON.parse(result.content[0].text).code === (["shell", "files"].includes(serverName) ? "ACTION_UNKNOWN" : "FILES_OFF"); } catch { return false; }
  }

  function dress({ name, arguments: args }, result) {
    if (name === "studio" && args?.action === "status") {
      const version = relay.online(deviceId)?.version ?? null;
      return editJson(result, (info) => {
        info.companion = { device: deviceName, version };
        if (version === null || compareRelease(version, SERVER_VERSION) >= 0) return;
        info.hint = [info.hint, versionHint("companion", version, SERVER_VERSION)].filter(Boolean).join(" ");
      });
    }
    if (Object.hasOwn(IN_COMPANION, name)) return result; // a picture of the PC gets no link
    const gif = gifIn(result);
    return gif ? editJson(result, (info) => { info.gif = saveGif(gif); }) : result;
  }

  /** studio upload: runs here, the PC isn't asked. */
  function upload({ file }) {
    const name = placeName(file);
    if (!name) return errorResult('upload needs `file`: a plain name such as "arena.rbxl" (letters, digits, space, _ and -, 48 at most), not a path.', "BAD_ARGUMENT");
    const url = uploadLink(name);
    if (!url) return errorResult("Too many upload links are open. Use one of them, or wait 10 minutes.", "TOO_MANY_UPLOADS");
    return textResult({
      ok: true, file: name, url, curl: `curl -fsS -T "<path of your file>" "${url}"`,
      expires_in_min: WINDOW_LIMITS.linkMinutes, max_mb: WINDOW_LIMITS.fileBytes / 1024 / 1024,
      next: `Run the curl once, on the machine that has the file. Then studio open with file "${name}" within ${WINDOW_LIMITS.keepMinutes} minutes.`,
    });
  }

  /** After an open: this session works in the new window from now on. */
  async function joinOpened(result, signal) {
    let studio;
    try { ({ studio } = JSON.parse(result.content[0].text)); } catch {}
    if (result.isError || typeof studio !== "string") return result;
    let joined;
    try {
      const client = await connected("roblox");
      const params = { name: "studio", arguments: { action: "join", studio } };
      joined = JSON.parse((await client.request({ method: "tools/call", params }, CallToolResultSchema, { signal, timeout: callTimeoutMs })).content[0].text);
    } catch (e) { joined = { error: e.message }; }
    return editJson(result, (info) => {
      info.joined = joined.ok === true;
      if (!info.joined) info.join_error = String(joined.error ?? "no answer").slice(0, MAX_TEXT_CHARS);
    });
  }

  return {
    /** One tools/call. When `signal` aborts, the call is cancelled on the PC too. */
    async callTool({ params }, { signal } = {}) {
      let sent = false;
      const action = params.name === "studio" ? params.arguments?.action : undefined;
      if (action === UPLOAD_ACTION) return upload(params.arguments);
      const serverName = Object.hasOwn(IN_COMPANION, params.name) ? IN_COMPANION[params.name] : WINDOW_ACTIONS.includes(action) ? "windows" : BLENDER_TOOL_NAMES.has(params.name) ? "blender" : "roblox";
      if (Object.hasOwn(SINCE, serverName)) {
        const version = relay.online(deviceId)?.version;
        if (version && compareRelease(version, SINCE[serverName]) < 0) return errorResult(ERROR_TEXT.COMPANION_OUTDATED(deviceName), "COMPANION_OUTDATED");
      }
      try {
        signal?.throwIfAborted();
        const client = await connected(serverName);
        signal?.throwIfAborted();
        sent = true;
        const request = { method: "tools/call", params: { name: params.name, arguments: serverName === "windows" ? windowArgs(params.arguments) : params.arguments } };
        const result = await client.request(request, CallToolResultSchema, { signal, timeout: callTimeoutMs });
        if (refusedByOlder(params, result, serverName)) return errorResult(ERROR_TEXT.COMPANION_OUTDATED(deviceName), "COMPANION_OUTDATED");
        return action === "open" ? await joinOpened(result, signal) : dress(params, result);
      } catch (e) {
        return failure(e, sent, serverName);
      }
    },

    /** End the children on the PC. What still runs gets OUTCOME_UNKNOWN. */
    close() {
      if (closed) return;
      closed = true;
      const endings = [...current.values()].map(({ client }) => client.close().catch(() => {}));
      Promise.all(endings).then(() => relay.endSession(deviceId, session)); // after its channels' close
    },
  };
}
