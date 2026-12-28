/**
 * server/cloud/place-shelf.mjs
 * Place files on their way from a cloud session to its PC, in memory. A session gets a link
 * that takes one file; the companion fetches the file with its device token, for the session
 * that sent it.
 */
import { createHash, randomBytes } from "node:crypto";
import { placeKind, placeName } from "../lib/cloud/cloud-places.mjs";
import { WINDOW_LIMITS } from "../studio-windows-tool.mjs";

const MAX_LINKS = 20; // open at once, per account
const MAX_UPLOADS = 1; // being received at once: each may take twice fileBytes of memory

export function createPlaceShelf({ now = Date.now, maxBytes = 2 * WINDOW_LIMITS.fileBytes, fileBytes = WINDOW_LIMITS.fileBytes } = {}) {
  const links = new Map(); // token -> { userId, deviceId, session, name, exp }
  const files = new Map(); // `${deviceId}/${session}/${name}` -> { bytes, sha256, exp }, oldest first
  let receiving = 0;

  function clean() {
    for (const kept of [links, files]) for (const [key, { exp }] of kept) if (exp <= now()) kept.delete(key);
  }
  const held = () => [...files.values()].reduce((sum, { bytes }) => sum + bytes.length, 0);

  return {
    /** A token for one upload; null when the account has too many open. */
    link({ userId, deviceId, session, name }) {
      clean();
      if ([...links.values()].filter((l) => l.userId === userId).length >= MAX_LINKS) return null;
      const token = randomBytes(24).toString("base64url");
      links.set(token, { userId, deviceId, session, name, exp: now() + WINDOW_LIMITS.linkMinutes * 60_000 });
      return token;
    },

    /** Take the link: { receive(bytes), done() }, or { status, error }. It works once, whatever comes of it. */
    take(token) {
      clean();
      const link = links.get(token);
      if (!link) return { status: 404, error: "This link was used or has expired. Ask for another with studio upload." };
      if (receiving >= MAX_UPLOADS) return { status: 503, error: "Another file is being uploaded now. Try the same link again in a minute." };
      links.delete(token);
      receiving++;
      return {
        done() { receiving--; },
        receive(bytes) {
          const kind = placeKind(bytes);
          if (!kind) return { status: 400, error: "This isn't a Roblox place file (.rbxl or .rbxlx). Ask for another link with studio upload." };
          const key = `${link.deviceId}/${link.session}/${link.name}`;
          files.delete(key);
          while (files.size > 0 && held() + bytes.length > maxBytes) files.delete(files.keys().next().value);
          const sha256 = createHash("sha256").update(bytes).digest("hex");
          files.set(key, { bytes, sha256, exp: now() + WINDOW_LIMITS.keepMinutes * 60_000 });
          return { status: 200, file: `${link.name}.${kind}`, bytes: bytes.length, sha256 };
        },
      };
    },

    /** The file `name` that `session` sent to the device: { bytes, sha256 }, or null. */
    get(deviceId, session, name) {
      clean();
      return files.get(`${deviceId}/${session}/${placeName(name)}`) ?? null;
    },

    fileBytes,
    sweep: clean,
  };
}
