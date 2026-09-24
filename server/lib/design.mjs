/**
 * server/lib/design.mjs
 * The `design` tool: a local reference board. Fetches images (or a page's main
 * images) from the web, generates concept images through OpenAI or Gemini,
 * draws sketches and pixel art (lib/png.mjs), and keeps everything in
 * ROBLOX_MCP_REFS_DIR with a small manifest so the model can refer back by name.
 *
 * Network safety: only http(s) URLs, every hop's host is resolved and rejected
 * if it points at a loopback/private/link-local address (so a page can't make
 * this server poke the local broker or the LAN), redirects are followed
 * manually (max 5), and downloads are capped.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, basename, extname } from "node:path";
import { homedir } from "node:os";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { renderPixels, renderShapes, sniffImageType, imageSize } from "./png.mjs";

const MAX_DOWNLOAD = 12 * 1024 * 1024;      // bytes per file
const MAX_RETURN = 3_700_000;               // raw bytes per image returned to the model (~5 MB base64)
const VIEWABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const EXT = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg", "image/avif": ".avif", "image/bmp": ".bmp" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) roblox-mcp-design/7";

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

function findRef({ name, path }, dir = refsDir()) {
  const m = loadManifest(dir);
  if (name) {
    const hit = m.items.find((i) => i.name === name) || m.items.find((i) => i.name === slug(name));
    if (hit) return hit;
  }
  if (path) {
    const abs = resolve(path);
    return m.items.find((i) => resolve(i.file) === abs) || { name: basename(abs), file: abs };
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

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) return true; // link-local
    if (v.startsWith("fc") || v.startsWith("fd")) return true; // unique local
    if (v.startsWith("ff")) return true; // multicast
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return false;
  }
  return true;
}

export async function assertPublicUrl(raw, resolver = lookup) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`not a valid URL: ${raw}`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http and https URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) throw new Error(`refusing to fetch a local address (${host})`);
  const addrs = net.isIP(host) ? [{ address: host }] : await resolver(host, { all: true });
  if (!addrs.length) throw new Error(`can't resolve ${host}`);
  for (const a of addrs) {
    if (isPrivateAddress(a.address)) throw new Error(`refusing to fetch a private/local address (${host} → ${a.address})`);
  }
  return u;
}

// fetch with manual, re-validated redirects and a size cap.
export async function safeFetch(url, { accept = "*/*", maxBytes = MAX_DOWNLOAD, fetchImpl = fetch, resolver = lookup } = {}) {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    await assertPublicUrl(current, resolver);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    let res;
    try {
      res = await fetchImpl(current, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": UA, accept } });
    } finally {
      clearTimeout(timer);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${current}`);
    const len = Number(res.headers.get("content-length"));
    if (Number.isFinite(len) && len > maxBytes) throw new Error(`${current} is ${len} bytes (limit ${maxBytes})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`${current} is larger than ${maxBytes} bytes`);
    return { url: current, contentType: (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), body: buf };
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

export function pickProvider(explicit, env = process.env) {
  const want = (explicit || env.ROBLOX_MCP_IMAGE_PROVIDER || "").toLowerCase();
  const openai = (env.OPENAI_API_KEY || "").trim();
  const gemini = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
  if (want === "openai") return openai ? { provider: "openai", key: openai } : { error: "OPENAI_API_KEY is not set" };
  if (want === "gemini") return gemini ? { provider: "gemini", key: gemini } : { error: "GEMINI_API_KEY is not set" };
  if (openai) return { provider: "openai", key: openai };
  if (gemini) return { provider: "gemini", key: gemini };
  return { error: "no image provider configured: set OPENAI_API_KEY or GEMINI_API_KEY in the environment that launches Claude Code (optional ROBLOX_MCP_IMAGE_PROVIDER=openai|gemini). Meanwhile, use design fetch (web references) or design sketch." };
}

export function buildOpenAIRequest(prompt, size, env = process.env) {
  return {
    url: "https://api.openai.com/v1/images/generations",
    body: { model: env.ROBLOX_MCP_OPENAI_IMAGE_MODEL || "gpt-image-1", prompt, size: size || "1024x1024", n: 1 },
  };
}

export function buildGeminiRequest(prompt, size, refs = [], env = process.env) {
  const model = env.ROBLOX_MCP_GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
  const aspect = size === "1536x1024" ? "landscape 3:2" : size === "1024x1536" ? "portrait 2:3" : "square 1:1";
  const parts = [
    ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.bytes.toString("base64") } })),
    { text: `${prompt}\n\nImage format: ${aspect}.` },
  ];
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    body: { contents: [{ role: "user", parts }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } },
  };
}

export async function designGenerate(a, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetchImpl || fetch;
  const dir = deps.dir || refsDir(env);
  const pick = pickProvider(a.provider, env);
  if (pick.error) return fail(`design generate: ${pick.error}`);
  let bytes, mime, note;
  try {
    if (pick.provider === "openai") {
      const req = buildOpenAIRequest(a.prompt, a.size, env);
      const res = await fetchImpl(req.url, {
        method: "POST",
        headers: { authorization: `Bearer ${pick.key}`, "content-type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${json?.error?.message || "request failed"}`);
      const b64 = json?.data?.[0]?.b64_json;
      if (!b64) throw new Error("OpenAI returned no image");
      bytes = Buffer.from(b64, "base64");
      note = json?.data?.[0]?.revised_prompt;
    } else {
      const refs = [];
      for (const r of a.references || []) {
        const hit = findRef({ name: r, path: existsSync(String(r)) ? r : undefined }, dir);
        if (!hit || !existsSync(hit.file)) throw new Error(`reference not found: ${r}`);
        const b = readFileSync(hit.file);
        refs.push({ bytes: b, mime: sniffImageType(b) || "image/png" });
      }
      const req = buildGeminiRequest(a.prompt, a.size, refs, env);
      const res = await fetchImpl(req.url, {
        method: "POST",
        headers: { "x-goog-api-key": pick.key, "content-type": "application/json" },
        body: JSON.stringify(req.body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${json?.error?.message || "request failed"}`);
      const parts = json?.candidates?.[0]?.content?.parts || [];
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
    return fail(`design generate: ${e.message}`);
  }
  mime = sniffImageType(bytes) || "image/png";
  const entry = saveRef({ bytes, mime, name: a.name || a.prompt.slice(0, 40), source: `${pick.provider}: ${a.prompt.slice(0, 200)}`, note: a.note, kind: "concept" }, dir);
  return { content: [text({ saved: describeEntry(entry, { provider: pick.provider, model_note: note }) }), ...viewBlocks([entry])] };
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
