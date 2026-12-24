-- Gaxia RBX Tools cloud server: schema rbx_cloud. NOT applied by any script:
-- run it by hand on the Supabase project the owner picks.
-- Only sha256 hashes of codes, tokens and secrets are stored. The cloud server
-- connects with DATABASE_URL as a role that owns this schema; nothing here is
-- reachable through Supabase's public REST API (the schema is not exposed and
-- RLS is on with no policies).
create schema if not exists rbx_cloud;

create table if not exists rbx_cloud.users (
  id text primary key,                -- Roblox user id (OAuth "sub")
  name text not null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists rbx_cloud.oauth_clients (
  client_id text primary key,
  secret_hash text not null,
  name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists rbx_cloud.oauth_codes (
  code_hash text primary key,
  client_id text not null references rbx_cloud.oauth_clients(client_id),
  user_id text not null references rbx_cloud.users(id),
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null
);

create table if not exists rbx_cloud.oauth_tokens (
  token_hash text primary key,
  kind text not null check (kind in ('access', 'refresh')),
  client_id text not null references rbx_cloud.oauth_clients(client_id),
  user_id text not null references rbx_cloud.users(id),
  family_id uuid not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists oauth_tokens_family on rbx_cloud.oauth_tokens(family_id);
create index if not exists oauth_tokens_user on rbx_cloud.oauth_tokens(user_id);

create table if not exists rbx_cloud.plugin_devices (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references rbx_cloud.users(id),
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index if not exists plugin_devices_user on rbx_cloud.plugin_devices(user_id);

create table if not exists rbx_cloud.pair_requests (
  token_hash text primary key,
  code_hash text not null unique,
  label text not null default '',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- What happened, never what was sent: command types, times and devices only.
create table if not exists rbx_cloud.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id text,
  device_id uuid,
  kind text not null,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_at on rbx_cloud.audit_log(at);

alter table rbx_cloud.users enable row level security;
alter table rbx_cloud.oauth_clients enable row level security;
alter table rbx_cloud.oauth_codes enable row level security;
alter table rbx_cloud.oauth_tokens enable row level security;
alter table rbx_cloud.plugin_devices enable row level security;
alter table rbx_cloud.pair_requests enable row level security;
alter table rbx_cloud.audit_log enable row level security;
revoke all on schema rbx_cloud from anon, authenticated;
