/**
 * server/lib/assets/design.mjs
 * The `design` tool: a local reference board. Fetches images (or a page's main
 * images) from the web, generates concept images (the user's Flow program,
 * Codex CLI and agy; OpenAI or Gemini with an API key), draws sketches and pixel art
 * (lib/studio/png.mjs), and keeps everything in
 * ROBLOX_MCP_REFS_DIR with a small manifest so the model can refer back by name.
 *
 * Network safety: only http(s) URLs. A host is resolved when the socket
 * connects, and the connection is refused if any address is loopback, private,
 * link-local, or otherwise non-public (IPv4 hidden in IPv6 forms included), so
 * a page can't make this server poke the local broker or the LAN, and a second
 * DNS answer can't rebind it there. Redirects are followed manually (max 5) and
 * re-checked; each download is time-limited and capped while it streams.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, basename, extname } from "node:path";
import { homedir } from "node:os";
import { lookup } from "node:dns/promises";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { pipeline } from "node:stream";
import { renderPixels, renderShapes, sniffImageType, imageSize } from "../studio/png.mjs";
import { agyImage, findAgy } from "./agy-image.mjs";
import { codexImage } from "./codex-image.mjs";
import { flowImage } from "./flow-image.mjs";

const MAX_DOWNLOAD = 12 * 1024 * 1024;      // bytes per file
const FETCH_TIMEOUT_MS = 20_000;            // per request, headers and body
const MAX_RETURN = 3_700_000;               // raw bytes per image returned to the model (~5 MB base64)
const VIEWABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const EXT = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg", "image/avif": ".avif", "image/bmp": ".bmp" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) gaxia-rbx-tools-design/8";

// ── storage ────────────────────────────────────────────────────────────────

export function refsDir(env = process.env) {
  if (env.ROBLOX_MCP_REFS_DIR) return resolve(env.ROBLOX_MCP_REFS_DIR);
  const base = env.LOCALAPPDATA || join(homedir(), ".local", "share");
  return join(base, "Roblox-MCP", "refs");
}

function manifestPath(dir) { return join(dir, "refs.json"); }

export function loadManifest(dir = refsDir()) {
  try {
    const m = JSON.parse(readFileSync(manifestPath(dir), "utf8"));
    return Array.isArray(m.items) ? m : { items: [] };
  } catch {
    return { items: [] };
  }
}

function saveManifest(m, dir) {
  writeFileSync(manifestPath(dir), JSON.stringify(m, null, 2));
}

export function slug(s, fallback = "ref") {
  const out = String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return out || fallback;
}

// Save bytes under a unique name and record them in the manifest.
export function saveRef({ bytes, mime, name, source, note, kind }, dir = refsDir()) {
  mkdirSync(dir, { recursive: true });
  const m = loadManifest(dir);
  const taken = new Set(m.items.map((i) => i.name));
  let base = slug(name, kind || "ref");
  let unique = base;
  for (let n = 2; taken.has(unique); n++) unique = `${base}-${n}`;
  const file = join(dir, unique + (EXT[mime] || ".bin"));
  writeFileSync(file, bytes);
  const size = imageSize(bytes);
  const entry = {
    name: unique, file, mime, kind: kind || "reference", source: source || null, note: note || null,
    width: size?.width ?? null, height: size?.height ?? null, bytes: bytes.length, created: new Date().toISOString(),
  };
  m.items.push(entry);
  saveManifest(m, dir);
  return entry;
}

// A board entry by name or by its file path. With `savedOnly: false`, a path
// that isn't on the board is returned as an ad-hoc entry.
function findRef({ name, path }, dir = refsDir(), { savedOnly = false } = {}) {
  const m = loadManifest(dir);
  if (name) {
    const hit = m.items.find((i) => i.name === name) || m.items.find((i) => i.name === slug(name));
    if (hit) return hit;
  }
  if (path) {
    const abs = resolve(path);
    const hit = m.items.find((i) => resolve(i.file) === abs);
    if (hit || savedOnly) return hit || null;
    return { name: basename(abs), file: abs };
  }
  return null;
}

// ── result helpers ─────────────────────────────────────────────────────────

function imageBlock(bytes, mime) {
  return { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: mime };
}
const text = (v) => ({ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) });
const fail = (msg) => ({ content: [text(msg)], isError: true });

function describeEntry(e, extra = {}) {
  return { name: e.name, file: e.file, size: e.width ? `${e.width}x${e.height}` : undefined, source: e.source || undefined, note: e.note || undefined, ...extra };
}

// ── network guard ──────────────────────────────────────────────────────────

// Never fetched: this host, private networks, link-local, CGNAT, multicast,
// and reserved or documentation ranges.
const BLOCKED_V4 = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) BLOCKED_V4.addSubnet(addr, prefix, "ipv4");

const BLOCKED_V6 = new net.BlockList();
for (const [addr, prefix] of [
  ["::", 96],          // unspecified, loopback, IPv4-compatible
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64],       // discard
  ["2001::", 32],      // Teredo
  ["2001:db8::", 32],  // documentation
  ["fc00::", 7],       // unique local
  ["fe80::", 10],      // link-local
  ["fec0::", 10],      // site-local (deprecated)
  ["ff00::", 8],       // multicast
]) BLOCKED_V6.addSubnet(addr, prefix, "ipv6");

// The 16 bytes of an IPv6 address ("::ffff:7f00:1", "::ffff:127.0.0.1", ...).
function ipv6Bytes(ip) {
  let s = ip.toLowerCase().split("%")[0];
  let tail = null;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (dotted) {
    tail = dotted.slice(1).map(Number);
    s = s.slice(0, dotted.index) + "0:0";
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : null;
  const groups = rest === null ? head : [...head, ...Array(Math.max(0, 8 - head.length - rest.length)).fill("0"), ...rest];
  if (groups.length !== 8) return null;
  const bytes = [];
  for (const g of groups) {
    const v = parseInt(g, 16);
    if (!/^[0-9a-f]{1,4}$/.test(g) || Number.isNaN(v)) return null;
    bytes.push(v >> 8, v & 0xff);
  }
  if (tail) bytes.splice(12, 4, ...tail);
  return bytes;
}

// The IPv4 address inside an IPv6 one: mapped (::ffff:a.b.c.d), compatible
// (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d), or 6to4 (2002:aabb:ccdd::).
function embeddedIPv4(b) {
  const zero = (from, to) => b.slice(from, to).every((x) => x === 0);
  const at = (i) => b.slice(i, i + 4).join(".");
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return at(12);
  if (zero(0, 12)) return at(12);
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return at(12);
  if (b[0] === 0x20 && b[1] === 0x02) return at(2);
  return null;
}

export function isPrivateAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return BLOCKED_V4.check(ip, "ipv4");
  if (family === 6) {
    const bytes = ipv6Bytes(ip);
    if (!bytes) return true;
    const v4 = embeddedIPv4(bytes);
    if (v4 !== null && BLOCKED_V4.check(v4, "ipv4")) return true;
    return BLOCKED_V6.check(ip.split("%")[0], "ipv6");
  }
  return true; // not an IP address
}

// Scheme and host checks that need no DNS (IP-literal hosts are checked here).
function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`not a valid URL: ${raw}`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http and https URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) throw new Error(`refusing to fetch a local address (${host})`);
  if (net.isIP(host) && isPrivateAddress(host)) throw new Error(`refusing to fetch a private/local address (${host})`);
  return u;
}

async function checkAddresses(host, resolver) {
  const addrs = await resolver(host, { all: true });
  if (!addrs || !addrs.length) throw new Error(`can't resolve ${host}`);
  const bad = addrs.find((a) => isPrivateAddress(a.address));
  if (bad) throw new Error(`refusing to fetch a private/local address (${host} → ${bad.address})`);
  return addrs.map((a) => ({ address: a.address, family: a.family || net.isIP(a.address) }));
}

export async function assertPublicUrl(raw, resolver = lookup) {
  const u = checkUrl(raw);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!net.isIP(host)) await checkAddresses(host, resolver);
  return u;
}

// DNS lookup for sockets: resolves, refuses private answers, and hands the
// socket exactly the addresses it checked, so there is no second lookup to rebind.
function guardedLookup(resolver) {
  return (hostname, options, callback) => {
    if (typeof options === "function") { callback = options; options = {}; }
    checkAddresses(hostname, resolver).then(
      (list) => (options && options.all ? callback(null, list) : callback(null, list[0].address, list[0].family)),
      (err) => callback(err),
    );
  };
}

// GET over node:http(s) with the guarded lookup and no connection reuse.
function guardedGet(url, { headers, signal, resolver }) {
  return new Promise((done, fail) => {
    const u = new URL(url);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method: "GET", headers, signal, agent: false, lookup: guardedLookup(resolver) }, (res) => {
      const enc = String(res.headers["content-encoding"] || "").toLowerCase();
      const decoder = enc === "gzip" || enc === "x-gzip" ? zlib.createGunzip()
        : enc === "deflate" ? zlib.createInflate()
        : enc === "br" ? zlib.createBrotliDecompress() : null;
      done({
        status: res.statusCode,
        headers: { get: (n) => { const v = res.headers[n.toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(", ") : v; } },
        body: decoder ? pipeline(res, decoder, () => {}) : res,
      });
    });
    req.on("error", fail);
    req.end();
  });
}

// Read a body stream, failing as soon as it passes `maxBytes` or `signal`
// aborts (even if the stream itself ignores the signal).
async function readCapped(body, maxBytes, url, signal) {
  if (!body) return Buffer.alloc(0);
  const it = body[Symbol.asyncIterator]();
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(new Error("aborted"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  aborted.catch(() => {});
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await Promise.race([it.next(), aborted]);
      if (done) break;
      total += value.length;
      if (total > maxBytes) throw new Error(`${url} is larger than ${maxBytes} bytes`);
      chunks.push(Buffer.from(value));
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    Promise.resolve(it.return?.()).catch(() => {}); // cancel the stream
  }
  return Buffer.concat(chunks, total);
}

// GET with manual, re-checked redirects. The timeout covers the body too, and
// the size cap applies while the body streams. `fetchImpl` (tests) bypasses the
// connect-time address pinning, so its hosts are checked with `resolver` first.
export async function safeFetch(url, { accept = "*/*", maxBytes = MAX_DOWNLOAD, timeoutMs = FETCH_TIMEOUT_MS, fetchImpl, resolver = lookup } = {}) {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    if (fetchImpl) await assertPublicUrl(current, resolver);
    else checkUrl(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers = { "user-agent": UA, accept, "accept-encoding": "gzip, deflate, br" };
      const res = fetchImpl
        ? await fetchImpl(current, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": UA, accept } })
        : await guardedGet(current, { headers, signal: ctrl.signal, resolver });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (location) {
        current = new URL(location, current).toString();
        continue;
      }
      if (res.status < 200 || res.status > 299) throw new Error(`HTTP ${res.status} from ${current}`);
      const len = Number(res.headers.get("content-length"));
      if (Number.isFinite(len) && len > maxBytes) throw new Error(`${current} is ${len} bytes (limit ${maxBytes})`);
      const body = await readCapped(res.body, maxBytes, current, ctrl.signal);
      return { url: current, contentType: (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), body };
    } catch (e) {
      if (ctrl.signal.aborted) throw new Error(`${current} took longer than ${timeoutMs / 1000} s`);
      throw e;
    } finally {
      clearTimeout(timer);
      ctrl.abort(); // closes the connection and any body left unread
    }
  }
  throw new Error("too many redirects");
}

