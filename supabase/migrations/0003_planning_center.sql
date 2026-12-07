-- 0003 Planning Center connection, identity map and sync history. Read-only sync first (Directive 001, WS5).
-- Planning Center is authoritative for identities, contact details, teams and schedules.
-- Matching uses organization-scoped Planning Center IDs, never email alone.

create table integration_connections (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  provider text not null check (provider = 'planning_center'),
  external_org_id text not null,                   -- one church, one Planning Center organization
  external_org_name text,
  scopes text[] not null,
  access_expires_at timestamptz,
  refresh_valid_until timestamptz,                 -- Planning Center honors refresh for up to 90 days
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'revoked')),
  connected_by uuid not null,
  connected_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (church_id, provider),
  unique (provider, external_org_id),              -- a Planning Center org can't be claimed by two churches
  foreign key (church_id, connected_by) references people (church_id, id)
);

-- Tokens live apart, encrypted with a key held outside the database. No signed-in user can read this table:
-- RLS is on with no policies and no grants; only the server's sync job (service role) touches it.
create table integration_secrets (
  connection_id uuid primary key references integration_connections on delete cascade,
  token_ciphertext bytea not null,
  key_version int not null,
  updated_at timestamptz not null default now()
);

create table external_ids (
  church_id uuid not null references churches on delete cascade,
  provider text not null,
  external_org_id text not null,
  external_type text not null,                     -- Person, Team, TeamPosition, Campus, Schedule
  external_id text not null,
  local_table text not null check (local_table in ('people', 'teams', 'serving_roles', 'campuses', 'ministries')),
  local_id uuid not null,
  last_seen_at timestamptz not null default now(),
  primary key (church_id, provider, external_org_id, external_type, external_id),
  unique (church_id, provider, local_table, local_id)
);

create table sync_runs (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  direction text not null default 'read' check (direction = 'read'),  -- writes need their own authorization (MF-050)
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('ok', 'partial', 'failed')),
  counts jsonb not null default '{}',
  diagnostics jsonb not null default '[]'          -- per-request status, rate-limit headers, reasons
);
create index sync_runs_church on sync_runs (church_id, started_at desc);

alter table integration_secrets enable row level security;
alter table integration_secrets force row level security;
revoke all on integration_secrets from public, anon, authenticated;

-- Church admins see the connection, its identity map and its sync history. The sync job writes them.
do $$
declare t text;
begin
  foreach t in array array['integration_connections', 'external_ids', 'sync_runs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_read on %I for select to authenticated using (has_role(church_id, array[''church_admin'']))', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
-- An admin may disconnect (revoke); connecting goes through the server's OAuth callback.
create policy admin_revoke on integration_connections for update to authenticated
  using (has_role(church_id, array['church_admin'])) with check (has_role(church_id, array['church_admin']) and status = 'revoked');
grant update (status, revoked_at) on integration_connections to authenticated;
create trigger integration_connections_audit after insert or update or delete on integration_connections
  for each row execute function write_audit();
