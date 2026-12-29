// The gate that every path of a cloud session goes through (companion/folders.mjs), on real
// files and links; what only Windows does to a path is also checked without a disk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { createFolders, folderGrant, secretName } from "../../../companion/folders.mjs";
import { createPairing } from "../../../companion/pairing.mjs";
import { openSettings } from "../../../companion/settings.mjs";

const WIN = process.platform === "win32";
const TOKEN = "device-token-for-tests";
/** A folder link: a junction on Windows, which needs no special right. */
const link = (to, at) => symlinkSync(to, at, WIN ? "junction" : "dir");

function setup(t, { except = ["private"], allow = true, ...options } = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "companion-folders-")));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const games = join(dir, "games");
  for (const path of ["games/one/src", "games/private/deep", "games/one/private", "outside", "games-too"]) mkdirSync(join(dir, path), { recursive: true });
  for (const path of ["games/one/src/Main.luau", "games/private/deep/x.txt", "games/one/private/ok.txt", "outside/x.txt", "games-too/x.txt"]) writeFileSync(join(dir, path), "x");
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ token: TOKEN, device: "Home PC" });
  const folders = createFolders({ settings, guarded: [], offHint: " HINT", ...options });
  if (allow) folders.allow(games, except);
  const code = (path, args) => folders.enter(path, args).then(() => "ok", (e) => e.code ?? e);
  return { dir, games, settings, folders, code, main: join(games, "one", "src", "Main.luau") };
}

test("no folder is open until one is allowed, and none for another pairing", async (t) => {
  const { folders, code, settings, games, main } = setup(t, { allow: false });
  assert.equal(await code(main), "NO_FOLDER");
  await assert.rejects(folders.enter(main), /Only the person at the PC can allow one\. HINT$/);
  assert.deepEqual(folders.allow(games, ["private"]), [{ path: games, except: [join(games, "private")] }]);
  assert.equal(await code(main), "ok");
  assert.equal(settings.get().files.grant, folderGrant(TOKEN));

  settings.set({ token: "another" });
  assert.equal(await code(main), "NO_FOLDER");
  settings.set({ token: TOKEN });
  folders.off();
  assert.equal(await code(main), "NO_FOLDER", "off at once, whatever is saved");
  folders.allow(games);
  assert.equal(await code(main), "ok");
  settings.set({ files: { ...settings.get().files, folders: [{ path: games }] } });
  assert.equal(await code(main), "NO_FOLDER", "a list that isn't whole opens nothing");
  settings.set({ token: undefined });
  assert.equal(folders.allow(games), null);
});

test("unpairing and pairing again forget the folders", async (t) => {
  const { settings } = setup(t);
  settings.clearPairing();
  assert.equal(settings.get().files, undefined);
  settings.set({ files: { grant: "x", folders: [] } });
  const answers = [{ code: "ABC", token: "new-token", expires_in: 600 }, { status: "paired", device: { name: "PC" } }];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const paired = new Promise((resolve) => {
    const pairing = createPairing({ settings, onPaired: resolve, fetch: async () => new Response(JSON.stringify(answers.shift())) });
    pairing.start("https://cloud.example").then(() => t.mock.timers.tick(3_000));
  });
  await paired;
  assert.deepEqual([settings.get().token, settings.get().files], ["new-token", undefined]);
});

test("a path outside, left out, or with a refused name is refused", async (t) => {
  const { dir, games, code, main, folders } = setup(t);
  assert.deepEqual({ ...(await folders.enter(main)), refused: 0 }, { path: main, folder: games, exists: true, refused: 0 });
  assert.equal(await code(games), "ok");
  assert.equal(await code(join(games, "one", "new", "deep", "a.luau")), "ok");
  assert.equal((await folders.enter(join(games, "one", "new", "a.luau"))).exists, false);
  assert.equal(await code(join(games, "one", "private", "ok.txt")), "ok", "only the folder that was named is left out");

  for (const path of [dir, join(dir, "outside", "x.txt"), join(dir, "games-too", "x.txt"), join(dir, "nope")]) assert.equal(await code(path), "OUTSIDE", path);
  for (const path of ["private", "private/deep/x.txt", "private/new.txt"]) assert.equal(await code(join(games, path)), "OFF_LIMITS", path);
  for (const path of [`${games}${sep}one${sep}..${sep}..${sep}outside${sep}x.txt`, `${games}${sep}.${sep}one`, `${games}${sep}one${sep}..${sep}private${sep}deep${sep}x.txt`, "one/src/Main.luau", "", undefined, null, 7, ["x"], { toString: () => main }, `${main}\0`, `${games}${sep}${"x".repeat(1_000)}`, `${games}${sep}\ud800`]) {
    assert.equal(await code(path), "BAD_ARGUMENT", JSON.stringify(path));
  }
  assert.equal(await code(join(main, "x.luau")), "NOT_FOUND", "a file is no folder");
  for (const path of [".git", ".git/config", "one/.git", "one/.git/hooks/pre-commit"]) assert.equal(await code(join(games, path)), "OFF_LIMITS", path);
  for (const path of [".env", "one/.env.local", "one/secrets/a.txt", "one/server.pem", "one/.ssh/config"]) assert.equal(await code(join(games, path)), "SECRET_NAME", path);
  for (const path of ["src/Secret/init.luau", "src/Keys/a.luau", "src/auth/a.luau", "src/Tokens/a.luau", "assets/Head/a.luau"]) assert.equal(await code(join(games, path), { write: true }), "ok", path);
  mkdirSync(join(games, "Tokens"));
  assert.equal(await code(join(games, "Tokens")), "ok", "a folder is no file");
  assert.equal(await code(join(games, "one", "tokens")), "SECRET_NAME", "a new file without an ending");
  for (const path of [".claude/settings.json", ".vscode/tasks.json", "one/.husky/pre-commit", "run.bat", "one/x.ps1", "one/HEAD", "one/desktop.ini", "a.lnk", "x.code-workspace"]) {
    assert.equal(await code(join(games, path)), "ok", `read ${path}`);
    assert.equal(await code(join(games, path), { write: true }), "OFF_LIMITS", `write ${path}`);
  }
});

