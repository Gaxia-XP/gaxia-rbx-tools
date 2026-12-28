import { closeSync, openSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";

// Lock files: one holder at a time, over all server processes on this machine.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

/** Makes the file, which must not be there. Windows answers EPERM for a moment while another process deletes it. */
function openNew(file) {
  for (let tries = 0; ; tries += 1) {
    try {
      return openSync(file, "wx");
    } catch (error) {
      if (error.code !== "EPERM" || tries === 20) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

/** How often a holder that beats touches its lock, and after how long without that the lock is one left behind, in ms. */
const BEAT = 5_000;
const LEFT = 60_000;

/**
 * Takes a lock: a file holding the pid that took it. Returns its release, null while somebody has it.
 * @param {string} file
 * @param {{ beats?: boolean }} [options] `beats`: the holder touches the file as long as it lives. A pid alone can belong to
 *   another program by now, and that one's lock would never be free again. Only for what two may have after all: a PC that
 *   slept wakes up with an old lock.
 */
export function tryLock(file, { beats = false } = {}) {
  try {
    const fd = openNew(file);
    writeSync(fd, String(process.pid));
    closeSync(fd);
    const beat = beats && setInterval(() => {
      try {
        utimesSync(file, new Date(), new Date());
      } catch {} // the next beat tries again
    }, BEAT).unref();
    const release = () => {
      clearInterval(beat);
      rmSync(file, { force: true });
      process.off("exit", release);
    };
    process.on("exit", release);
    return release;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // A run that died without letting go leaves its lock behind. The next try gets it.
    try {
      const holder = Number(readFileSync(file, "utf8").trim());
      const isOld = beats && Date.now() - statSync(file).mtimeMs > LEFT;
      if (isOld || (holder && holder !== process.pid && !alive(holder))) unlinkSync(file);
    } catch {} // it was let go in the meantime
    return null;
  }
}

/** The same, trying for `ms`. @param {string} file @param {number} ms */
export async function waitForLock(file, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const release = tryLock(file);
    if (release || Date.now() >= end) return release;
    await sleep(Math.min(200, ms));
  }
}
