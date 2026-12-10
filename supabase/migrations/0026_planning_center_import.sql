-- 0026 Planning Center import, read-only (MF-021, MF-D-29, MF-D-37).
-- The roster comes from Planning Center People, teams and positions from Services. The server fetches a snapshot
-- as the signed-in church admin and hands it to apply_planning_center_snapshot(), which does every write here,
-- inside the database, with the checks. Nothing is ever written to Planning Center by this import.
--
-- Identity: Planning Center IDs only (external_ids, 0003). A Planning Center person is linked to a MissionForm
-- person by ID or by an admin's hand, never by email, and never by name on its own: when an unlinked
-- MissionForm person has the same name, the import holds that person for the admin to match instead of
-- creating a duplicate. Children are not imported (MF-D-37): MissionForm is for people who serve.

-- ── What Planning Center said, as of the last sync ──────────────────────────────────────────────────────────
create table planning_center_people (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,
  name text not null,
  status text not null,                                    -- Planning Center's: active or inactive
  passed_background_check boolean,                         -- Planning Center's flag, shown, never MissionForm's own check
  person_id uuid,                                          -- the linked MissionForm person, null while held for an admin
  held_reason text,                                        -- why it wasn't linked automatically
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (church_id, external_org_id, external_id),
  foreign key (church_id, person_id) references people (church_id, id)
);

create table planning_center_teams (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,
  name text not null,
  positions jsonb not null default '[]',                   -- [{id, name}]
  members jsonb not null default '[]',                     -- [{person, position}] Planning Center IDs
  team_id uuid,                                            -- linked MissionForm team; null = waiting for the admin
  linked_by uuid,
  linked_at timestamptz,
  ignored_at timestamptz,                                  -- the admin chose not to bring this team in
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (church_id, external_org_id, external_id),
  foreign key (church_id, team_id) references teams (church_id, id),
  foreign key (church_id, linked_by) references people (church_id, id)
);

-- ── Who serves where ────────────────────────────────────────────────────────────────────────────────────────
-- An open row means the person serves in that role now. Planning Center ends a row (ended_at); nothing deletes
-- one. People who serve are never enrolled automatically (MF-D-29): the pathways queue lists them for a leader.
create table servings (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  person_id uuid not null,
  serving_role_id uuid not null,
  source text not null default 'planning_center' check (source = 'planning_center'),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, serving_role_id) references serving_roles (church_id, id)
);
create unique index servings_open on servings (church_id, person_id, serving_role_id) where ended_at is null;

-- A leader's decision that someone already serving doesn't need a pathway now. New facts are new rows.
create table pathway_queue_decisions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  serving_id uuid not null,
  decision text not null check (decision = 'not_now'),
  decided_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, serving_id) references servings (church_id, id),
  foreign key (church_id, decided_by) references people (church_id, id)
);

