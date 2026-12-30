-- Several companions per account, each with a name of its own. Run it by hand in
-- Supabase BEFORE deploying the server version that pairs a second PC: until then
-- the index that 002 made at first (one companion per account) refuses it. The server
-- version before this one works with it too.
-- Safe to run twice.

begin;

drop index if exists rbx_cloud.plugin_devices_one_companion;

-- Chats pick a PC by its name.
create unique index if not exists plugin_devices_companion_name
  on rbx_cloud.plugin_devices(user_id, lower(name)) where kind = 'companion' and revoked_at is null;

commit;