// ── HTML → candidate image URLs ────────────────────────────────────────────

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&#x2f;/gi, "/").replace(/&#47;/g, "/").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/**
 * Pull likely "main" images from an HTML page: og/twitter images first, then
 * <img> (largest srcset entry, skipping icons, svgs, data URIs, and tiny sizes).
 */
export function extractImageUrls(html, baseUrl, max = 4) {
  const out = [];
  const seen = new Set();
  const add = (u) => {
    if (!u) return;
    u = decodeEntities(u);
    if (u.startsWith("data:")) return;
    let abs;
    try { abs = new URL(u, baseUrl).toString(); } catch { return; }
    if (!/^https?:/i.test(abs)) return;
    if (/\.svg(\?|$)/i.test(abs) || /(sprite|icon|logo|avatar|favicon|pixel|spacer|badge)/i.test(abs)) return;
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push(abs);
  };
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const prop = (attr(tag, "property") || attr(tag, "name") || "").toLowerCase();
    if (["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src"].includes(prop)) add(attr(tag, "content"));
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    if ((attr(tag, "rel") || "").toLowerCase() === "image_src") add(attr(tag, "href"));
  }
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const w = Number(attr(tag, "width")), h = Number(attr(tag, "height"));
    if ((w && w < 120) || (h && h < 120)) continue;
    const srcset = attr(tag, "srcset") || attr(tag, "data-srcset");
    if (srcset) {
      const best = srcset.split(",").map((part) => {
        const [u, d] = part.trim().split(/\s+/);
        return { u, n: parseFloat(d) || 1 };
      }).sort((a, b) => b.n - a.n)[0];
      if (best) { add(best.u); continue; }
    }
    add(attr(tag, "data-src") || attr(tag, "data-original") || attr(tag, "src"));
  }
  return out.slice(0, max);
}

