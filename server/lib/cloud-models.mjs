/**
 * server/lib/cloud-models.mjs
 * The only files on the PC a cloud session can make and use: models that
 * blender_export export writes and asset import reads. The session gives a plain
 * name; the PC's own servers turn it into a file in this one folder, and no answer
 * carries the folder's path.
 */
import { closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";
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

/** What is wrong with the exported `file`, else null. A cut-off export isn't a whole .glb. */
export function modelProblem(file) {
  let fd;
  try {
    if (!lstatSync(file).isFile()) return "is not a file";
    fd = openSync(file, "r");
    const header = Buffer.alloc(12);
    const read = readSync(fd, header, 0, 12, 0);
    const whole = read === 12 && header.toString("latin1", 0, 4) === "glTF" && header.readUInt32LE(8) === fstatSync(fd).size;
    return whole ? null : "is not a whole .glb file";
  } catch (e) {
    return e.code === "ENOENT" ? "doesn't exist" : `can't be read (${e.code})`;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** `text` without the folder's path, however its separators are written or escaped. */
export function hideFolder(text, env) {
  const parts = modelFolder(env).split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.replace(new RegExp(`${parts.join("[\\\\/]+")}[\\\\/]*`, "gi"), "");
}