test("a link is followed before the path is judged", async (t) => {
  const { dir, games, code, folders } = setup(t);
  link(join(dir, "outside"), join(games, "one", "out"));
  link(join(games, "private"), join(games, "one", "hidden"));
  link(join(games, "one", "src"), join(games, "one", "near"));
  link(join(dir, "nowhere"), join(games, "one", "dangling"));
  assert.equal(await code(join(games, "one", "out", "x.txt")), "OUTSIDE");
  assert.equal(await code(join(games, "one", "out", "new.txt"), { write: true }), "OUTSIDE");
  assert.equal(await code(join(games, "one", "hidden", "deep", "x.txt")), "OFF_LIMITS");
  assert.equal(await code(join(games, "one", "hidden", "new.txt"), { write: true }), "OFF_LIMITS");
  assert.equal(await code(join(games, "one", "dangling", "new.txt"), { write: true }), "OFF_LIMITS");
  assert.equal(await code(join(games, "one", "dangling"), { write: true }), "OFF_LIMITS");
  assert.equal((await folders.enter(join(games, "one", "near", "Main.luau"))).path, join(games, "one", "src", "Main.luau"));
  mkdirSync(join(games, "one", ".git"));
  link(join(games, "one", ".git"), join(games, "one", "looks-fine"));
  assert.equal(await code(join(games, "one", "looks-fine", "config")), "OFF_LIMITS");
});

test("an allowed folder that was replaced by a link opens nothing; a left-out folder that is a link stays out", async (t) => {
  const { dir, games, code } = setup(t);
  rmSync(join(games, "private"), { recursive: true });
  link(join(games, "one"), join(games, "private")); // what is left out is now elsewhere in the folder
  assert.equal(await code(join(games, "one", "src", "Main.luau")), "OFF_LIMITS");
  renameSync(games, join(dir, "moved"));
  link(join(dir, "outside"), games);
  assert.equal(await code(join(games, "x.txt")), "OUTSIDE");
});

test("allow-folder takes a real folder without programs' settings, and the names of what stays out", (t) => {
  const { dir, games, folders } = setup(t, { allow: false });
  const guarded = createFolders({ settings: openSettings(join(dir, "companion.json")), guarded: [join(games, "one", "src")] });
  const refused = (run, code) => assert.throws(run, (e) => e.code === code);
  for (const folder of [games, join(games, "one"), join(games, "one", "src")]) refused(() => guarded.check(folder), "BAD_ARGUMENT");
  assert.ok(guarded.check(join(dir, "outside")));
  refused(() => folders.check(WIN ? "C:\\" : "/"), "BAD_ARGUMENT");
  refused(() => folders.check(join(dir, "nope")), "NOT_FOUND");
  refused(() => folders.check(join(dir, "outside", "x.txt")), "NOT_FOUND");
  for (const name of ["privat", "..", "../outside", "", join(games, "private")]) refused(() => folders.check(games, [name]), "BAD_ARGUMENT");
  link(games, join(dir, "alias"));
  assert.equal(folders.check(join(dir, "alias")).path, games, "the real path is saved");

  folders.allow(games, ["private"]);
  refused(() => folders.check(join(games, "private")), "BAD_ARGUMENT"); // it would still be left out
  assert.equal(folders.allow(join(dir, "outside")).length, 2);
  assert.deepEqual(folders.allow(games).find((f) => f.path === games).except, [], "allowed again without --except");
  assert.equal(folders.remove(join(dir, "nope")), null);
  assert.deepEqual(folders.remove(games).map((f) => f.path), [join(dir, "outside")]);
  assert.deepEqual(folders.remove(join(dir, "outside")), []);
});

