/**
 * server/cloud/store-memory.mjs
 * The cloud server's store kept in memory: for tests and for a local trial run.
 * Everything is lost on restart. store-postgres.mjs is the same interface on
 * Postgres (Supabase). Times are epoch milliseconds from the caller's clock.
 * Codes, tokens and secrets are stored only as sha256 hashes.
 */
import { randomUUID } from "node:crypto";

export function createMemoryStore() {
  const users = new Map();
  const clients = new Map();
  const codes = new Map();
  const tokens = new Map();
  const devices = new Map();
  const companions = (userId) => [...devices.values()].filter((d) => d.user_id === userId && d.kind === "companion" && !d.revoked_at);
  const pending = new Map(); // token_hash -> { code_hash, label, expires_at, kind }
  const audit = [];

  const clientLive = (id) => {
    const c = clients.get(id);
    return c && !c.revoked_at ? c : null;
  };

  return {
    kind: "memory",
    audit,

    async upsertUser({ id, name }, now) {
      const u = users.get(id) ?? { id, created_at: now };
      users.set(id, { ...u, name, last_login_at: now });
    },
    async getUser(id) {
      const u = users.get(id);
      return u ? { id: u.id, name: u.name } : null;
    },

    // ── OAuth clients, codes and tokens ──
    async addClient({ client_id, secret_hash, name, redirect_uris }, now) {
      clients.set(client_id, { client_id, secret_hash, name, redirect_uris: [...redirect_uris], created_at: now, revoked_at: null });
    },
    async getClient(clientId) {
      const c = clientLive(clientId);
      return c ? { client_id: c.client_id, secret_hash: c.secret_hash, name: c.name, redirect_uris: [...c.redirect_uris] } : null;
    },
    async putCode(rec) {
      codes.set(rec.code_hash, { ...rec });
    },
    // Single use: removed whether or not it is still valid.
    async takeCode(codeHash, now) {
      const rec = codes.get(codeHash);
      codes.delete(codeHash);
      return rec ? { ...rec, live: rec.expires_at > now } : null;
    },
    async putTokens(rows) {
      for (const r of rows) tokens.set(r.token_hash, { ...r, used_at: null, revoked_at: null });
    },
    async getAccess(tokenHash, now) {
      const t = tokens.get(tokenHash);
      if (!t || t.kind !== "access" || t.revoked_at || t.expires_at <= now || !clientLive(t.client_id)) return null;
      return { client_id: t.client_id, user_id: t.user_id };
    },
    // { status: "ok", user_id, family_id } | { status: "replay" } | { status: "invalid" }
    async useRefresh(tokenHash, clientId, now) {
      const t = tokens.get(tokenHash);
      if (!t || t.kind !== "refresh" || t.client_id !== clientId) return { status: "invalid" };
      if (t.used_at) {
        for (const x of tokens.values()) if (x.family_id === t.family_id && !x.revoked_at) x.revoked_at = now;
        return { status: "replay" };
      }
      if (t.revoked_at || t.expires_at <= now) return { status: "invalid" };
      t.used_at = now;
      return { status: "ok", user_id: t.user_id, family_id: t.family_id };
    },
    async revokeUserTokens(userId, now) {
      let n = 0;
      for (const t of tokens.values()) if (t.user_id === userId && !t.revoked_at) { t.revoked_at = now; n++; }
      return n;
    },

    // ── Studio pairing and devices ──
    async putPending({ token_hash, code_hash, label, expires_at, kind = "studio" }) {
      pending.set(token_hash, { code_hash, label, expires_at, kind });
    },
    async pendingByToken(tokenHash, now) {
      const p = pending.get(tokenHash);
      return p && p.expires_at > now ? { label: p.label, expires_at: p.expires_at, kind: p.kind } : null;
    },
    async pendingByCode(codeHash, now) {
      for (const p of pending.values()) {
        if (p.code_hash === codeHash) return p.expires_at > now ? { label: p.label, kind: p.kind } : null;
      }
      return null;
    },
    // The live pairing with this code becomes a device of `userId`; null when there is none.
    // Chats tell an account's companions apart by name. One with a name in use (case aside):
    // { conflict: { id, name } } and the code stays usable, unless `replace` is that
    // id: then the old one is revoked (its id comes back as `replaced`).
    async approvePending(codeHash, userId, name, now, { replace } = {}) {
      for (const [tokenHash, p] of pending) {
        if (p.code_hash !== codeHash) continue;
        if (p.expires_at <= now) { pending.delete(tokenHash); return null; }
        let replaced;
        if (p.kind === "companion") {
          const old = companions(userId).find((d) => d.name.toLowerCase() === name.toLowerCase());
          if (old && old.id !== replace) return { conflict: { id: old.id, name: old.name } };
          if (old) { old.revoked_at = now; replaced = old.id; }
        }
        pending.delete(tokenHash);
        const device = { id: randomUUID(), user_id: userId, name, kind: p.kind, token_hash: tokenHash, created_at: now, last_seen_at: null, revoked_at: null };
        devices.set(device.id, device);
        return { id: device.id, user_id: userId, name, kind: p.kind, ...(replaced ? { replaced } : {}) };
      }
      return null;
    },
    async deviceByToken(tokenHash) {
      for (const d of devices.values()) {
        if (d.token_hash === tokenHash && !d.revoked_at) return { id: d.id, user_id: d.user_id, name: d.name, kind: d.kind };
      }
      return null;
    },
    async companionsOf(userId) {
      return companions(userId).map((d) => ({ id: d.id, name: d.name }));
    },
    async listDevices(userId) {
      return [...devices.values()]
        .filter((d) => d.user_id === userId && !d.revoked_at)
        .map((d) => ({ id: d.id, name: d.name, kind: d.kind, created_at: d.created_at, last_seen_at: d.last_seen_at }));
    },
    async touchDevice(id, now) {
      const d = devices.get(id);
      if (d) d.last_seen_at = now;
    },
    async revokeDevice(userId, id, now) {
      const d = devices.get(id);
      if (!d || d.user_id !== userId || d.revoked_at) return false;
      d.revoked_at = now;
      return true;
    },
    async revokeAllDevices(userId, now) {
      const ids = [];
      for (const d of devices.values()) if (d.user_id === userId && !d.revoked_at) { d.revoked_at = now; ids.push(d.id); }
      return ids;
    },

    async addAudit(rec) {
      audit.push({ ...rec });
      if (audit.length > 2000) audit.splice(0, audit.length - 2000);
    },

    async cleanup(now) {
      for (const [h, c] of codes) if (c.expires_at <= now) codes.delete(h);
      for (const [h, p] of pending) if (p.expires_at <= now) pending.delete(h);
      // Kept a day past expiry, so a replayed refresh token is still recognised as used.
      for (const [h, t] of tokens) if (t.expires_at <= now - 86_400_000) tokens.delete(h);
    },

    async close() {},
  };
}
