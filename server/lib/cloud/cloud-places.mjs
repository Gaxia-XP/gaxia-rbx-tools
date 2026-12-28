/**
 * server/lib/cloud/cloud-places.mjs
 * What the cloud and the companion both check of a place file that a cloud session sends:
 * its plain name and its first bytes.
 */
import { modelName } from "./cloud-models.mjs";

const BINARY = Buffer.from("<roblox!\x89\xff\r\n\x1a\n", "latin1");
const XML = /^(?:\uFEFF)?\s*(?:<\?xml[^>]*>\s*)?<roblox[\s>]/;

/** The place's name in `value` ("arena", "arena.rbxl"), null when it isn't a plain name. */
export const placeName = (value) => (typeof value === "string" ? modelName(value.replace(/\.rbxlx?$/i, "")) : null);

/** "rbxl" or "rbxlx" by what the file holds, null when it is no Roblox file. */
export function placeKind(bytes) {
  if (bytes.subarray(0, BINARY.length).equals(BINARY)) return "rbxl";
  return XML.test(bytes.toString("utf8", 0, 512)) ? "rbxlx" : null;
}
