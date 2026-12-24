/**
 * server/lib/cloud/cloud-models.mjs
 * The only files on the PC a cloud session can make and use: models that
 * blender_export export writes and asset import reads. The session gives a plain
 * name; the PC's own servers turn it into a file in this one folder, and no answer
 * carries the folder's path.
 */
import { lstatSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9 _-]{0,46}[A-Za-z0-9_-])?$/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** The model's name in `value` ("chest" or "chest.glb"), null when it isn't a plain name. */
export function modelName(value) {
  if (typeof value !== "string") return null;
  const name = value.replace(/\.glb$/i, "");
  return NAME.test(name) && !WINDOWS_DEVICE.test(name) ? name : null;
}

export const modelFolder = (env = process.env) => join(env.LOCALAPPDATA || tmpdir(), "Roblox-MCP", "blender", "cloud-exports");

/** The file of the model called `name`, which modelName gave. */
export const modelFile = (name, env) => join(modelFolder(env), `${name}.glb`);

const MAX_BYTES = 20 * 1024 * 1024; // Open Cloud takes no larger file

/**
 * The exported `file`: { bytes }, or { problem } without its path. Read once, so what was
 * checked is what gets used. A cut-off export isn't a whole .glb.
 */
export function readModel(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile()) return { problem: "is not a file" };
    if (stat.size > MAX_BYTES) return { problem: "is larger than 20 MB" };
    const bytes = readFileSync(file);
    const whole = bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "glTF" && bytes.readUInt32LE(8) === bytes.length;
    return whole ? { bytes } : { problem: "is not a whole .glb file" };
  } catch (e) {
    return { problem: e.code === "ENOENT" ? "doesn't exist" : `can't be read (${e.code})` };
  }
}
