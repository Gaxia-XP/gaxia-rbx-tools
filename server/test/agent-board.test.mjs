// hooks/agent-board.mjs: two sessions in two worktrees of one repo share a board.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../hooks/agent-board.mjs");
const HOOKS = path.resolve(path.dirname(SCRIPT), "hooks.json");
let root, main, wt;
const home = () => path.join(root, "home"); // non-git boards live under the home folder

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });
/** Run the board as session `sid`; `input` goes to stdin for hooks. */
function board(sid, cwd, args, input, extraEnv = {}) {
  const env = { ...process.env, USERPROFILE: home(), HOME: home(), CLAUDE_CODE_SESSION_ID: sid, ...extraEnv };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  delete env.AGENT_BOARD_SESSION_ID;
  if (extraEnv.AGENT_BOARD_SESSION_ID) env.AGENT_BOARD_SESSION_ID = extraEnv.AGENT_BOARD_SESSION_ID;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd, input: input ? JSON.stringify(input) : "", encoding: "utf8", env,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const pretool = (sid, cwd, tool_name, tool_input) => board(sid, cwd, ["hook", "pretool"], { session_id: sid, cwd, tool_name, tool_input });

before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agent-board-")));
  main = path.join(root, "main");
  wt = path.join(root, "wt");
  fs.mkdirSync(main);
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "init");
  git(main, "worktree", "add", "-q", "-b", "feat", wt);
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test("hooks.json wires the three hooks to the script", () => {
  const h = JSON.parse(fs.readFileSync(HOOKS, "utf8")).hooks;
  for (const ev of ["SessionStart", "UserPromptSubmit", "PreToolUse"]) {
    assert.match(h[ev][0].hooks[0].command, /\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/agent-board\.mjs" hook (session|prompt|pretool)$/);
  }
  assert.match(h.PreToolUse[0].matcher, /Edit/);
});

test("session hook teaches the rule with the script's own path", () => {
  const r = board("s0", main, ["hook", "session"], {});
  assert.equal(r.code, 0);
  assert.match(r.out, /not SendMessage/);
  assert.ok(r.out.includes(SCRIPT.replace(/\\/g, "/")));
});

test("claims, notes and clashes across worktrees", () => {
  assert.match(board("aaaa11", main, ["claim", "server/lib/**", "git:main", "--why", "refactor"]).out, /^claimed [0-9a-f]{6}/);
  board("aaaa11", main, ["note", "merged", "#1"]);

  // B, in the other worktree, sees both on its first prompt, then nothing new.
  const first = board("bbbb22", wt, ["hook", "prompt"], { session_id: "bbbb22", cwd: wt });
  assert.match(first.out, /server\/lib\/\*\*, git:main \(refactor\)/);
  assert.match(first.out, /merged #1/);
  assert.equal(board("bbbb22", wt, ["hook", "prompt"], { session_id: "bbbb22", cwd: wt }).out, "");

  // An edit under A's claim is stopped once, then goes through.
  const file = path.join(wt, "server", "lib", "new", "x.mjs");
  const stop = pretool("bbbb22", wt, "Write", { file_path: file });
  assert.equal(stop.code, 2);
  assert.match(stop.err, /another session has claimed this/);
  assert.equal(pretool("bbbb22", wt, "Write", { file_path: file }).code, 0);

  // Unclaimed files, the owner's own edits and unrelated commands pass.
  assert.equal(pretool("bbbb22", wt, "Edit", { file_path: path.join(wt, "server", "libx.mjs") }).code, 0);
  assert.equal(pretool("aaaa11", main, "Edit", { file_path: path.join(main, "server", "lib", "a.mjs") }).code, 0);
  assert.equal(pretool("bbbb22", wt, "Bash", { command: "ls -la" }).code, 0);

  // git:main guards pushes to main.
  assert.equal(pretool("bbbb22", wt, "Bash", { command: "git push origin main" }).code, 2);

  // A release and a note reach B through the pretool hook.
  board("aaaa11", main, ["release"]);
  board("aaaa11", main, ["note", "all yours"]);
  const news = pretool("bbbb22", wt, "Edit", { file_path: path.join(wt, "README.md") });
  assert.equal(news.code, 0);
  assert.match(JSON.parse(news.out).hookSpecificOutput.additionalContext, /all yours/);

  const read = board("bbbb22", wt, ["read"]).out;
  assert.match(read, /Active claims: none/);
});

test("CLI calls use the session id the SessionStart hook saved", () => {
  const envFile = path.join(root, "env.sh");
  board(undefined, main, ["hook", "session"], { session_id: "eeee55" }, { CLAUDE_CODE_SESSION_ID: undefined, CLAUDE_ENV_FILE: envFile });
  assert.match(fs.readFileSync(envFile, "utf8"), /^export AGENT_BOARD_SESSION_ID=eeee55$/m);
  const cliEnv = { CLAUDE_CODE_SESSION_ID: undefined, AGENT_BOARD_SESSION_ID: "eeee55" };
  board(undefined, main, ["claim", "tools/**"], null, cliEnv);
  // The claimer's own edit (hook input session_id) is not stopped; another session's is.
  assert.equal(pretool("eeee55", main, "Edit", { file_path: path.join(main, "tools", "a.mjs") }).code, 0);
  assert.equal(pretool("ffff66", wt, "Edit", { file_path: path.join(wt, "tools", "a.mjs") }).code, 2);
  board(undefined, main, ["release"], null, cliEnv);
  assert.equal(pretool("ffff66", wt, "Edit", { file_path: path.join(wt, "tools", "b.mjs") }).code, 0);
  // Without any id the CLI refuses rather than guessing one.
  assert.equal(board(undefined, main, ["read"], null, { CLAUDE_CODE_SESSION_ID: undefined }).code, 1);
});

test("git global options before the command are still seen", () => {
  board("gggg77", main, ["claim", "git:main"]);
  assert.equal(pretool("hhhh88", root, "Bash", { command: `git -C "${wt}" push origin main` }).code, 2);
  assert.equal(pretool("kkkk11", wt, "Bash", { command: "git -c core.pager=cat --no-pager commit -m x main" }).code, 2);
  assert.equal(pretool("hhhh88", wt, "Bash", { command: "git -C . status" }).code, 0);
  board("gggg77", main, ["release"]);
});

test("outside git, a claim at the project root covers its subfolders", () => {
  const proj = path.join(root, "plain");
  fs.mkdirSync(path.join(proj, "src", "deep"), { recursive: true });
  board("iiii99", proj, ["claim", "src/**"]);
  assert.equal(pretool("jjjj00", proj, "Write", { file_path: path.join(proj, "src", "deep", "f.txt") }).code, 2);
  assert.equal(pretool("jjjj00", proj, "Write", { file_path: path.join(proj, "other.txt") }).code, 0);
});

test("expired claims stop nobody", () => {
  board("cccc33", main, ["claim", "docs/**", "--ttl", "0m"]);
  assert.equal(pretool("dddd44", wt, "Edit", { file_path: path.join(wt, "docs", "a.md") }).code, 0);
});

test("a hook never blocks on bad input", () => {
  const r = spawnSync(process.execPath, [SCRIPT, "hook", "pretool"], { input: "not json", encoding: "utf8" });
  assert.equal(r.status, 0);
});
