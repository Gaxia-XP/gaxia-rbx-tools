import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs, { existsSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tryLock, waitForLock } from "../../lib/htmlui/lock.mjs";

const lockFile = () => join(mkdtempSync(join(tmpdir(), "htmlui-lock-")), "x.lock");

test("one at a time in this process: a second waits for the first, or gives up", async () => {
  const file = lockFile();
  const release = tryLock(file);
  assert.deepEqual([tryLock(file), await waitForLock(file, 20)], [null, null]);
  const second = waitForLock(file, 5_000);
  release();
  (await second)();
  assert.equal(existsSync(file), false);
});

test("another process holds it until it lets go or dies", { timeout: 20_000 }, async (t) => {
  const file = lockFile();
  const child = spawn(process.execPath, ["--input-type=module", "-e", `
    import { tryLock } from ${JSON.stringify(new URL("../../lib/htmlui/lock.mjs", import.meta.url).href)};
    tryLock(${JSON.stringify(file)});
    console.log("held");
    setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill());
  await once(child.stdout, "data");
  assert.equal(await waitForLock(file, 20), null);
  // SIGKILL: it can't clean up, so its file stays.
  child.kill("SIGKILL");
  await once(child, "exit");
  assert.equal(existsSync(file), true);
  (await waitForLock(file, 5_000))();
});

test("a lock whose holder died is let go, also when another program has got its pid since", (t) => {
  const file = lockFile();
  const wasTouched = (seconds) => utimesSync(file, Date.now() / 1000 - seconds, Date.now() / 1000 - seconds);
  // A process that lives, and never took it.
  writeFileSync(file, String(process.ppid));
  assert.deepEqual([tryLock(file, { beats: true }), existsSync(file)], [null, true]);
  wasTouched(120);
  // Without a beat nobody can tell: it stays.
  assert.deepEqual([tryLock(file), existsSync(file)], [null, true]);
  assert.deepEqual([tryLock(file, { beats: true }), existsSync(file)], [null, false]);
  // One that is held is touched all the time.
  t.mock.timers.enable({ apis: ["setInterval"] });
  const release = tryLock(file, { beats: true });
  wasTouched(120);
  t.mock.timers.tick(5_000);
  assert.ok(Date.now() - statSync(file).mtimeMs < 30_000);
  assert.deepEqual([tryLock(file, { beats: true }), existsSync(file)], [null, true]);
  release();
  // Let go, it isn't touched, and another can have it.
  t.mock.timers.tick(5_000);
  assert.equal(existsSync(file), false);
});

test("a lock that is just being deleted (EPERM on Windows) is tried again; a folder that can't be written is an error", (t) => {
  const { openSync } = fs;
  t.after(() => {
    fs.openSync = openSync;
    syncBuiltinESMExports();
  });
  const refusing = (times) => {
    fs.openSync = (...args) => {
      times -= 1;
      if (times >= 0) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      return openSync(...args);
    };
    syncBuiltinESMExports();
  };
  refusing(2);
  tryLock(lockFile())();
  refusing(Infinity);
  assert.throws(() => tryLock(lockFile()), { code: "EPERM" });
});
