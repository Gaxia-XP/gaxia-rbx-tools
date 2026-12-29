/**
 * companion/folders.mjs
 * The folders of this PC that cloud sessions may use, and the one gate every path of theirs
 * goes through (docs/superpowers/specs/2026-12-29-cloud-files-design.md).
 *
 * A path is let through when, as written and again with its links followed, it lies in an
 * allowed folder, in none that was left out, and no part of it has a refused name. As
 * written comes first: a path outside is refused without a look at the disk or the network.
 *
 * The list starts empty. The person at the PC changes it (install.mjs allow-folder), and like
 * the shell's switch it holds a hash of the device token it was given for, so another pairing
 * never finds it. It guards against slips: with shell access on, a command reaches any file.
 */
import { createHash } from "node:crypto";
import { lstatSync, realpathSync, statSync } from "node:fs";
import { lstat, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import nodePath from "node:path";
import { FILE_LIMITS } from "../server/files-tool.mjs";

export class Refusal extends Error {
  constructor(code, message, more = {}) {
    super(message);
    this.code = code;
    this.more = more;
  }
}

/** What allow-folder saves for the pairing that has this device token. */
export const folderGrant = (token) => createHash("sha256").update(`files:${token}`).digest("hex");

// ── names ──

const SECRET_FOLDERS = new Set([".ssh", ".aws", ".azure", ".gnupg", ".kube", ".docker", "secrets", "credentials"]);
const SECRET_FILE = /^\.env|\.env$|^[._](npmrc|netrc|pgpass|pypirc|dockercfg|htpasswd|git-credentials)(\.|$)|^\.?mcp\.json|^\.claude\.json|^id_(rsa|dsa|ecdsa|ed25519)|\.(pem|pfx|p12|ppk|jks|keystore|kdbx|gpg)(\.|$)|\.key(\.(bak|backup|old|orig|save|copy|txt|\d+))?$/i;
const ENV_EXAMPLE = /^\.env\.(example|sample|template)$/i;
// What a data file keeps is told by the last word of its name ("discord-token.txt", "client_secret.json"; not
// "TokenShop.json"), after words that only say which copy it is. The words of SECRET_ANY tell it anywhere.
const SECRET_LAST = /(^| )(secrets?|tokens?|webhooks?|cookies|secret keys?)$|^auth$/;
const SECRET_KEY = /(^|[^a-z])(keys?|cookie)$/i; // "roblox-key.txt"; not "DoorKey.json"
const SECRET_ANY = /(^| )(secrets|credentials?|passwords?|passwd|passphrases?|roblosecurity|(api|root|access|private) ?keys?|client secret|service account)( |$)/;
const SECRET_FIRST = /^(tokens?|secret|cookies?|webhooks?) /; // of a plain text
const PLAIN_TEXT = new Set(["", "txt", "log", "ini", "cfg", "conf", "bak", "old"]);
const COPY_WORDS = /( (backup|bak|copy|old|new|prod|production|dev|staging|test|local))+$/;
const SECRET_THAI = /รหัสผ่าน|พาสเวิร์ด/;
const SECRET_CODE = /^(secrets?|credentials?|passwords?|passwd|roblosecurity|(api|private|access) ?keys?)( (server|client|shared|module))?$/; // the whole name; Tokens.luau is a UI kit's
const DATA_FILE = new Set([...PLAIN_TEXT, "json", "jsonc", "json5", "yml", "yaml", "toml", "config", "csv", "tsv", "xml", "db", "sqlite", "orig", "save", "backup"]);
const TEXT_FILE = new Set(["lua", "luau", "js", "mjs", "cjs", "jsx", "ts", "tsx", "py", "rb", "sh", "md"]);

/** Whether a file of this name looks like it keeps a password or key. Pictures, models and most code are named after parts of a game. */
export function secretName(name) {
  if (ENV_EXAMPLE.test(name)) return false;
  if (SECRET_FILE.test(name)) return true;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const stem = name.slice(0, dot > 0 ? dot : undefined);
  const words = stem.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean).join(" ");
  if (TEXT_FILE.has(ext)) return SECRET_CODE.test(words);
  if (!DATA_FILE.has(ext)) return false;
  return SECRET_LAST.test(words.replace(COPY_WORDS, "")) || SECRET_ANY.test(words) || SECRET_KEY.test(stem) || SECRET_THAI.test(name) || (PLAIN_TEXT.has(ext) && SECRET_FIRST.test(words));
}