// ── actions ────────────────────────────────────────────────────────────────

function viewBlocks(entries) {
  const blocks = [];
  for (const e of entries) {
    if (!VIEWABLE.has(e.mime)) continue;
    const bytes = readFileSync(e.file);
    if (bytes.length > MAX_RETURN) continue;
    blocks.push(imageBlock(bytes, e.mime));
  }
  return blocks;
}

export async function designFetch(a, deps = {}) {
  const max = Math.max(1, Math.min(8, Math.round(Number(a.max_images) || 4)));
  const dir = deps.dir || refsDir();
  let first;
  try {
    first = await safeFetch(a.url, { accept: "text/html,image/*;q=0.9,*/*;q=0.5", ...deps });
  } catch (e) {
    return fail(`design fetch: ${e.message}`);
  }
  const saved = [];
  const skipped = [];
  const keep = (res, i) => {
    const mime = sniffImageType(res.body) || (res.contentType.startsWith("image/") ? res.contentType : null);
    if (!mime) { skipped.push({ url: res.url, reason: "not an image" }); return; }
    const entry = saveRef({ bytes: res.body, mime, name: a.name ? (i ? `${a.name}-${i + 1}` : a.name) : basename(new URL(res.url).pathname, extname(new URL(res.url).pathname)), source: res.url, note: a.note, kind: "reference" }, dir);
    saved.push(entry);
  };
  if (sniffImageType(first.body) || first.contentType.startsWith("image/")) {
    keep(first, 0);
  } else {
    const html = first.body.toString("utf8");
    const urls = extractImageUrls(html, first.url, max);
    if (!urls.length) return fail(`design fetch: no usable images found on ${first.url}. Try a direct image URL.`);
    for (let i = 0; i < urls.length; i++) {
      try {
        keep(await safeFetch(urls[i], { accept: "image/*", ...deps }), saved.length);
      } catch (e) {
        skipped.push({ url: urls[i], reason: e.message });
      }
    }
  }
  if (!saved.length) return fail(`design fetch: nothing saved. ${JSON.stringify(skipped).slice(0, 600)}`);
  const blocks = viewBlocks(saved);
  const notShown = saved.filter((e) => !VIEWABLE.has(e.mime) || e.bytes > MAX_RETURN).map((e) => e.name);
  return {
    content: [
      text({ saved: saved.map((e) => describeEntry(e)), skipped: skipped.length ? skipped : undefined, not_shown: notShown.length ? notShown : undefined }),
      ...blocks,
    ],
  };
}

