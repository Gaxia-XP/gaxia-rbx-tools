// The Open Cloud key for a server whose launcher (the desktop app, Codex) didn't pass it on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillOpenCloudEnv, openCloudCreds } from "../../lib/assets/open-cloud.mjs";

const REG = [
  "", "HKEY_CURRENT_USER\\Environment",
  "    ROBLOX_OPEN_CLOUD_API_KEY    REG_SZ    abc+/=",
  "    Roblox_Open_Cloud_Creator_Id    REG_SZ    7",
  "    ROBLOX_OPEN_CLOUD_CREATOR_TYPE    REG_EXPAND_SZ    Group",
  "    ROBLOX_OPEN_CLOUD_API_KEY_OLD    REG_SZ    old",
  "", "End of search: 4 match(es) found.", "",
].join("\r\n");
const none = () => assert.fail("the registry must not be read");
const fill = (env, query = () => REG, platform = "win32") => { fillOpenCloudEnv(env, { platform, query }); return env; };

test("fillOpenCloudEnv takes the Windows user's variables when the launcher passed none", () => {
  const env = fill({ PATH: "x" });
  assert.deepEqual(env, { PATH: "x", ROBLOX_OPEN_CLOUD_API_KEY: "abc+/=", ROBLOX_OPEN_CLOUD_CREATOR_ID: "7", ROBLOX_OPEN_CLOUD_CREATOR_TYPE: "Group" });
  assert.deepEqual(openCloudCreds(env), { apiKey: "abc+/=", creatorId: "7", creatorType: "Group" });
});

test("fillOpenCloudEnv never mixes: one variable from the launcher, even empty, keeps the registry out", () => {
  for (const env of [{ ROBLOX_OPEN_CLOUD_API_KEY: "own" }, { ROBLOX_OPEN_CLOUD_API_KEY: "" }, { ROBLOX_OPEN_CLOUD_CREATOR_ID: "9" }]) {
    assert.deepEqual(fill({ ...env }, none), env);
  }
});

test("fillOpenCloudEnv gives a cloud session nothing, and does nothing outside Windows", () => {
  assert.deepEqual(fill({ ROBLOX_MCP_SESSION_KIND: "cloud" }, none), { ROBLOX_MCP_SESSION_KIND: "cloud" });
  assert.deepEqual(fill({}, none, "linux"), {});
});

test("fillOpenCloudEnv: no such variables, an empty one, or no reg.exe leave the environment as it is", () => {
  assert.deepEqual(fill({}, () => { throw new Error("exit 1"); }), {});
  assert.deepEqual(fill({}, () => "    ROBLOX_OPEN_CLOUD_API_KEY    REG_SZ    \r\n"), {});
});

// Running it for real would read this PC's own key, so only the call is pinned.
test("server.mjs fills the environment after a cloud session's import key left it", () => {
  const src = readFileSync(new URL("../../server.mjs", import.meta.url), "utf8");
  assert.match(src, /takeImportCreds\(\) : null;\r?\nfillOpenCloudEnv\(\);/);
});
