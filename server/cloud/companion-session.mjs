/**
 * server/cloud/companion-session.mjs
 * One cloud MCP session that runs through a companion. The first call opens a channel
 * to a local server on the PC (companion-relay.mjs) and connects an MCP client over it,
 * as the real client; every call then goes there, and the child's questions go to the
 * real client. A channel that closed is opened again by the next call.
 *
 * callTool never throws. A failure is a tool result { error, code }:
 *   COMPANION_OFFLINE, NOT_DELIVERED  nothing ran
 *   OUTCOME_UNKNOWN                   it may have run; also a timeout, or an answer that is no result
 *   SERVER_OFF, TOO_MANY_SESSIONS, ANSWER_TOO_LARGE  in the words of the companion or the relay
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { CallToolResultSchema, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { TOOLS } from "../tools.mjs";
import { allowedTools } from "../lib/companion-policy.mjs";
import { ELICIT_TIMEOUT_MS } from "../lib/script-guard.mjs";
import { compareRelease, versionHint } from "../lib/version.mjs";
import { SERVER_VERSION } from "./cloud-tools.mjs";

// The relay and the link give up long before, unless the command really takes this long.
const CALL_TIMEOUT_MS = 20 * 60_000;
export const GIF_MAX_BYTES = 8 * 1024 * 1024;
const MAX_NAME_CHARS = 200; // the companion takes no longer name
const MAX_TEXT_CHARS = 300;

const LISTED = allowedTools(TOOLS, "roblox");

const ERROR_TEXT = {
  COMPANION_OFFLINE: (device) => `The companion on ${device} isn't running or has no internet. Turn the PC on and sign in to Windows; it starts by itself.`,
  NOT_DELIVERED: () => "The command didn't reach the PC. Nothing ran; try again.",
  OUTCOME_UNKNOWN: () => "The PC went away while this ran. It may have finished: check the place before trying again.",
};
const OWN_WORDS = new Set(["SERVER_OFF", "ANSWER_TOO_LARGE", "TOO_MANY_SESSIONS"]);

// Counts every channel of this process: no two get the same name, so what an old child
// says late can't be taken for an answer to a new one's request.
let channels = 0;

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
 * the GIF can be opened. `callTimeoutMs` is for tests.
 */
export function createCompanionSession({ relay, deviceId, deviceName, server, session, log, saveGif, callTimeoutMs = CALL_TIMEOUT_MS }) {
  let current = null; // { client, ready }: the channel that is open or opening; ready resolves when it is open
  let closed = false;

  function open() {
    const { elicitation } = server.getClientCapabilities() ?? {};
    const name = (server.getClientVersion()?.name ?? "Claude").slice(0, MAX_NAME_CHARS);
    const client = new Client({ name, version: SERVER_VERSION }, { capabilities: elicitation ? { elicitation } : {} });
    if (elicitation) {
      client.setRequestHandler(ElicitRequestSchema, ({ params }, { signal }) => server.elicitInput(params, { signal, timeout: ELICIT_TIMEOUT_MS }));
    }
    const channel = relay.open(deviceId, { session: `${session}-${++channels}`, identity: session, server: "roblox", client: name });
    const opened = { client, ready: client.connect(channel) };
    const forget = () => { if (current === opened) current = null; };
    client.onclose = forget;
    opened.ready.catch(forget);
    return opened;
  }

  async function connected() {
    if (closed) throw new Error("the session is closed");
    current ??= open();
    const { client, ready } = current;
    await ready;
    return client;
  }

  /** `sent`: the call itself was handed to the relay, so it may have run. */
  function failure(e, sent) {
    const code = typeof e?.data?.code === "string" ? e.data.code : e?.code;
    // While the companion is online, COMPANION_OFFLINE means that too much waits for it.
    if (OWN_WORDS.has(code) || (code === "COMPANION_OFFLINE" && relay.online(deviceId))) {
      return errorResult(String(e.message).replace(/^MCP error -?\d+: /, "").slice(0, MAX_TEXT_CHARS), code);
    }
    let known = code;
    if (!Object.hasOwn(ERROR_TEXT, String(code))) {
      log(`[cloud] companion ${sent ? "call" : "session"} failed: ${e?.name}`);
      known = "OUTCOME_UNKNOWN";
    }
    if (known === "OUTCOME_UNKNOWN" && !sent) known = "NOT_DELIVERED";
    return errorResult(ERROR_TEXT[known](deviceName), known);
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
    const gif = gifIn(result);
    return gif ? editJson(result, (info) => { info.gif = saveGif(gif); }) : result;
  }

  return {
    /** What a session may use, from this server's own definitions: the PC isn't asked. */
    tools: () => LISTED,

    /** One tools/call. When `signal` aborts, the call is cancelled on the PC too. */
    async callTool({ params }, { signal } = {}) {
      let sent = false;
      try {
        signal?.throwIfAborted();
        const client = await connected();
        signal?.throwIfAborted();
        sent = true;
        const request = { method: "tools/call", params: { name: params.name, arguments: params.arguments } };
        return dress(params, await client.request(request, CallToolResultSchema, { signal, timeout: callTimeoutMs }));
      } catch (e) {
        return failure(e, sent);
      }
    },

    /** End the child on the PC. What still runs gets OUTCOME_UNKNOWN. */
    close() {
      if (closed) return;
      closed = true;
      const ending = current?.client.close() ?? Promise.resolve();
      ending.catch(() => {}).then(() => relay.endSession(deviceId, session)); // after its channel's close
    },
  };
}
