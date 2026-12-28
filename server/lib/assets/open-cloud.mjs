/**
 * server/lib/assets/open-cloud.mjs
 * Roblox Open Cloud Assets API client (zero deps; global fetch/FormData/Blob, Node 18+).
 * uploadAsset: multipart POST /assets/v1/assets. The asset type and content type
 * come from the file extension (inferAssetType), or an explicit assetType
 * (e.g. "Animation" for a .rbxm KeyframeSequence). pollOperation: GET the
 * operation until done:true, return response.assetId. The x-api-key never
 * reaches a log.
 */
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { redactHeaders } from "../broker/http-bridge.mjs";

// extension → [default assetType, content type]
const TYPES = {
  png: ["Decal", "image/png"],
  jpg: ["Decal", "image/jpeg"],
  jpeg: ["Decal", "image/jpeg"],
  bmp: ["Decal", "image/bmp"],
  tga: ["Decal", "image/tga"],
  mp3: ["Audio", "audio/mpeg"],
  ogg: ["Audio", "audio/ogg"],
  wav: ["Audio", "audio/wav"],
  flac: ["Audio", "audio/flac"],
  fbx: ["Model", "model/fbx"],
  glb: ["Model", "model/gltf-binary"],
  gltf: ["Model", "model/gltf+json"],
  obj: ["Model", "model/obj"],
  rbxm: ["Model", "model/x-rbxm"],
  rbxmx: ["Model", "model/x-rbxm"],
};

export const ASSET_TYPES = ["Model", "Decal", "Audio", "Animation"];

/**
 * Infer the Open Cloud assetType and content type for a file.
 * @param {string} filePath
 * @param {string} [assetType] explicit override (Model | Decal | Audio | Animation)
 * @returns {{assetType: string, contentType: string, ext: string}}
 */
export function inferAssetType(filePath, assetType) {
  const ext = (String(filePath).split(".").pop() || "").toLowerCase();
  const known = TYPES[ext];
  if (!known) {
    throw new Error(`unsupported file type .${ext} (use png/jpg/bmp/tga, mp3/ogg/wav/flac, fbx/glb/gltf/obj, rbxm)`);
  }
  const type = assetType || known[0];
  if (!ASSET_TYPES.includes(type)) throw new Error(`unknown asset_type ${type} (${ASSET_TYPES.join(", ")})`);
  if (type === "Animation" && ext !== "rbxm" && ext !== "rbxmx") {
    throw new Error("an Animation upload must be a .rbxm/.rbxmx file");
  }
  return { assetType: type, contentType: known[1], ext };
}

function logErr(scope, headers, msg) {
  // Headers are scrubbed before logging — x-api-key must never appear.
  console.error(`[open-cloud] ${scope}: ${msg} (headers: ${JSON.stringify(redactHeaders(headers))})`);
}

/** Why a request never left this PC. */
const NOT_SENT = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"];
/** The same for a TLS connection that never came to be: a certificate that Node refuses, or no agreement on the protocol. */
const NO_TLS = /CERT|^UNABLE_TO_|^INVALID_(CA|PURPOSE)$|^PATH_LENGTH_EXCEEDED$|^HOSTNAME_MISMATCH$|^ERR_SSL_.*(VERSION|PROTOCOL|HANDSHAKE|PACKET_LENGTH)/;

/** Whether an upload that got no answer can have reached Roblox. With several addresses, `errors` has one of each. */
function isSent({ code = "", syscall, message = "", errors = [] } = {}) {
  const isConnecting = syscall === "connect" || (errors.length > 0 && errors.every((one) => one.syscall === "connect"));
  return !(isConnecting || NOT_SENT.includes(code) || NO_TLS.test(code) || message.includes("before secure TLS connection was established"));
}

/** An error with `unanswered`: it was sent, and what Roblox did with it isn't known. */
export async function uploadAsset({ apiKey, creatorId, creatorType = "User", filePath, displayName, description = "", assetType, bytes, baseUrl = "https://apis.roblox.com" }) {
  if (!apiKey) throw new Error("missing apiKey");
  // fetch would quote such a key in its error.
  if (!/^[\x21-\x7e]+$/.test(apiKey)) throw new Error("ROBLOX_OPEN_CLOUD_API_KEY has spaces, line breaks, or non-ASCII characters inside it: copy the key again from the Creator Dashboard.");
  if (!creatorId) throw new Error("missing creatorId");
  const { assetType: type, contentType } = inferAssetType(filePath, assetType);
  bytes ??= await readFile(filePath);
  if (bytes.length > 20 * 1024 * 1024) throw new Error(`file ${bytes.length}B exceeds 20MB Open Cloud cap`);

  const creator = creatorType === "Group" ? { groupId: String(creatorId) } : { userId: String(creatorId) };
  const request = { assetType: type, displayName: String(displayName || basename(filePath)).slice(0, 50), description, creationContext: { creator } };

  const form = new FormData();
  form.append("request", JSON.stringify(request));
  form.append("fileContent", new Blob([bytes], { type: contentType }), basename(filePath));

  const headers = { "x-api-key": apiKey };
  const unanswered = (error) => {
    throw Object.assign(error, isSent(error.cause) && { unanswered: true });
  };
  const res = await fetch(`${baseUrl}/assets/v1/assets`, { method: "POST", headers, body: form }).catch(unanswered);
  if (!res.ok) {
    logErr("upload", headers, `HTTP ${res.status}`);
    const text = await res.text().catch(() => "");
    // A server that fails says nothing about what it has done.
    throw Object.assign(new Error(`upload failed: HTTP ${res.status} ${text.slice(0, 200)}`), { status: res.status, ...(res.status >= 500 && { unanswered: true }) });
  }
  const json = await res.json().catch(unanswered);
  const operationId = json.operationId || (json.path || "").split("/").pop();
  if (!operationId) throw Object.assign(new Error(`no operationId in upload response: ${JSON.stringify(json)}`), { unanswered: true });
  return { operationId, path: json.path, assetType: type };
}