test("this program's own folders can't be allowed", (t) => {
  const { settings } = setup(t, { allow: false });
  const real = createFolders({ settings });
  for (const folder of [process.env.LOCALAPPDATA, process.env.APPDATA, process.env.SystemRoot, process.env.USERPROFILE].filter(Boolean)) {
    assert.throws(() => real.check(folder), /programs keep their settings/, folder);
  }
});

test("Windows: a path that Windows would read as another one is refused as written", async () => {
  // Nothing here reaches the disk: each path is refused by its text alone, or is outside.
  const files = { grant: folderGrant(TOKEN), folders: [{ path: "C:\\games", except: ["C:\\games\\private"] }] };
  const folders = createFolders({ settings: { get: () => ({ token: TOKEN, files }) }, guarded: [], platform: "win32" });
  const code = (path, args) => folders.enter(path, args).then(() => "ok", (e) => e.code);
  for (const path of [
    "\\\\server\\share\\x", "//server/share/x", "\\\\?\\C:\\games\\x", "\\\\.\\C:\\games\\x", "\\??\\C:\\games\\x", "C:games\\x", "C:", "\\games\\x", "/games/x", "file:///C:/games/x",
    "C:\\games\\..\\x", "C:/games/../x", "C:\\games\\private.\\x", "C:\\games\\private \\x", "C:\\games\\a.txt:hidden", "C:\\games\\private::$INDEX_ALLOCATION\\x",
    "C:\\games\\NUL", "C:\\games\\con.txt", "C:\\games\\COM1", "C:\\games\\com¹.log", "C:\\games\\CONIN$", "C:\\games\\a*", "C:\\games\\a?", "C:\\games\\a|b", "C:\\games\\a\nb", "C:\\games\\\"a\"",
  ]) assert.equal(await code(path), "BAD_ARGUMENT", path);
  for (const path of ["C:\\games2\\x", "D:\\games\\x", "C:\\x", "Z:\\share"]) assert.equal(await code(path), "OUTSIDE", path);
  assert.ok(folders.covers("c:\\GAMES\\one") && !folders.covers("C:\\Games\\PRIVATE\\x") && !folders.covers("C:\\gamesx"));
});

test("Windows: case, slashes and short names lead to the same answer", { skip: !WIN && "Windows only" }, async (t) => {
  const { games, code, main, folders } = setup(t);
  assert.equal((await folders.enter(main.toUpperCase())).path, main);
  assert.equal((await folders.enter(main.replaceAll("\\", "/"))).path, main);
  assert.equal(await code(join(games, "PRIVATE", "deep", "x.txt")), "OFF_LIMITS");
  assert.equal(await code(join(games, "One", ".GIT")), "OFF_LIMITS");
  mkdirSync(join(games, "one", "secrets"));
  // Short names may be switched off on a drive; then they are no names at all.
  assert.ok(["SECRET_NAME", "ok"].includes(await code(join(games, "one", "SECRET~1", "a.txt"))));
  assert.ok(["OFF_LIMITS", "ok"].includes(await code(join(games, "PRIVAT~1", "deep", "x.txt"))));
});

test("names that look like a password or key", () => {
  for (const name of [".env", ".env.production", ".ENV", "prod.env", ".envrc", ".npmrc", ".netrc", "_netrc", ".git-credentials", "id_rsa", "id_ed25519.pub", "a.pem", "a.PEM.bak", "x.key", "x.pfx", "x.kdbx",
    "secrets.json", "client_secret.json", "clientSecret.json", "credentials", "credentials.json", "passwords.txt", "my password.txt", "tokens.json", "discord-token.txt", "api_key.txt", "apiKeys.json", "api-key", "service-account.json", "private key.txt", "keys.json", "cookies.txt", "roblosecurity.txt",
    "secrets.luau", "Secret.lua", "credentials.py", "apiKeys.ts", "password.md", "รหัสผ่าน.txt", "opencloud-key.json", "roblox key.txt", "webhook.txt", "auth.json", "secrets-prod.json", "secret-key.txt", ".mcp.json", ".claude.json",
    "www.roblox.com_cookies.txt", "roblox_cookie.txt", "client_secret_123-abc.apps.googleusercontent.com.json", "secrets-roblox.json", "token_discord.txt", "apikey-openai.txt", "server.pem.backup", "server.key.1", ".npmrc.bak", "rootkey.csv", "Secrets.server.luau", "mcp.json"]) assert.ok(secretName(name), name);
  for (const name of ["Main.luau", "PasswordDoor.luau", "Tokens.luau", "TokenShop.luau", "token.png", "SecretRoom.rbxm", "key.png", "keyframes.json", "monkey.json", "package.json", "default.project.json", "README.md", "design tokens.md", "Environment.luau", "keyboard.txt", "KeyBinds.luau", "รหัสห้อง.txt", ".env.example", "Door.Key.luau", "Boss.Key.rbxm", "TokenShop.json", "CookieRecipes.json", "SecretKeyDoor.model.json", "KeyBinds.json", "author.json", "DoorKey.json", "LB_SweeperCookie.json", "SecretDoor.txt.luau", "monkeys.csv"]) assert.ok(!secretName(name), name);
});