// Flow comes first for a user who set its program up, then Codex (on their ChatGPT plan),
// then agy (on their Google plan). An API key bills every image, so one that happens to be
// set is never used until someone names its provider. A provider that was named has no backup.
export function pickProvider(explicit, env = process.env) {
  const want = (explicit || env.ROBLOX_MCP_IMAGE_PROVIDER || "").toLowerCase();
  const openai = (env.OPENAI_API_KEY || "").trim();
  const gemini = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
  if (want === "openai") return openai ? { provider: "openai", key: openai } : { error: "OPENAI_API_KEY is not set" };
  if (want === "gemini") return gemini ? { provider: "gemini", key: gemini } : { error: "GEMINI_API_KEY is not set" };
  const script = (env.ROBLOX_MCP_FLOW_CLI || "").trim();
  if (want === "flow") return script ? { provider: "flow", script } : { error: "ROBLOX_MCP_FLOW_CLI is not set" };
  if (want === "codex" || want === "agy") return { provider: want };
  return script ? { provider: "flow", script, backups: ["codex", "agy"] } : { provider: "codex", backups: ["agy"] };
}

const shapeOf = (size) => (size === "1536x1024" ? "landscape 3:2" : size === "1024x1536" ? "portrait 2:3" : "square 1:1");
const ratioOf = (size) => shapeOf(size).split(" ")[1];

