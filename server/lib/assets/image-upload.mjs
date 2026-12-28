import { credsForPlace, pollOperation, uploadAsset } from "./open-cloud.mjs";

/**
 * Uploads to Roblox for the open place, as the one who must own them there: asset upload, asset import, animation publish
 * and ui convert.
 *
 * @typedef {(command: string, payload: object, timeoutMs: number) => Promise<any>} Send
 * @typedef {{ type: "Group" | "User", id: string }} Owner
 * @typedef {{ filePath: string, displayName?: string, description?: string, assetType?: string, bytes?: Buffer }} File
 * @typedef {{ owner: Owner,
 *   upload: (file: File, onStarted?: (operationId: string) => void) => Promise<{ assetId: string, assetType: string, owner: Owner }>,
 *   resume: (operationId: string) => Promise<{ assetId: string }>, imageOf: (decalId: string) => Promise<{ image: string } | { error: string, message?: string, hint?: string }> }} Uploader
 *   `upload` waits for the asset's id, and tells `onStarted` before that what to `resume` when the wait ends early. An
 *   error with `failed` is Roblox's no to that upload; after any other one it can still come through. One with
 *   `unanswered`: it was sent, and Roblox didn't say that it has it. `status` is the HTTP status that ended the wait. `imageOf`: the id that an ImageLabel shows, or what Studio says instead
 */

export const NOT_CONFIGURED = "Open Cloud isn't configured: set ROBLOX_OPEN_CLOUD_API_KEY and ROBLOX_OPEN_CLOUD_CREATOR_ID (and ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group for a group) in the Windows user environment (on another system, where this server is started), then restart the app that runs it.";

/** Asks Studio for the image in a decal: `{ image_id }`, or `{ error }`; null with no Studio. @param {Send | null} send */
export const askImage = async (send, decalId) => (send ? send("resolve_image_id", { decal_id: Number(decalId) }, 60_000) : null);

/**
 * @param {{ configured: ReturnType<typeof import("./open-cloud.mjs").openCloudCreds>, send: Send | null }} from
 *   `send` reaches the Studio with the open place; null when none is connected, and then the configured creator owns it all
 * @returns {Promise<Uploader | { problem: object }>} a problem when there is no key, or Studio doesn't say who owns the
 *   place: then nothing may be uploaded
 */
export async function openUploader({ configured, send }) {
  if (!configured) return { problem: { error: NOT_CONFIGURED } };
  let creds = configured;
  if (send) {
    const place = await send("plugin_info", {}, 8_000);
    if (!place || place.error || place.fanout) return { problem: { ...place, error: `Nothing was uploaded: Studio didn't say who owns the open place (${place?.error ?? "no single Studio answered"}).` } };
    if (typeof place.creator_type !== "string") return { problem: { error: "Nothing was uploaded: the Studio plugin is too old to say who owns the open place. Run the gaxia-rbx-tools:setup skill (or sync-plugin.ps1), then reload the plugin in Studio." } };
    creds = credsForPlace(configured, place);
  }
  const owner = { type: creds.creatorType, id: creds.creatorId };
  /** Says why a key that works elsewhere is refused for a group's place. */
  const explained = async (work) => {
    try {
      return await work();
    } catch (error) {
      if (creds !== configured && /HTTP 40[0-4]/.test(error.message)) error.message += `. The open place belongs to group ${owner.id}, so the upload goes to that group: the Open Cloud key must be allowed to create assets for it.`;
      throw error;
    }
  };
  const resume = (operationId) => explained(() => pollOperation({ ...creds, operationId }));
  return {
    owner,
    resume,
    async upload(file, onStarted) {
      const { operationId, assetType } = await explained(() => uploadAsset({ ...creds, ...file }));
      onStarted?.(operationId);
      return { assetId: (await resume(operationId)).assetId, assetType, owner };
    },
    async imageOf(decalId) {
      const answer = await askImage(send, decalId);
      return answer?.image_id ? { image: String(answer.image_id) } : { error: "Studio gave no image id", ...answer };
    },
  };
}
