/**
 * companion/pairing.mjs
 * Pairing this PC with the cloud, asked for from the island: the cloud gives a code that
 * the person approves on the web, and its token becomes this device's, kept in the
 * settings. A code waits in memory only: one still pending when the companion restarts
 * is forgotten, and the person asks for a new one.
 */
import { hostname } from "node:os";

const POLL_MS = 3_000;
const CODE_MS = 10 * 60_000;
const ANSWER_MS = 15_000; // one request to the cloud
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const MESSAGES = {
  badServer: "The cloud address must be https://host or https://host:port.",
  noAnswer: "The cloud didn't answer the pairing request. Try again.",
  expired: "The code expired. Ask for a new one.",
  notSaved: "This PC couldn't save the pairing. Try again.",
};

/** The origin of a cloud address the token may go to, or null: https, or http on this PC. */
function cloudOrigin(text) {
  let url;
  try { url = new URL(text); } catch { return null; }
  const allowed = url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!allowed || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
  return url.origin;
}

/** The page to approve the code on, only ever on the chosen cloud. */
function pairUrl(origin, { pair_url, code }) {
  try {
    if (new URL(pair_url).origin === origin) return pair_url;
  } catch {}
  return `${origin}/pair?code=${encodeURIComponent(code)}`;
}

async function askCloud(fetch, url, init) {
  const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(ANSWER_MS) });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`the cloud answered ${res.status}`);
  return answer;
}

/**
 * onChange() comes when report() may say something new; onPaired() once the token is
 * saved. report() is the pairing's part of the companion's report.
 */
export function createPairing({ settings, fetch = globalThis.fetch, onPaired = () => {}, onChange = () => {}, log = () => {}, now = Date.now }) {
  let pending = null; // { server, token, code, pair_url, expires_at, timer }
  let message = null;
  let tries = 0; // each start, cancel or unpair ends the try before it

  function settle(nextMessage = null) {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    message = nextMessage;
    onChange();
  }

  async function check(attempt) {
    if (attempt !== tries) return;
    if (now() >= pending.expires_at) return settle(MESSAGES.expired);
    let answer = null;
    try {
      answer = await askCloud(fetch, `${pending.server}/studio/pair/status`, { headers: { "x-mcp-token": pending.token } });
    } catch {} // asked again in 3 s
    if (attempt !== tries) return;
    if (answer?.status === "expired") return settle(MESSAGES.expired);
    if (answer?.status !== "paired") {
      pending.timer = setTimeout(() => check(attempt), POLL_MS);
      return;
    }
    const { server, token } = pending;
    let before = {};
    try { before = settings.get(); } catch {} // unreadable: nothing to revoke that we know of
    try {
      settings.set({ server, token, device: String(answer.device?.name ?? ""), shell: undefined, files: undefined }); // shell access and the folders were for the pairing before
    } catch {
      return settle(MESSAGES.notSaved);
    }
    pending = null;
    message = null;
    onPaired();
    // The old device would stay active on its cloud (and keep being chosen for that
    // account) with no PC holding its token: revoke it, as unpair does.
    if (before.token && before.token !== token) {
      revoke(before.server, before.token).then((ok) => log(ok ? "the old pairing was revoked" : "the old pairing wasn't revoked: the cloud didn't confirm"));
    }
  }

  async function revoke(server, token) {
    try {
      const res = await fetch(`${server}/companion/unpair`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(ANSWER_MS), headers: { "x-mcp-token": token },
      });
      await res.arrayBuffer();
      return res.ok || res.status === 401; // 401: it was revoked already
    } catch {
      return false;
    }
  }

  return {
    async start(server) {
      const attempt = ++tries;
      if (pending) clearTimeout(pending.timer); // replaced without a word: a new code follows, or a message
      pending = null;
      message = null;
      const origin = cloudOrigin(server);
      if (!origin) return settle(MESSAGES.badServer);
      let answer = null;
      try {
        answer = await askCloud(fetch, `${origin}/studio/pair/start`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ label: hostname(), kind: "companion" }),
        });
      } catch {}
      if (attempt !== tries) return;
      if (typeof answer?.code !== "string" || typeof answer.token !== "string") return settle(MESSAGES.noAnswer);
      const lasts = Number.isFinite(answer.expires_in) ? Math.min(CODE_MS, answer.expires_in * 1000) : CODE_MS;
      pending = {
        server: origin, token: answer.token, code: answer.code, pair_url: pairUrl(origin, answer),
        expires_at: now() + lasts, timer: setTimeout(() => check(attempt), POLL_MS),
      };
      message = null;
      onChange();
    },

    cancel() {
      tries++;
      settle(); // also after a replacing start cleared the code without a word
    },

    /**
     * Forgets the token here at once, then has the cloud revoke it; the promise resolves
     * whether it did. Throws, changing nothing, when the settings can't be read or written.
     * A start after it is not undone by it.
     */
    unpair() {
      const { server, token } = settings.get();
      if (token) settings.clearPairing();
      tries++;
      settle();
      return token ? revoke(server, token) : Promise.resolve(true);
    },

    report() {
      if (pending) {
        const { server, code, pair_url, expires_at } = pending;
        return { state: "pairing", server, code, pair_url, expires_at };
      }
      return message ? { state: "unpaired", message } : { state: "unpaired" };
    },
  };
}