create or replace function serving_role_ministry(r uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.ministry_id from serving_roles s join teams t on t.id = s.team_id where s.id = r
$$;

-- ── Access ──────────────────────────────────────────────────────────────────────────────────────────────────
alter table planning_center_people enable row level security;
alter table planning_center_teams enable row level security;
alter table servings enable row level security;
alter table pathway_queue_decisions enable row level security;

-- The Planning Center mirrors are setup data: church admins only.
create policy admin_read on planning_center_people for select to authenticated using (has_role(church_id, array['church_admin']));
create policy admin_read on planning_center_teams for select to authenticated using (has_role(church_id, array['church_admin']));
-- Who serves where: admins and staff, leaders of that ministry, and the person.
create policy involved_read on servings for select to authenticated using (
  church_id in (select my_church_ids()) and (person_id = my_person_id(church_id)
    or has_role(church_id, array['church_admin', 'staff'])
    or has_ministry_role(church_id, serving_role_ministry(serving_role_id), array['ministry_leader'])));
create policy leader_read on pathway_queue_decisions for select to authenticated using (
  church_id in (select my_church_ids()) and exists (select 1 from servings s where s.id = serving_id
    and (has_role(s.church_id, array['church_admin', 'staff'])
      or has_ministry_role(s.church_id, serving_role_ministry(s.serving_role_id), array['ministry_leader']))));
create policy leader_insert on pathway_queue_decisions for insert to authenticated with check (
  decided_by = my_person_id(church_id) and exists (select 1 from servings s where s.id = serving_id and s.church_id = pathway_queue_decisions.church_id
    and (has_role(s.church_id, array['church_admin', 'staff'])
      or has_ministry_role(s.church_id, serving_role_ministry(s.serving_role_id), array['ministry_leader']))));

-- Least privilege (0024): read for signed-in people; the only writes are the functions below and a leader's
-- queue decision. No updates, no deletes.
grant select on planning_center_people, planning_center_teams, servings to authenticated;
grant select, insert on pathway_queue_decisions to authenticated;
grant execute on function serving_role_ministry(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['planning_center_people', 'planning_center_teams', 'servings', 'pathway_queue_decisions'] loop
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;
create trigger pathway_queue_decisions_immutable before update or delete on pathway_queue_decisions for each row execute function forbid_change();

-- ── The connection's tokens, for the server only ────────────────────────────────────────────────────────────
-- Returns the encrypted tokens to a church admin's request. They are useless without MF_TOKEN_KEY, which only
-- the server holds; nothing here ever decrypts them, and the browser never sees them.
create or replace function planning_center_tokens(p_church uuid)
returns table (connection_id uuid, external_org_id text, scopes text[], token_ciphertext bytea, key_version int)
language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_church, array['church_admin']) then
    raise exception 'Only a church admin, signed in with a second factor, can sync Planning Center.' using errcode = '42501';
  end if;
  return query select c.id, c.external_org_id, c.scopes, s.token_ciphertext, s.key_version
    from integration_connections c join integration_secrets s on s.connection_id = c.id
   where c.church_id = p_church and c.provider = 'planning_center' and c.status = 'active';
  if not found then raise exception 'Planning Center isn’t connected. Connect it in setup first.'; end if;
end $$;

-- After a token refresh: the new encrypted tokens, or 'needs_reauth' when Planning Center refused the refresh.
create or replace function store_planning_center_tokens(p_church uuid, p_ciphertext bytea, p_key_version int, p_access_expires_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can sync Planning Center.' using errcode = '42501'; end if;
  select id into v_id from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  if v_id is null then raise exception 'Planning Center isn’t connected.'; end if;
  if p_ciphertext is null then
    update integration_connections set status = 'needs_reauth' where id = v_id;
    return;
  end if;
  update integration_secrets set token_ciphertext = p_ciphertext, key_version = p_key_version, updated_at = now() where connection_id = v_id;
  update integration_connections set access_expires_at = p_access_expires_at, refresh_valid_until = now() + interval '90 days' where id = v_id;
end $$;

-- ── Sync runs ───────────────────────────────────────────────────────────────────────────────────────────────
create or replace function start_planning_center_sync(p_church uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can sync Planning Center.' using errcode = '42501'; end if;
  if exists (select 1 from sync_runs where church_id = p_church and finished_at is null and started_at > now() - interval '10 minutes') then
    raise exception 'A Planning Center sync is already running. Give it a minute.';
  end if;
  insert into sync_runs (church_id) values (p_church) returning id into v;
  return v;
end $$;

create or replace function fail_planning_center_sync(p_church uuid, p_run uuid, p_reason text, p_diagnostics jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can sync Planning Center.' using errcode = '42501'; end if;
  update sync_runs set finished_at = now(), outcome = 'failed',
      diagnostics = coalesce(p_diagnostics, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('reason', left(coalesce(p_reason, 'unknown'), 500)))
   where id = p_run and church_id = p_church and finished_at is null;
end $$;

-- Links a Planning Center person to a MissionForm person (records the external ID). One each way.
create or replace function pco_link_person(p_church uuid, p_org text, p_external text, p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id)
    values (p_church, 'planning_center', p_org, 'Person', p_external, 'people', p_person)
    on conflict (church_id, provider, external_org_id, external_type, external_id) do update set last_seen_at = now();
  update planning_center_people set person_id = p_person, held_reason = null
   where church_id = p_church and external_org_id = p_org and external_id = p_external;
end $$;

-- Brings one linked team's positions and members into MissionForm: each position becomes (or matches by name,
-- within that team) a serving role; each member becomes an open serving; servings Planning Center no longer
-- lists are ended. Returns how many servings it opened and ended.
create or replace function pco_apply_team(p_church uuid, p_org text, p_external text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t planning_center_teams;
  p jsonb; m jsonb;
  v_role uuid; v_person uuid;
  v_roles uuid[] := '{}'; v_keep uuid[] := '{}';
  v_opened int := 0; v_ended int := 0; v_id uuid;
begin
  select * into t from planning_center_teams where church_id = p_church and external_org_id = p_org and external_id = p_external;
  if t.team_id is null or t.ignored_at is not null then return jsonb_build_object('opened', 0, 'ended', 0); end if;

  for p in select * from jsonb_array_elements(t.positions) loop
    select local_id into v_role from external_ids
     where church_id = p_church and provider = 'planning_center' and external_org_id = p_org and external_type = 'TeamPosition' and external_id = p->>'id';
    if v_role is null or not exists (select 1 from serving_roles where id = v_role and team_id = t.team_id) then
      select id into v_role from serving_roles
       where church_id = p_church and team_id = t.team_id and archived_at is null and lower(name) = lower(p->>'name')
         and not exists (select 1 from external_ids x where x.church_id = p_church and x.local_table = 'serving_roles' and x.local_id = serving_roles.id)
       limit 1;
      if v_role is null then
        insert into serving_roles (church_id, team_id, name) values (p_church, t.team_id, p->>'name') returning id into v_role;
      end if;
      delete from external_ids where church_id = p_church and provider = 'planning_center' and external_org_id = p_org
        and external_type = 'TeamPosition' and external_id = p->>'id';
      insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id)
        values (p_church, 'planning_center', p_org, 'TeamPosition', p->>'id', 'serving_roles', v_role);
    end if;
    v_roles := v_roles || v_role;
  end loop;

  for m in select * from jsonb_array_elements(t.members) loop
    select local_id into v_role from external_ids
     where church_id = p_church and provider = 'planning_center' and external_org_id = p_org and external_type = 'TeamPosition' and external_id = m->>'position';
    select person_id into v_person from planning_center_people
     where church_id = p_church and external_org_id = p_org and external_id = m->>'person';
    continue when v_role is null or v_person is null;   -- a held or child record: nothing to serve yet
    select id into v_id from servings where church_id = p_church and person_id = v_person and serving_role_id = v_role and ended_at is null;
    if v_id is null then
      insert into servings (church_id, person_id, serving_role_id) values (p_church, v_person, v_role) returning id into v_id;
      v_opened := v_opened + 1;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  update servings set ended_at = now()
   where church_id = p_church and ended_at is null and serving_role_id = any (v_roles) and not (id = any (v_keep));
  get diagnostics v_ended = row_count;
  return jsonb_build_object('opened', v_opened, 'ended', v_ended);
end $$;

-- The snapshot: {people: [{id, first_name, last_name, child, status, passed_background_check}],
--                teams:  [{id, name, positions: [{id, name}], members: [{person, position}]}]}
create or replace function apply_planning_center_snapshot(p_church uuid, p_run uuid, p_snapshot jsonb, p_diagnostics jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org text;
  r jsonb; v_name text; v_person uuid; v_new uuid; v_same int;
  v_counts jsonb := jsonb_build_object('people_seen', 0, 'people_added', 0, 'people_held', 0, 'children_skipped', 0,
                                       'teams_seen', 0, 'teams_waiting', 0, 'servings_opened', 0, 'servings_ended', 0, 'background_checks', 0);
  v_applied jsonb; v_bg text; v_last text;
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can sync Planning Center.' using errcode = '42501'; end if;
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  if v_org is null then raise exception 'Planning Center isn’t connected.'; end if;
  if not exists (select 1 from sync_runs where id = p_run and church_id = p_church and finished_at is null) then
    raise exception 'That sync run isn’t open.';
  end if;

  -- People
  for r in select * from jsonb_array_elements(coalesce(p_snapshot->'people', '[]')) loop
    v_counts := jsonb_set(v_counts, '{people_seen}', to_jsonb((v_counts->>'people_seen')::int + 1));
    if coalesce((r->>'child')::boolean, false) then
      v_counts := jsonb_set(v_counts, '{children_skipped}', to_jsonb((v_counts->>'children_skipped')::int + 1));
      continue;
    end if;
    v_name := btrim(coalesce(r->>'first_name', '') || ' ' || coalesce(r->>'last_name', ''));
    continue when v_name = '' or coalesce(r->>'id', '') = '';
    insert into planning_center_people (church_id, external_org_id, external_id, name, status, passed_background_check)
      values (p_church, v_org, r->>'id', v_name, coalesce(r->>'status', 'active'), (r->>'passed_background_check')::boolean)
      on conflict (church_id, external_org_id, external_id) do update set
        name = excluded.name, status = excluded.status, passed_background_check = excluded.passed_background_check, last_seen_at = now();

    select local_id into v_person from external_ids
     where church_id = p_church and provider = 'planning_center' and external_org_id = v_org and external_type = 'Person' and external_id = r->>'id';
    if v_person is null then
      select count(*) into v_same from people p
       where p.church_id = p_church and p.archived_at is null and lower(btrim(p.display_name)) = lower(v_name)
         and not exists (select 1 from external_ids x where x.church_id = p_church and x.local_table = 'people' and x.local_id = p.id);
      if v_same > 0 then
        update planning_center_people set held_reason = 'same_name', person_id = null
         where church_id = p_church and external_org_id = v_org and external_id = r->>'id' and person_id is null;
        v_counts := jsonb_set(v_counts, '{people_held}', to_jsonb((v_counts->>'people_held')::int + 1));
        continue;
      end if;
      continue when (r->>'status') = 'inactive';           -- don't bring in someone Planning Center has marked inactive
      insert into people (church_id, display_name) values (p_church, v_name) returning id into v_new;
      perform pco_link_person(p_church, v_org, r->>'id', v_new);
      v_person := v_new;
      v_counts := jsonb_set(v_counts, '{people_added}', to_jsonb((v_counts->>'people_added')::int + 1));
    else
      update planning_center_people set person_id = v_person, held_reason = null
       where church_id = p_church and external_org_id = v_org and external_id = r->>'id';
      update external_ids set last_seen_at = now()
       where church_id = p_church and provider = 'planning_center' and external_org_id = v_org and external_type = 'Person' and external_id = r->>'id';
    end if;

    -- Background check: Planning Center's word, recorded only when it changes (history never moves).
    if r ? 'passed_background_check' and r->>'passed_background_check' is not null then
      v_bg := case when (r->>'passed_background_check')::boolean then 'complete' else 'not_started' end;
      select status into v_last from safeguarding_records
       where church_id = p_church and person_id = v_person and item = 'background_check' order by at desc, id desc limit 1;
      if v_last is distinct from v_bg and not (v_last is null and v_bg = 'not_started') then
        insert into safeguarding_records (church_id, person_id, item, status, source) values (p_church, v_person, 'background_check', v_bg, 'planning_center');
        v_counts := jsonb_set(v_counts, '{background_checks}', to_jsonb((v_counts->>'background_checks')::int + 1));
      end if;
    end if;
  end loop;

  -- Teams
  for r in select * from jsonb_array_elements(coalesce(p_snapshot->'teams', '[]')) loop
    continue when coalesce(r->>'id', '') = '';
    v_counts := jsonb_set(v_counts, '{teams_seen}', to_jsonb((v_counts->>'teams_seen')::int + 1));
    insert into planning_center_teams (church_id, external_org_id, external_id, name, positions, members)
      values (p_church, v_org, r->>'id', coalesce(r->>'name', 'Unnamed team'), coalesce(r->'positions', '[]'), coalesce(r->'members', '[]'))
      on conflict (church_id, external_org_id, external_id) do update set
        name = excluded.name, positions = excluded.positions, members = excluded.members, last_seen_at = now();
    if exists (select 1 from planning_center_teams where church_id = p_church and external_org_id = v_org and external_id = r->>'id'
                and team_id is null and ignored_at is null) then
      v_counts := jsonb_set(v_counts, '{teams_waiting}', to_jsonb((v_counts->>'teams_waiting')::int + 1));
    else
      v_applied := pco_apply_team(p_church, v_org, r->>'id');
      v_counts := jsonb_set(v_counts, '{servings_opened}', to_jsonb((v_counts->>'servings_opened')::int + (v_applied->>'opened')::int));
      v_counts := jsonb_set(v_counts, '{servings_ended}', to_jsonb((v_counts->>'servings_ended')::int + (v_applied->>'ended')::int));
    end if;
  end loop;

  update sync_runs set finished_at = now(), counts = v_counts, diagnostics = coalesce(p_diagnostics, '[]'),
      outcome = case when (v_counts->>'people_held')::int > 0 or (v_counts->>'teams_waiting')::int > 0 then 'partial' else 'ok' end
   where id = p_run;
  return v_counts;
end $$;

-- ── The admin's choices ─────────────────────────────────────────────────────────────────────────────────────
-- Link a Planning Center team to a MissionForm team, or create one under a ministry (MF-D-29). Members come in
-- at once from the last sync.
create or replace function link_planning_center_team(p_church uuid, p_external text, p_team uuid, p_ministry uuid, p_new_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org text; v_team uuid := p_team;
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can link Planning Center teams.' using errcode = '42501'; end if;
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  if v_org is null or not exists (select 1 from planning_center_teams where church_id = p_church and external_org_id = v_org and external_id = p_external) then
    raise exception 'That Planning Center team isn’t in the last sync. Sync again.';
  end if;
  if v_team is null then
    if p_ministry is null or not exists (select 1 from ministries where id = p_ministry and church_id = p_church and archived_at is null) then
      raise exception 'Choose the ministry this team belongs to.';
    end if;
    if coalesce(btrim(p_new_name), '') = '' then raise exception 'Give the new team a name.'; end if;
    insert into teams (church_id, ministry_id, name) values (p_church, p_ministry, btrim(p_new_name)) returning id into v_team;
  elsif not exists (select 1 from teams where id = v_team and church_id = p_church and archived_at is null) then
    raise exception 'That team isn’t in this church.';
  end if;
  if exists (select 1 from planning_center_teams where church_id = p_church and external_org_id = v_org and team_id = v_team and external_id <> p_external) then
    raise exception 'That MissionForm team is already linked to another Planning Center team.';
  end if;
  update planning_center_teams set team_id = v_team, linked_by = my_person_id(p_church), linked_at = now(), ignored_at = null
   where church_id = p_church and external_org_id = v_org and external_id = p_external;
  delete from external_ids where church_id = p_church and provider = 'planning_center' and external_org_id = v_org and external_type = 'Team' and external_id = p_external;
  insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id)
    values (p_church, 'planning_center', v_org, 'Team', p_external, 'teams', v_team);
  return pco_apply_team(p_church, v_org, p_external);
end $$;

create or replace function ignore_planning_center_team(p_church uuid, p_external text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can change Planning Center teams.' using errcode = '42501'; end if;
  update planning_center_teams set ignored_at = now() where church_id = p_church and external_id = p_external and team_id is null;
end $$;

-- An admin matches a held Planning Center person to an existing MissionForm person (same name, so not automatic),
-- or confirms they are someone new.
create or replace function match_planning_center_person(p_church uuid, p_external text, p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text; v_name text;
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin can match people.' using errcode = '42501'; end if;
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  select name into v_name from planning_center_people where church_id = p_church and external_org_id = v_org and external_id = p_external and person_id is null;
  if v_name is null then raise exception 'That person isn’t waiting to be matched.'; end if;
  if p_person is null then
    insert into people (church_id, display_name) values (p_church, v_name) returning id into p_person;
  elsif not exists (select 1 from people where id = p_person and church_id = p_church and archived_at is null)
     or exists (select 1 from external_ids where church_id = p_church and local_table = 'people' and local_id = p_person) then
    raise exception 'Choose someone in this church who isn’t already linked to Planning Center.';
  end if;
  perform pco_link_person(p_church, v_org, p_external, p_person);
end $$;

-- ── The pathways queue ──────────────────────────────────────────────────────────────────────────────────────
-- People serving in a role with no journey for it and no "not now", for the leaders who can see them.
create or replace function pathways_queue(p_church uuid)
returns table (serving_id uuid, person_id uuid, person_name text, serving_role_id uuid, role_name text, team_name text, ministry_id uuid, since timestamptz)
language sql stable security invoker set search_path = public as $$
  select s.id, s.person_id, p.display_name, s.serving_role_id, r.name, t.name, t.ministry_id, s.started_at
    from servings s
    join people p on p.id = s.person_id
    join serving_roles r on r.id = s.serving_role_id
    join teams t on t.id = r.team_id
   where s.church_id = p_church and s.ended_at is null
     and not exists (select 1 from enrollments e where e.church_id = s.church_id and e.person_id = s.person_id
                      and e.closed_at is null and enrollment_role(e.id) = s.serving_role_id)
     and not exists (select 1 from pathway_queue_decisions d where d.serving_id = s.id)
   order by t.name, r.name, p.display_name
$$;

revoke all on function planning_center_tokens(uuid), store_planning_center_tokens(uuid, bytea, int, timestamptz),
  start_planning_center_sync(uuid), fail_planning_center_sync(uuid, uuid, text, jsonb),
  pco_link_person(uuid, text, text, uuid), pco_apply_team(uuid, text, text),
  apply_planning_center_snapshot(uuid, uuid, jsonb, jsonb), link_planning_center_team(uuid, text, uuid, uuid, text),
  ignore_planning_center_team(uuid, text), match_planning_center_person(uuid, text, uuid), pathways_queue(uuid) from public, anon;
grant execute on function planning_center_tokens(uuid), store_planning_center_tokens(uuid, bytea, int, timestamptz),
  start_planning_center_sync(uuid), fail_planning_center_sync(uuid, uuid, text, jsonb),
  apply_planning_center_snapshot(uuid, uuid, jsonb, jsonb), link_planning_center_team(uuid, text, uuid, uuid, text),
  ignore_planning_center_team(uuid, text), match_planning_center_person(uuid, text, uuid), pathways_queue(uuid) to authenticated;
-- pco_link_person and pco_apply_team are internal: no one signed in calls them directly.
