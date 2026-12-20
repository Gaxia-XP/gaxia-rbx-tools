/**
 * companion/settings.mjs
 * What the companion remembers: the cloud's address, and once paired the device and
 * its token. One JSON file, beside the broker token.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_SERVER = "https://rbx.gaxia-studio.com";

const defaultFile = () => join(process.env.LOCALAPPDATA || join(homedir(), ".local", "share"), "Roblox-MCP", "companion.json");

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
      renameSync(temporary, file);
    } catch (e) {
      rmSync(temporary, { force: true }); // it may hold the token
      throw e;
    }
  }

  return {
    get: () => ({ server: DEFAULT_SERVER, ...read() }),
    set: (patch) => write({ ...read(), ...patch }),
    clearPairing() {
      const { token, device, ...rest } = read();
      write(rest);
    },
  };
}
