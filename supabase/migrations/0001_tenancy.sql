-- 0001 Tenancy: churches and their structure, people, memberships, audit.
-- Every tenant row carries church_id. Foreign keys include church_id, so a row can never point into another church.
-- Row-level security on every table; the app queries as the signed-in user (role authenticated).

create extension if not exists pgcrypto;

create table churches (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null,
  status text not null default 'implementing' check (status in ('implementing', 'live', 'suspended', 'terminated')),
  branding jsonb not null default '{}',            -- display name, logo, colours: configuration, never code
  mission jsonb not null default '{}',             -- mission, vision, beliefs, values
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table campuses (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  name text not null,
  archived_at timestamptz,
  unique (church_id, id)
);

create table ministries (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  name text not null,
  safeguarding boolean not null default false,     -- readiness needs safeguarding items complete (e.g. Next Gen)
  archived_at timestamptz,
  unique (church_id, id)
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  ministry_id uuid not null,
  campus_id uuid,
  name text not null,
  archived_at timestamptz,
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, campus_id) references campuses (church_id, id)
);

create table serving_roles (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  team_id uuid not null,
  name text not null,
  archived_at timestamptz,
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, team_id) references teams (church_id, id)
);

-- A login (auth user) may belong to several churches; each church has its own person record for it.
create table people (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  user_id uuid,                                    -- null until invited and accepted
  display_name text not null,
  email text,                                      -- contact only; never an integration matching key
  archived_at timestamptz,
  unique (church_id, id),
  unique (church_id, user_id)
);

create table church_memberships (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  person_id uuid not null,
  role text not null check (role in ('church_admin', 'staff', 'ministry_leader', 'mentor', 'volunteer')),
  ministry_id uuid,                                -- null = church-wide; otherwise scoped to one ministry
  campus_id uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, campus_id) references campuses (church_id, id)
);
create index church_memberships_person on church_memberships (person_id) where revoked_at is null;
create index people_user on people (user_id) where user_id is not null;

create table audit_log (
  id bigserial primary key,
  church_id uuid,
  actor uuid,
  table_name text not null,
  row_id uuid,
  action text not null,
  at timestamptz not null default now()
);
create index audit_log_church on audit_log (church_id, at desc);

-- ── Who am I, here ───────────────────────────────────────────────────────────
-- security definer: these read people and memberships without re-entering their own policies.
create or replace function my_church_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct p.church_id from people p
  join church_memberships m on m.person_id = p.id and m.church_id = p.church_id and m.revoked_at is null
  join churches c on c.id = p.church_id and c.status <> 'terminated'
  where p.user_id = auth.uid() and p.archived_at is null
$$;

create or replace function my_person_id(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select p.id from people p where p.church_id = c and p.user_id = auth.uid() and p.archived_at is null
$$;

-- Church-wide role check. Ministry-scoped roles are checked with has_ministry_role.
create or replace function has_role(c uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from church_memberships m
    where m.church_id = c and m.person_id = my_person_id(c) and m.revoked_at is null
      and m.ministry_id is null and m.role = any (roles))
$$;

create or replace function has_ministry_role(c uuid, ministry uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from church_memberships m
    where m.church_id = c and m.person_id = my_person_id(c) and m.revoked_at is null
      and (m.ministry_id is null or m.ministry_id = ministry) and m.role = any (roles))
$$;

grant execute on function my_church_ids(), my_person_id(uuid), has_role(uuid, text[]), has_ministry_role(uuid, uuid, text[]) to authenticated;

-- ── Audit: every change to a tenant row ──────────────────────────────────────
create or replace function write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  r := coalesce(new, old);
  insert into audit_log (church_id, actor, table_name, row_id, action)
  values (r.church_id, auth.uid(), tg_table_name, r.id, lower(tg_op));
  return null;
end $$;

-- ── Row-level security ───────────────────────────────────────────────────────
alter table churches enable row level security;
create policy church_read on churches for select to authenticated using (id in (select my_church_ids()));
create policy church_update on churches for update to authenticated
  using (has_role(id, array['church_admin'])) with check (has_role(id, array['church_admin']));
grant select, update (name, branding, mission) on churches to authenticated;

-- Structure: every member reads; only church admins change it.
do $$
declare t text;
begin
  foreach t in array array['campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy member_read on %I for select to authenticated using (church_id in (select my_church_ids()))', t);
    execute format('create policy admin_insert on %I for insert to authenticated with check (has_role(church_id, array[''church_admin'']))', t);
    execute format('create policy admin_update on %I for update to authenticated using (has_role(church_id, array[''church_admin''])) with check (has_role(church_id, array[''church_admin'']))', t);
    execute format('create policy admin_delete on %I for delete to authenticated using (has_role(church_id, array[''church_admin'']))', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;

alter table audit_log enable row level security;
create policy admin_read on audit_log for select to authenticated using (has_role(church_id, array['church_admin']));
grant select on audit_log to authenticated;