// Settings that make a program on the PC run something by itself, and files that run when somebody opens them.
const RUNS_FOLDERS = new Set([".claude", ".codex", ".cursor", ".gemini", ".vscode", ".idea", ".zed", ".devcontainer", ".husky", ".githooks", ".hg"]);
// A file called HEAD is what makes Git take a folder for a repository with settings of its own.
const RUNS_FILE = /^(HEAD|\.gitconfig|\.gitmodules|\.yarnrc\.yml|\.?lefthook(-local)?\.ya?ml|\.pre-commit-config\.yaml|desktop\.ini|autorun\.inf)$|\.(code-workspace|exe|com|scr|pif|dll|cpl|msi|msc|bat|cmd|ps1|psm1|psd1|ps1xml|vbs|vbe|jse|wsf|wsh|hta|reg|lnk|url|scf|library-ms|searchconnector-ms|settingcontent-ms|theme)$/i;

// What Windows would read as another name than the one that was checked: a device, a stream, a dot or space at the end.
const ODD_NAME = /[<>:"|?*\x00-\x1F\x7F]|[. ]$/;
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|(com|lpt)[0-9¹²³])\s*(\.|$)/i;

/** Why no session may open `name` (one part of a path), or null. `write`: change it. `isFile`: it names a file, not a folder. */
function refusedName(name, write, isFile) {
  const lower = name.toLowerCase();
  if (lower === ".git") return ["OFF_LIMITS", "Git's own files are off limits."];
  if (SECRET_FOLDERS.has(lower) || SECRET_FILE.test(name) && !ENV_EXAMPLE.test(name) || (isFile && secretName(name))) return ["SECRET_NAME", `"${name}" has a name like a password or key file, so it is off limits.`];
  if (write && (RUNS_FOLDERS.has(lower) || (isFile && RUNS_FILE.test(name)))) return ["OFF_LIMITS", `"${name}" can make a program on the PC run something, so cloud sessions can't change it.`];
  return null;
}

// ── the list and the gate ──

/** Folders with other programs' or this program's own settings: nothing above or below them can be allowed. */
function programFolders(env = process.env) {
  const { SystemRoot, ProgramFiles, ProgramData, APPDATA, LOCALAPPDATA } = env;
  const home = homedir();
  return [SystemRoot, ProgramFiles, env["ProgramFiles(x86)"], ProgramData, APPDATA, LOCALAPPDATA,
    ...[".gaxia-rbx-tools", ".claude", ".ssh"].map((name) => nodePath.join(home, name))].filter(Boolean);
}

/**
 * `settings` is the companion's; `offHint` ends the refusal while no folder is allowed.
 * `guarded` and `platform` are for tests.
 */
