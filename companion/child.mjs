/**
 * companion/child.mjs
 * One local MCP server, run for one cloud session. Messages are JSON objects, one per
 * line, on its stdin and stdout.
 */
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";

/** The server a child of each kind runs. */
export const CHILD_SCRIPTS = {
  roblox: fileURLToPath(new URL("../server/server.mjs", import.meta.url)),
  blender: fileURLToPath(new URL("../blender/server.mjs", import.meta.url)),
};
// All a child gets of the companion's environment.
const PASSED_ENV = ["PATH", "SystemRoot", "TEMP", "LOCALAPPDATA", "USERPROFILE", "APPDATA", "ProgramFiles"];
const KILL_AFTER_MS = 3_000;
const STDERR_TAIL_BYTES = 2048;
const MAX_LINE_CHARS = 16 * 1024 * 1024; // the cloud takes no larger message
const MAX_UNREAD_BYTES = 64 * 1024 * 1024;

// The name comes from the network and is shown in the island and to other sessions.
function clientName(client) {
  const kept = typeof client === "string" ? client.replace(/[^A-Za-z0-9 .-]/g, "").trim() : "";
  return kept.slice(0, 30).trim() || "Claude";
}

/** The Claude Code session id a child of the cloud session `identity` runs as. */
export const cloudSessionId = (identity) => `cloud-${identity}`;

function childEnv(session, client, identity) {
  return {
    ...Object.fromEntries(PASSED_ENV.map((name) => [name, process.env[name]])),
    // Every child of one cloud MCP session is one broker session: a reopened channel
    // keeps what the user decided for it (a panel Disconnect).
    CLAUDE_CODE_SESSION_ID: cloudSessionId(identity ?? session),
    ROBLOX_MCP_SESSION_KIND: "cloud",
    ROBLOX_MCP_SESSION_NAME: `Cloud - ${clientName(client)}`,
  };
}

/**
 * Calls `onMessage` for each line that is a JSON object; anything else on stdout is no
 * message. A line without an end calls `onEndless`, once, and the rest isn't kept.
 */
function readMessages(stdout, onMessage, onEndless) {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  const read = (chunk) => {
    const lines = decoder.write(chunk).split("\n");
    lines[0] = rest + lines[0];
    rest = lines.pop();
    for (const line of lines) {
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (typeof message === "object" && message !== null && !Array.isArray(message)) onMessage(message);
    }
    if (rest.length > MAX_LINE_CHARS) {
      rest = "";
      stdout.off("data", read).resume();
      onEndless();
    }
  };
  stdout.on("data", read);
}

/**
 * onExit({ code, signal, stderr }) comes once, for a child that ends by itself or can't
 * start; `stderr` is the last 2 KB of it. stop() resolves when the child is gone.
 * send() throws when the child has stopped reading and too much waits for it.
 * `identity` names the cloud MCP session (the same for all its channels), else `session`
 * does. `env` is added to the child's environment; `script` is for tests.
 */
export function startChild({ server, session, identity, client, onMessage, onExit, script = CHILD_SCRIPTS[server], env = {} }) {
  let child;
  try {
    child = spawn(process.execPath, [script], { windowsHide: true, env: { ...childEnv(session, client, identity), ...env } });
  } catch (e) { // Windows throws some failures that other systems report as "error"
    setImmediate(() => onExit({ code: null, signal: null, stderr: e.message }));
    return { send() {}, stop: async () => {} };
  }
  let stopping = false;
  let stderr = Buffer.alloc(0);
  child.stderr.on("data", (chunk) => { stderr = Buffer.concat([stderr, chunk]).subarray(-STDERR_TAIL_BYTES); });
  child.stdin.on("error", () => {}); // it ended: "close" tells
  child.on("error", (e) => { stderr = Buffer.from(e.message); }); // it didn't start: "close" follows
  readMessages(child.stdout, onMessage, () => {
    child.stderr.removeAllListeners("data").resume();
    stderr = Buffer.from("stopped: it wrote a line of more than 16 MiB");
    child.kill("SIGKILL");
  });
  const gone = new Promise((resolve) => {
    child.on("close", (code, signal) => {
      resolve();
      if (!stopping) onExit({ code, signal, stderr: stderr.toString("utf8") });
    });
  });

  return {
    send(message) {
      if (child.stdin.writableLength > MAX_UNREAD_BYTES) throw new Error("the local server doesn't read its messages");
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    stop() {
      if (!stopping) {
        stopping = true;
        child.stdin.end();
        const timer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
        gone.then(() => clearTimeout(timer));
      }
      return gone;
    },
  };
}