// The bytes of saved board images. Only those go to a provider, never other files.
function boardImages(names, dir) {
  return (names || []).map((r) => {
    const hit = findRef({ name: r, path: r }, dir, { savedOnly: true });
    if (!hit || !existsSync(hit.file)) throw new Error(`reference not on the design board: ${r} (design list shows the saved ones; save new ones with design fetch or design sketch)`);
    const bytes = readFileSync(hit.file);
    const mime = sniffImageType(bytes);
    if (!mime) throw new Error(`reference ${r} is not an image`);
    return { bytes, mime, ext: EXT[mime] };
  });
}

export function buildOpenAIRequest(prompt, size, env = process.env) {
  return {
    url: "https://api.openai.com/v1/images/generations",
    body: { model: env.ROBLOX_MCP_OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare", prompt, size: size || "1024x1024", n: 1 },
  };
}

export function buildGeminiRequest(prompt, size, refs = [], env = process.env) {
  const model = env.ROBLOX_MCP_GEMINI_IMAGE_MODEL || "gemini-nano-banana-3";
  const parts = [
    ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.bytes.toString("base64") } })),
    { text: `${prompt}\n\nImage format: ${shapeOf(size)}.` },
  ];
  return {
    model,
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    body: { contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } },
  };
}

// The error for a failed provider call. When the provider says the model is
// retired or unknown, it also names the model and the env var that changes it.
function providerError(label, status, error, model, envVar) {
  const said = `${label} HTTP ${status}: ${error?.message || "request failed"}`;
  const badModel = status === 404 || error?.code === "model_not_found" || (status === 400
    && (error?.param === "model" || /\bmodel\b.*(does not exist|not found|deprecated|retired|shut ?down|no longer)/i.test(error?.message || "")));
  if (!badModel) return new Error(said);
  return new Error(`${said} The image model "${model}" looks retired or unknown, or this key can't use it. Tell the user (a subagent: report it): they can set ${envVar} to a current ${label} image model in the environment that launches Claude Code.`);
}