export function createFolders({ settings, offHint = "", guarded = programFolders(), platform = process.platform }) {
  const windows = platform === "win32";
  const path = windows ? nodePath.win32 : nodePath.posix;
  const fold = (p) => (windows ? p.toUpperCase().toLowerCase() : p); // two names that Windows may take for one
  const inside = (parent, child) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  const foldedInside = (parent, child) => inside(fold(parent), fold(child));
  let blocked = false; // off in this run, also when that can't be saved

  const isFolder = (f) => typeof f?.path === "string" && Array.isArray(f.except) && f.except.every((e) => typeof e === "string");

  /** The allowed folders of this pairing: [{ path, except }], both real paths. */
  function list() {
    let saved;
    try { saved = settings.get(); } catch { return []; } // unreadable: none
    const { token, files } = saved;
    if (blocked || !token || files?.grant !== folderGrant(token) || !Array.isArray(files.folders)) return [];
    return files.folders.every(isFolder) ? files.folders : [];
  }

  /** `asked` as one plain full path. Nothing on the disk is looked at. */
  function plain(asked, what = "`path`") {
    const bad = (why) => new Refusal("BAD_ARGUMENT", `${what} ${why}`);
    if (typeof asked !== "string" || asked === "" || asked.length > FILE_LIMITS.pathChars || !asked.isWellFormed()) throw bad("needs the full path of a file or folder on the PC.");
    const root = windows ? /^[A-Za-z]:[\\/]/.exec(asked)?.[0] : asked.startsWith("/") ? "/" : undefined;
    if (!root) throw bad(windows ? "is a full path that starts with a drive, such as C:\\dev\\Roblox\\my-game. Network paths are refused." : "is a full path.");
    const parts = asked.slice(root.length).split(windows ? /[\\/]+/ : /\/+/).filter(Boolean);
    checkParts(parts, bad);
    return path.join(windows ? `${root[0].toUpperCase()}:\\` : "/", ...parts);
  }

  function checkParts(parts, bad) {
    for (const part of parts) {
      if (part === "." || part === "..") throw bad("can't have . or .. in it.");
      if (part.includes("\0") || (windows && (ODD_NAME.test(part) || DEVICE.test(part)))) throw bad(`has a part that is no plain name: ${JSON.stringify(part.slice(0, 80))}.`);
    }
  }

  const partsBelow = (folder, p) => path.relative(folder.path, p).split(path.sep).filter(Boolean);

  /** Every left-out folder, as written and with links followed. One that can't be followed closes the gate. */
  async function leftOut(folders) {
    const out = [];
    for (const e of folders.flatMap((f) => f.except)) {
      out.push(e);
      try { out.push(await realpath(e)); } catch (error) {
        if (error.code !== "ENOENT") throw new Refusal("UNREADABLE", "The PC can't check its left-out folders now, so nothing was opened.");
      }
    }
    return out;
  }

  /** Why `p`, a path below an allowed folder, is refused, or null. `isFile`: its last part names a file. */
  function refusal(p, folder, out, write, isFile) {
    if (out.some((e) => foldedInside(e, p))) return ["OFF_LIMITS", "The person at the PC left this folder out."];
    const parts = partsBelow(folder, p);
    for (const [i, part] of parts.entries()) {
      const refused = refusedName(part, write, isFile && i === parts.length - 1);
      if (refused) return refused;
    }
    return null;
  }

  const outside = (folders, why = "is outside the folders that the person at the PC allowed") => new Refusal("OUTSIDE",
    `This path ${why}: ${folders.map((f) => f.path).join(", ")}. Only they can add one, on the PC.`);

  function need() {
    const folders = list();
    if (folders.length > 0) return folders;
    throw new Refusal("NO_FOLDER", `No folder on this PC is open to cloud sessions. Only the person at the PC can allow one.${offHint}`);
  }

  /**
   * The gate. Resolves with { path, folder, exists, refused } for a path that may be opened:
   * `path` has no link in it, `folder` is the allowed one it is in, and `refused(child, isFile)`
   * says why a path below it, link free too, can't be read. Throws a Refusal for any other.
   */
  async function enter(asked, { write = false } = {}) {
    const folders = need();
    const written = plain(asked);
    const by = folders.find((f) => foldedInside(f.path, written));
    if (!by) throw outside(folders);
    const out = await leftOut(folders);
    const first = refusal(written, by, out, write, false); // whether it is a file shows below
    if (first) throw new Refusal(...first);

    let base = written;
    let real;
    const rest = [];
    for (;;) {
      try {
        real = await realpath(base);
        break;
      } catch (e) {
        if (!["ENOENT", "ENOTDIR"].includes(e.code)) throw new Refusal("UNREADABLE", `The PC can't open this path (${e.code}).`);
      }
      // A link to nowhere is there, though what it names isn't: a file made through it would land there.
      if (await lstat(base).then(() => true, () => false)) throw new Refusal("OFF_LIMITS", "This path goes through a link that leads nowhere.");
      if (path.dirname(base) === base) throw new Refusal("UNREADABLE", "The PC can't find this drive now.");
      rest.unshift(path.basename(base));
      base = path.dirname(base);
    }
    const full = path.join(real, ...rest);
    // Exactly, not folded: both sides are written as the disk has them.
    const home = folders.find((f) => inside(f.path, full));
    if (!home || (await realpath(home.path).catch(() => null)) !== home.path) throw outside(folders, "leads through a link out of the folders that the person at the PC allowed");
    const isFolder = (await stat(real)).isDirectory();
    const second = refusal(full, home, out, write, rest.length > 0 || !isFolder);
    if (second) throw new Refusal(...second);
    if (rest.length > 0 && !isFolder) throw new Refusal("NOT_FOUND", "A part of this path is a file, not a folder.");
    return { path: full, folder: home.path, exists: rest.length === 0, refused: (child, isFile) => refusal(child, home, out, false, isFile) };
  }

  /** Whether `p` lies in an allowed folder and in none left out, by its text alone; names don't count. For Git's own folder, which `enter` refuses. */
  const covers = (p) => {
    const folders = list();
    return folders.some((f) => foldedInside(f.path, p)) && !folders.some((f) => f.except.some((e) => foldedInside(e, p)));
  };

  // ── for the person at the PC ──

  function save(folders) {
    const { token } = settings.get();
    settings.set({ files: folders.length > 0 ? { grant: folderGrant(token), folders } : undefined });
  }

  /** The real path of a folder that is there. */
  function existing(asked) {
    const written = plain(asked, "The folder");
    let real;
    try { real = realpathSync.native(written); } catch (e) { throw new Refusal("NOT_FOUND", `${written} can't be opened (${e.code}).`); }
    plain(real, "The folder"); // a drive letter can stand for a network folder
    if (!statSync(real).isDirectory()) throw new Refusal("NOT_FOUND", `${real} is not a folder.`);
    return real;
  }

  const followed = (p) => { try { return realpathSync.native(p); } catch { return p; } };

  /** What allow would save: { path, except }, checked. Changes nothing. */
  function check(asked, except = []) {
    const folder = existing(asked);
    if (path.dirname(folder) === folder) throw new Refusal("BAD_ARGUMENT", "A whole drive can't be allowed. Pick a folder.");
    for (const g of guarded.map(followed)) {
      if (foldedInside(folder, g) || foldedInside(g, folder)) throw new Refusal("BAD_ARGUMENT", `${folder} can't be allowed: programs keep their settings in ${g}.`);
    }
    const bad = (why) => new Refusal("BAD_ARGUMENT", `--except ${why}`);
    const left = except.map((name) => {
      const parts = String(name).split(windows ? /[\\/]+/ : /\/+/).filter(Boolean);
      checkParts(parts, bad);
      if (parts.length === 0 || path.isAbsolute(String(name))) throw bad("takes the name of a folder in the allowed one.");
      const full = path.join(folder, ...parts);
      try { lstatSync(full); } catch { throw bad(`names ${full}, which isn't there. Check the spelling.`); }
      return full;
    });
    const others = list().filter((f) => fold(f.path) !== fold(folder));
    const over = others.flatMap((f) => f.except).find((e) => foldedInside(e, folder));
    if (over) throw new Refusal("BAD_ARGUMENT", `${folder} is in ${over}, which was left out. Allow the folder above it again without that --except first.`);
    return { path: folder, except: left };
  }

  return {
    list,
    enter,
    covers,
    check,

    /** Allow a folder for the pairing of now; the same folder again replaces what was left out. Returns the list, or null with no pairing. */
    allow(asked, except) {
      const folder = check(asked, except);
      if (!settings.get().token) return null;
      const others = list().filter((f) => fold(f.path) !== fold(folder.path));
      save([...others, folder]);
      blocked = false;
      return list();
    },

    /** Returns the list, or null when the folder wasn't on it. */
    remove(asked) {
      const written = plain(asked, "The folder");
      const before = list();
      const after = before.filter((f) => fold(f.path) !== fold(written) && fold(f.path) !== fold(followed(written)));
      if (after.length === before.length) return null;
      save(after);
      return list();
    },

    /** None at once, whatever becomes of the settings: only allow() opens one again. */
    off() { blocked = true; },
  };
}