export async function pollOperation({ apiKey, operationId, baseUrl = "https://apis.roblox.com", maxAttempts = 20, initialDelayMs = 1000 }) {
  const headers = { "x-api-key": apiKey };
  let delay = initialDelayMs;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, delay));
    const res = await fetch(`${baseUrl}/assets/v1/operations/${operationId}`, { headers });
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      delay = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(delay * 2, 15000);
      continue;
    }
    if (!res.ok) {
      logErr("poll", headers, `HTTP ${res.status}`);
      throw Object.assign(new Error(`poll failed: HTTP ${res.status}`), { status: res.status });
    }
    const json = await res.json();
    if (json.done) {
      if (json.error) throw Object.assign(new Error(`operation failed: ${JSON.stringify(json.error)}`), { failed: true });
      const assetId = json.response && json.response.assetId;
      if (!assetId) throw new Error(`done but no assetId: ${JSON.stringify(json)}`);
      return { assetId: String(assetId) };
    }
    delay = Math.min(delay * 1.5, 8000);
  }
  throw new Error(`operation ${operationId} not done after ${maxAttempts} polls`);
}

const ENV_NAMES = ["ROBLOX_OPEN_CLOUD_API_KEY", "ROBLOX_OPEN_CLOUD_CREATOR_ID", "ROBLOX_OPEN_CLOUD_CREATOR_TYPE"];

const queryUserEnv = () => execFileSync(`${process.env.SystemRoot || "C:\\Windows"}\\System32\\reg.exe`,
  ["query", "HKCU\\Environment", "/f", "ROBLOX_OPEN_CLOUD_", "/v"],
  { encoding: "utf8", windowsHide: true, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });

/**
 * Some launchers (the Claude desktop app's own chats, Codex) start the server without the
 * user's variables. When `env` has none of the three, they come from the Windows user
 * environment. One that is set, even to "", keeps them all as given: a key is never paired
 * with another source's creator. A cloud session gets none (see importCredsEnv).
 */
export function fillOpenCloudEnv(env = process.env, { platform = process.platform, query = queryUserEnv } = {}) {
  if (platform !== "win32" || env.ROBLOX_MCP_SESSION_KIND === "cloud" || ENV_NAMES.some((name) => env[name] !== undefined)) return;
  let listing;
  try {
    listing = query();
  } catch {
    return; // reg.exe exits 1 when no such variable is set
  }
  for (const line of listing.split(/\r?\n/)) {
    const [, name, value] = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(\S.*)$/.exec(line) ?? [];
    if (ENV_NAMES.includes(name?.toUpperCase())) env[name.toUpperCase()] = value.trim();
  }
}

/** Open Cloud credentials from the environment, or null when not configured. */
export function openCloudCreds(env = process.env) {
  const apiKey = (env.ROBLOX_OPEN_CLOUD_API_KEY || "").trim();
  const creatorId = (env.ROBLOX_OPEN_CLOUD_CREATOR_ID || "").trim();
  if (!apiKey || !creatorId) return null;
  return { apiKey, creatorId, creatorType: (env.ROBLOX_OPEN_CLOUD_CREATOR_TYPE || "User").trim() || "User" };
}

/**
 * `creds` for an asset that goes into the open place (its plugin_info): a group's place can't load
 * a user's asset, so there the group owns the upload. Any other place keeps the configured creator.
 */
export function credsForPlace(creds, place) {
  const id = Number(place?.creator_id);
  if (!/(^|\.)Group$/.test(String(place?.creator_type ?? "")) || !(id > 0)) return creds;
  return { ...creds, creatorId: String(id), creatorType: "Group" };
}

// A cloud session's server gets the key under names that only asset import reads: upload,
// publish, monetize and store search find no key there.
const IMPORT_ENV = { apiKey: "ROBLOX_MCP_IMPORT_KEY", creatorId: "ROBLOX_MCP_IMPORT_CREATOR_ID", creatorType: "ROBLOX_MCP_IMPORT_CREATOR_TYPE" };

/** What the companion gives a cloud session's server; {} when `env` has no credentials. */
export function importCredsEnv(env = process.env) {
  const creds = openCloudCreds(env);
  return creds ? Object.fromEntries(Object.entries(IMPORT_ENV).map(([field, name]) => [name, creds[field]])) : {};
}

/** The credentials importCredsEnv gave, or null. They leave `env`, so no child process gets them. */
export function takeImportCreds(env = process.env) {
  const creds = Object.fromEntries(Object.entries(IMPORT_ENV).map(([field, name]) => [field, env[name]]));
  for (const name of Object.values(IMPORT_ENV)) delete env[name];
  return creds.apiKey && creds.creatorId ? creds : null;
}
