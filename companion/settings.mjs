/**
 * companion/settings.mjs
 * What the companion remembers: the cloud's address, and once paired the device and
 * its token. One JSON file, beside the broker token. Only one process may write it:
 * a change is the whole file read, changed and written again, without a lock.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_SERVER = "https://rbx.gaxia-studio.com";

const RENAME_TRIES = 5;
const RENAME_WAIT_MS = 50;

/** Windows refuses a rename while another program, such as a virus scanner, has the file open. */
function replace(from, to) {
  for (let tries = 1; ; tries++) {
    try { return renameSync(from, to); } catch (e) {
      if (tries === RENAME_TRIES || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_WAIT_MS);
    }
  }
}

export const defaultFile = () => join(process.env.LOCALAPPDATA || join(homedir(), ".local", "share"), "Roblox-MCP", "companion.json");

export function openSettings(file = defaultFile()) {
  function read() {
    let text;
    try { text = readFileSync(file, "utf8"); } catch (e) {
      if (e.code === "ENOENT") return {};
      throw e; // not empty, only out of reach: writing now would lose the pairing
    }
    try {
      const saved = JSON.parse(text);
      return typeof saved === "object" && saved !== null && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  }

  function write(saved) {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(saved, null, 2), { mode: 0o600 });
      replace(temporary, file);
    } catch (e) {
      rmSync(temporary, { force: true }); // it may hold the token
      throw e;
    }
  }

  return {
    get: () => ({ server: DEFAULT_SERVER, ...read() }),
    set: (patch) => write({ ...read(), ...patch }),
    clearPairing() {
      const { token, device, shell, files, ...rest } = read(); // shell access and the folders were for that pairing
      write(rest);
    },
  };
}