export async function designGenerate(a, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetchImpl || fetch;
  const dir = deps.dir || refsDir(env);
  const pick = pickProvider(a.provider, env);
  if (pick.error) return fail(`design generate: ${pick.error}`);
  let { provider } = pick;
  let bytes, mime, note;
  const failed = [];
  try {
    const references = provider === "openai" ? [] : boardImages(a.references, dir); // OpenAI's request takes none
    const job = { prompt: a.prompt, shape: shapeOf(a.size), references };
    const plans = {
      flow: () => flowImage({ ...job, script: pick.script, ratio: ratioOf(a.size) }, { ...deps, env }),
      codex: () => {
        const odd = references.findIndex((r) => !VIEWABLE.has(r.mime)); // Codex would leave it out without a word
        if (odd >= 0) throw new Error(`Codex can't read the reference ${a.references[odd]} (${references[odd].mime}); it takes PNG, JPEG, GIF and WebP`);
        return codexImage(job, deps);
      },
      agy: () => agyImage(job, { ...deps, env }),
    };
    if (plans[provider]) {
      const agy = deps.agy !== undefined ? deps.agy : findAgy(env);
      const backups = (pick.backups || []).filter((p) => p !== "agy" || agy);
      for (provider of [provider, ...backups]) {
        try {
          bytes = await plans[provider]();
          break;
        } catch (e) {
          failed.push(e.message.replace(/[.\s]+$/, ""));
        }
      }
      if (!bytes) throw new Error(failed.join(". "));
    } else if (provider === "openai") {
      const req = buildOpenAIRequest(a.prompt, a.size, env);
      const res = await fetchImpl(req.url, {
        method: "POST",
        headers: { authorization: `Bearer ${pick.key}`, "content-type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw providerError("OpenAI", res.status, json?.error, req.body.model, "ROBLOX_MCP_OPENAI_IMAGE_MODEL");
      const b64 = json?.data?.[0]?.b64_json;
      if (!b64) throw new Error("OpenAI returned no image");
      bytes = Buffer.from(b64, "base64");
      note = json?.data?.[0]?.revised_prompt;
    } else if (provider === "gemini") {
      const req = buildGeminiRequest(a.prompt, a.size, references, env);
      const res = await fetchImpl(req.url, {
        method: "POST",
        headers: { "x-goog-api-key": pick.key, "content-type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw providerError("Gemini", res.status, json?.error, req.model, "ROBLOX_MCP_GEMINI_IMAGE_MODEL");
      // Thinking models may send draft images and notes first, marked as thoughts.
      const parts = (json?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought);
      const img = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
      if (!img) {
        const said = parts.map((p) => p.text).filter(Boolean).join(" ").slice(0, 300);
        throw new Error(`Gemini returned no image${said ? `: ${said}` : ""}`);
      }
      const inline = img.inlineData || img.inline_data;
      bytes = Buffer.from(inline.data, "base64");
      note = parts.map((p) => p.text).filter(Boolean).join(" ").slice(0, 300) || undefined;
    }
  } catch (e) {
    if (pick.key) return fail(`design generate: ${e.message}`);
    return fail(`design generate: ${e.message.replace(/[.\s]+$/, "")}. No API key was used. Tell the user the cause and the other ways to get the image first (a subagent: report it); design fetch and design sketch are weaker stand-ins. provider=openai or gemini bills their API key per image: only when they pick it.`);
  }
  mime = sniffImageType(bytes) || "image/png";
  const entry = saveRef({ bytes, mime, name: a.name || a.prompt.slice(0, 40), source: `${provider}: ${a.prompt.slice(0, 200)}`, note: a.note, kind: "concept" }, dir);
  const fallback = failed.length ? `${failed.join(". ")}, so ${provider === "agy" ? "agy made this one on the Google" : "Codex made this one on the ChatGPT"} plan. Tell the user why (a subagent: report it).` : undefined;
  return { content: [text({ saved: describeEntry(entry, { provider, fallback, model_note: note }) }), ...viewBlocks([entry])] };
}

export function designSketch(a, deps = {}) {
  const dir = deps.dir || refsDir();
  let r;
  try {
    r = Array.isArray(a.pixels) && a.pixels.length
      ? renderPixels(a.pixels, a.palette, a.scale ?? 16, a.background && a.background !== "transparent" ? a.background : null)
      : renderShapes(a.shapes, { width: a.width ?? 512, height: a.height ?? 512, background: a.background ?? "white" });
  } catch (e) {
    return fail(`design sketch: ${e.message}`);
  }
  const entry = saveRef({ bytes: r.png, mime: "image/png", name: a.name || "sketch", source: "sketch", note: a.note, kind: a.pixels ? "pixel-art" : "sketch" }, dir);
  const info = describeEntry(entry, {
    grid: r.grid, unknown_palette_keys: r.unknown && r.unknown.length ? r.unknown : undefined,
    problems: r.problems && r.problems.length ? r.problems : undefined,
  });
  return { content: [text({ saved: info }), imageBlock(r.png, "image/png")] };
}

export function designList(deps = {}) {
  const dir = deps.dir || refsDir();
  const m = loadManifest(dir);
  return { content: [text({ dir, count: m.items.length, items: m.items.map((e) => describeEntry(e, { kind: e.kind })) })] };
}

export function designShow(a, deps = {}) {
  const dir = deps.dir || refsDir();
  const hit = findRef({ name: a.name, path: a.path }, dir);
  if (!hit || !existsSync(hit.file)) return fail(`design show: no saved reference ${a.name || a.path}. Use design list.`);
  const bytes = readFileSync(hit.file);
  const mime = sniffImageType(bytes);
  if (!mime || !VIEWABLE.has(mime)) return fail(`design show: ${hit.file} is ${mime || "not an image"}; only png/jpeg/gif/webp can be shown.`);
  if (bytes.length > MAX_RETURN) return fail(`design show: ${hit.file} is too large to show (${bytes.length} bytes).`);
  return { content: [text(describeEntry({ ...hit, mime })), imageBlock(bytes, mime)] };
}
