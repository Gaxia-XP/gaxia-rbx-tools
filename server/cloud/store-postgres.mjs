/**
 * server/cloud/store-postgres.mjs
 * The store on Postgres (Supabase), schema rbx_cloud (sql/001_rbx_cloud.sql).
 * Same interface as store-memory.mjs. Uses the `postgres` package from
 * server/cloud/package.json, loaded only here, so the local (stdio) server
 * never needs it.
 */
const ts = (ms) => new Date(ms);

export async function createPostgresStore(databaseUrl) {
  const { default: postgres } = await import("postgres");
  // prepare: false keeps it working through Supabase's transaction pooler too.
  const sql = postgres(databaseUrl, { max: 5, prepare: false, idle_timeout: 60, connect_timeout: 15 });
  const ms = (v) => (v == null ? null : new Date(v).getTime());

  return {
    kind: "postgres",

    async upsertUser({ id, name }, now) {
      await sql`insert into rbx_cloud.users (id, name, last_login_at) values (${id}, ${name}, ${ts(now)})
                on conflict (id) do update set name = excluded.name, last_login_at = excluded.last_login_at`;
    },
    async getUser(id) {
      const [u] = await sql`select id, name from rbx_cloud.users where id = ${id}`;
      return u ?? null;
    },

    async addClient({ client_id, secret_hash, name, redirect_uris }) {
      await sql`insert into rbx_cloud.oauth_clients (client_id, secret_hash, name, redirect_uris)
                values (${client_id}, ${secret_hash}, ${name}, ${redirect_uris})`;
    },
    async getClient(clientId) {
      const [c] = await sql`select client_id, secret_hash, name, redirect_uris from rbx_cloud.oauth_clients
                            where client_id = ${clientId} and revoked_at is null`;
      return c ?? null;
    },
    async putCode(rec) {
      await sql`insert into rbx_cloud.oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
                values (${rec.code_hash}, ${rec.client_id}, ${rec.user_id}, ${rec.redirect_uri}, ${rec.code_challenge}, ${ts(rec.expires_at)})`;
    },
    async takeCode(codeHash, now) {
      const [r] = await sql`delete from rbx_cloud.oauth_codes where code_hash = ${codeHash}
                            returning client_id, user_id, redirect_uri, code_challenge, expires_at`;
      return r ? { ...r, expires_at: ms(r.expires_at), live: ms(r.expires_at) > now } : null;
    },
    async putTokens(rows) {
      await sql`insert into rbx_cloud.oauth_tokens ${sql(rows.map((r) => ({ ...r, expires_at: ts(r.expires_at) })),
        "token_hash", "kind", "client_id", "user_id", "family_id", "expires_at")}`;
    },
    async getAccess(tokenHash, now) {
      const [r] = await sql`select t.client_id, t.user_id from rbx_cloud.oauth_tokens t
                            join rbx_cloud.oauth_clients c on c.client_id = t.client_id
                            where t.token_hash = ${tokenHash} and t.kind = 'access' and t.revoked_at is null
                              and t.expires_at > ${ts(now)} and c.revoked_at is null`;
      return r ?? null;
    },
    async useRefresh(tokenHash, clientId, now) {
      return sql.begin(async (tx) => {
        const [r] = await tx`select client_id, user_id, family_id, expires_at, used_at, revoked_at
                             from rbx_cloud.oauth_tokens where token_hash = ${tokenHash} and kind = 'refresh' for update`;
        if (!r || r.client_id !== clientId) return { status: "invalid" };
        if (r.used_at) {
          await tx`update rbx_cloud.oauth_tokens set revoked_at = ${ts(now)}
                   where family_id = ${r.family_id} and revoked_at is null`;
          return { status: "replay" };
        }
        if (r.revoked_at || ms(r.expires_at) <= now) return { status: "invalid" };
        await tx`update rbx_cloud.oauth_tokens set used_at = ${ts(now)} where token_hash = ${tokenHash}`;
        return { status: "ok", user_id: r.user_id, family_id: r.family_id };
      });
    },
    async revokeUserTokens(userId, now) {
      const r = await sql`update rbx_cloud.oauth_tokens set revoked_at = ${ts(now)}
                          where user_id = ${userId} and revoked_at is null`;
      return r.count;
    },

    async putPending({ token_hash, code_hash, label, expires_at, kind = "studio" }) {
      await sql`insert into rbx_cloud.pair_requests (token_hash, code_hash, label, expires_at, kind)
                values (${token_hash}, ${code_hash}, ${label}, ${ts(expires_at)}, ${kind})`;
    },
    async pendingByToken(tokenHash, now) {
      const [r] = await sql`select label, expires_at, kind from rbx_cloud.pair_requests
                            where token_hash = ${tokenHash} and expires_at > ${ts(now)}`;
      return r ? { label: r.label, expires_at: ms(r.expires_at), kind: r.kind } : null;
    },
    async pendingByCode(codeHash, now) {
      const [r] = await sql`select label, kind from rbx_cloud.pair_requests
                            where code_hash = ${codeHash} and expires_at > ${ts(now)}`;
      return r ? { label: r.label, kind: r.kind } : null;
    },
    // See store-memory.mjs. One transaction; a race on the companion-name index comes back as a conflict.
    async approvePending(codeHash, userId, name, now, { replace } = {}) {
      try {
        return await sql.begin(async (tx) => {
          const [p] = await tx`select token_hash, expires_at, kind from rbx_cloud.pair_requests
                               where code_hash = ${codeHash} for update`;
          if (!p) return null;
          if (ms(p.expires_at) <= now) {
            await tx`delete from rbx_cloud.pair_requests where code_hash = ${codeHash}`;
            return null;
          }
          let replaced;
          if (p.kind === "companion") {
            const [old] = await tx`select id, name from rbx_cloud.plugin_devices
                                   where user_id = ${userId} and kind = 'companion' and revoked_at is null
                                     and lower(name) = lower(${name}) for update`;
            if (old && old.id !== replace) return { conflict: { id: old.id, name: old.name } };
            if (old) {
              await tx`update rbx_cloud.plugin_devices set revoked_at = ${ts(now)} where id = ${old.id}`;
              replaced = old.id;
            }
          }
          await tx`delete from rbx_cloud.pair_requests where code_hash = ${codeHash}`;
          const [d] = await tx`insert into rbx_cloud.plugin_devices (user_id, name, token_hash, kind)
                               values (${userId}, ${name}, ${p.token_hash}, ${p.kind}) returning id`;
          return { id: d.id, user_id: userId, name, kind: p.kind, ...(replaced ? { replaced } : {}) };
        });
      } catch (e) {
        // Two companions of one name approved at once: the unique index let one through. The loser rolled back, so its code is still usable.
        if (e?.code === "23505" && e.constraint_name === "plugin_devices_companion_name") {
          const [old] = await sql`select id, name from rbx_cloud.plugin_devices
                                  where user_id = ${userId} and kind = 'companion' and revoked_at is null
                                    and lower(name) = lower(${name})`;
          if (old) return { conflict: { id: old.id, name: old.name } };
        }
        throw e;
      }
    },
    async deviceByToken(tokenHash) {
      const [d] = await sql`select id, user_id, name, kind from rbx_cloud.plugin_devices
                            where token_hash = ${tokenHash} and revoked_at is null`;
      return d ?? null;
    },
    async companionsOf(userId) {
      const rows = await sql`select id, name from rbx_cloud.plugin_devices
                             where user_id = ${userId} and kind = 'companion' and revoked_at is null order by created_at`;
      return rows.map(({ id, name }) => ({ id, name }));
    },
    async listDevices(userId) {
      const rows = await sql`select id, name, kind, created_at, last_seen_at from rbx_cloud.plugin_devices
                             where user_id = ${userId} and revoked_at is null order by created_at`;
      return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, created_at: ms(r.created_at), last_seen_at: ms(r.last_seen_at) }));
    },
    async touchDevice(id, now) {
      await sql`update rbx_cloud.plugin_devices set last_seen_at = ${ts(now)} where id = ${id}`;
    },
    async revokeDevice(userId, id, now) {
      const r = await sql`update rbx_cloud.plugin_devices set revoked_at = ${ts(now)}
                          where id = ${id} and user_id = ${userId} and revoked_at is null`;
      return r.count > 0;
    },
    async revokeAllDevices(userId, now) {
      const rows = await sql`update rbx_cloud.plugin_devices set revoked_at = ${ts(now)}
                             where user_id = ${userId} and revoked_at is null returning id`;
      return rows.map((r) => r.id);
    },

    async addAudit({ user_id = null, device_id = null, kind, detail = {} }) {
      await sql`insert into rbx_cloud.audit_log (user_id, device_id, kind, detail)
                values (${user_id}, ${device_id}, ${kind}, ${sql.json(detail)})`;
    },

    async cleanup(now) {
      await sql`delete from rbx_cloud.oauth_codes where expires_at < ${ts(now)}`;
      await sql`delete from rbx_cloud.pair_requests where expires_at < ${ts(now)}`;
      await sql`delete from rbx_cloud.oauth_tokens where expires_at < ${ts(now - 86_400_000)}`;
      await sql`delete from rbx_cloud.audit_log where at < ${ts(now - 30 * 86_400_000)}`;
    },

    async close() {
      await sql.end({ timeout: 5 });
    },
  };
}
