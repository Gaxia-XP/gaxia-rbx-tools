/**
 * server/lib/luau/gaxia.mjs
 * `script install_gaxia`: puts the Gaxia packages bundled in server/assets/gaxia
 * (built by tools/gaxia-payload/build.mjs) into the place.
 *
 * Asks the plugin what is installed first (gaxia_status), so an up-to-date place
 * or a refused replace never ships the ~0.8 MB payload; then sends it (gaxia_install).
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const GAXIA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "gaxia");

/** The bundled manifest and payload bytes; throws when missing or not matching its sha256. */
export async function readGaxiaBundle(dir = GAXIA_DIR) {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  const bytes = await readFile(join(dir, "payload.rbxm"));
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== manifest.sha256) throw new Error(`payload.rbxm does not match manifest.json (sha256 ${sha.slice(0, 12)}…, expected ${String(manifest.sha256).slice(0, 12)}…): rebuild with tools/gaxia-payload/build.mjs`);
  return { manifest, bytes };
}

const describe = (m) => ({ bundle: m.bundle, version: m.version, commit: m.commit });

/**
 * @param {{force?: boolean}} a
 * @param {{send: (command: string, payload: object, timeoutMs?: number) => Promise<any>, readBundle?: () => Promise<{manifest: any, bytes: Buffer}>}} io
 */
export async function runGaxiaInstall(a, { send, readBundle = readGaxiaBundle }) {
  let bundle;
  try {
    bundle = await readBundle();
  } catch (e) {
    return { ok: false, error: `Gaxia bundle unavailable: ${e.message}` };
  }
  const { manifest, bytes } = bundle;
  const force = a.force === true;

  const status = await send("gaxia_status", {}, 15_000);
  if (!status || status.error) return { ok: false, step: "status", ...status };
  if (status.installed && !force) {
    if (status.legacy) {
      return {
        ok: false,
        code: "GAXIA_PRESENT",
        error: `This place has Gaxia under its old names (${status.legacy.join(", ")}); the bundled ${manifest.bundle} uses __GaxPkgs and __GaxPkgs_Server. Nothing was changed. Ask the user: force: true removes the old roots and installs the new ones, and then every require of Gaxia_Packages in the game's scripts must change to __GaxPkgs.`,
        installed: status.roots,
        legacy: status.legacy,
      };
    }
    // Up to date only when all four roots are there with this stamp (`complete`); this bundle
    // with a root missing is repaired below without force, since it is the same version.
    if (status.bundle === manifest.bundle && status.complete === true) return { ok: true, status: "up_to_date", ...describe(manifest) };
    if (status.bundle !== manifest.bundle) return {
      ok: false,
      code: "GAXIA_PRESENT",
      error: `This place already has Gaxia packages (${status.bundle ?? "not installed by gaxia-rbx-tools"}); the bundled one is ${manifest.bundle}. Nothing was changed. Ask the user, then call again with force: true to replace them (changes made inside the Gaxia folders are lost).`,
      installed: status.roots,
    };
  }

  const result = await send("gaxia_install", { data: bytes.toString("base64"), bundle: manifest.bundle, force }, 120_000);
  if (!result || result.error) return { ok: false, step: "install", ...result };
  return {
    ...result,
    ...describe(manifest),
    next: 'Require it with require(game:GetService("ReplicatedStorage").__GaxPkgs) (any side) and require(game:GetService("ServerStorage").__GaxPkgs_Server) (server). The API and recipes: the gaxia-packages skill.',
    ...(result.replaced?.some((p) => /Gaxia_Packages/.test(p)) ? { migrate: "The old Gaxia_Packages roots were removed: change every require of Gaxia_Packages / Gaxia_Packages_Server in the game's scripts to __GaxPkgs / __GaxPkgs_Server (explore grep Gaxia_Packages)." } : {}),
  };
}
