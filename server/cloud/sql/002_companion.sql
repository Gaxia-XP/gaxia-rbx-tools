-- Companion devices (cloud server step 1 of the companion). Run it by hand in
-- Supabase BEFORE deploying the server version that reads `kind`.
-- Safe to run twice: every statement checks first.

begin;

alter table rbx_cloud.plugin_devices
  add column if not exists kind text not null default 'studio' check (kind in ('studio', 'companion'));

alter table rbx_cloud.pair_requests
  add column if not exists kind text not null default 'studio' check (kind in ('studio', 'companion'));

-- At most one active companion per account.
create unique index if not exists plugin_devices_one_companion
  on rbx_cloud.plugin_devices(user_id) where kind = 'companion' and revoked_at is null;

commit;
