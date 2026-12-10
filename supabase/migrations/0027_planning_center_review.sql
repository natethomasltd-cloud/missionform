-- 0027 Reviewing the Planning Center import (MF-021, MF-D-38).
-- Every choice the admin makes about the import can be changed later, in one place:
--   • Positions are mapped one by one to MissionForm roles (a Planning Center team rarely matches a MissionForm
--     team: Production there may be Audio, Lighting and Camera here). The team link becomes a default that
--     pre-fills positions nobody has mapped yet.
--   • Team links can be changed or removed, and a team left out can be brought back.
--   • A Planning Center person can be pointed at a different MissionForm person, which merges away a duplicate
--     the import created, but only if that duplicate has no sign-in, no roles and no journeys.
-- Nothing is ever written to Planning Center.

create table planning_center_positions (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,
  team_external_id text not null,
  name text not null,
  serving_role_id uuid,                                   -- where its people serve in MissionForm; null = not mapped
  left_out_at timestamptz,                                -- the admin chose not to bring this position in
  mapped_by uuid,
  mapped_at timestamptz,
  primary key (church_id, external_org_id, external_id),
  foreign key (church_id, serving_role_id) references serving_roles (church_id, id),
  foreign key (church_id, mapped_by) references people (church_id, id)
);
alter table planning_center_positions enable row level security;
create policy admin_read on planning_center_positions for select to authenticated using (has_role(church_id, array['church_admin']));
grant select on planning_center_positions to authenticated;
create trigger planning_center_positions_identity before insert or update or delete on planning_center_positions for each row execute function require_identity();
create trigger planning_center_positions_suspended before insert or update on planning_center_positions for each row execute function refuse_when_suspended();
create trigger planning_center_positions_audit after insert or update or delete on planning_center_positions for each row execute function write_audit();

-- A link can end (external_ids rows are never deleted, 0010): an ended link is history, not identity.
-- From here on, team and position choices live in planning_center_teams and planning_center_positions;
-- external_ids carries people only, plus the history of earlier team links.
alter table external_ids add column unlinked_at timestamptz;

create or replace function pco_link_person(p_church uuid, p_org text, p_external text, p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from external_ids where church_id = p_church and provider = 'planning_center' and local_table = 'people'
              and local_id = p_person and not (external_org_id = p_org and external_type = 'Person' and external_id = p_external)) then
    raise exception 'That person was linked to another Planning Center record before. Choose someone else, or someone new.';
  end if;
  insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id)
    values (p_church, 'planning_center', p_org, 'Person', p_external, 'people', p_person)
    on conflict (church_id, provider, external_org_id, external_type, external_id)
    do update set local_id = excluded.local_id, unlinked_at = null, last_seen_at = now();
  update planning_center_people set person_id = p_person, held_reason = null
   where church_id = p_church and external_org_id = p_org and external_id = p_external;
end $$;

-- Bring the positions the first import already mapped across.
insert into planning_center_positions (church_id, external_org_id, external_id, team_external_id, name, serving_role_id, mapped_at)
select t.church_id, t.external_org_id, p->>'id', t.external_id, coalesce(p->>'name', 'Position'), x.local_id, case when x.local_id is not null then now() end
  from planning_center_teams t
  cross join jsonb_array_elements(t.positions) p
  left join external_ids x on x.church_id = t.church_id and x.provider = 'planning_center' and x.external_org_id = t.external_org_id
                           and x.external_type = 'TeamPosition' and x.external_id = p->>'id'
on conflict do nothing;

-- ── Applying a team ─────────────────────────────────────────────────────────────────────────────────────────
-- Replaces 0026's: a position's own mapping wins; an unmapped position on a team with a default MissionForm team
-- is matched by name there, or created there, and remembered as a mapping. Each member becomes an open serving in
-- their position's role. Ending servings is pco_end_unsupported()'s job, across every team at once, so a role fed
-- by two Planning Center teams keeps both teams' people.
create or replace function pco_apply_team(p_church uuid, p_org text, p_external text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t planning_center_teams;
  pos planning_center_positions;
  p jsonb; m jsonb;
  v_role uuid; v_person uuid; v_id uuid;
  v_opened int := 0;
begin
  select * into t from planning_center_teams where church_id = p_church and external_org_id = p_org and external_id = p_external;
  if t is null then return jsonb_build_object('opened', 0); end if;

  for p in select * from jsonb_array_elements(t.positions) loop
    insert into planning_center_positions (church_id, external_org_id, external_id, team_external_id, name)
      values (p_church, p_org, p->>'id', p_external, coalesce(p->>'name', 'Position'))
      on conflict (church_id, external_org_id, external_id) do update set name = excluded.name, team_external_id = excluded.team_external_id;
    select * into pos from planning_center_positions where church_id = p_church and external_org_id = p_org and external_id = p->>'id';
    if pos.serving_role_id is null and pos.left_out_at is null and t.team_id is not null and t.ignored_at is null then
      select id into v_role from serving_roles
       where church_id = p_church and team_id = t.team_id and archived_at is null and lower(name) = lower(pos.name) limit 1;
      if v_role is null then
        insert into serving_roles (church_id, team_id, name) values (p_church, t.team_id, pos.name) returning id into v_role;
      end if;
      update planning_center_positions set serving_role_id = v_role, mapped_at = now()
       where church_id = p_church and external_org_id = p_org and external_id = pos.external_id;
    end if;
  end loop;

  if t.ignored_at is null then
    for m in select * from jsonb_array_elements(t.members) loop
      select serving_role_id into v_role from planning_center_positions
       where church_id = p_church and external_org_id = p_org and external_id = m->>'position' and left_out_at is null;
      select person_id into v_person from planning_center_people where church_id = p_church and external_org_id = p_org and external_id = m->>'person';
      continue when v_role is null or v_person is null;
      select id into v_id from servings where church_id = p_church and person_id = v_person and serving_role_id = v_role and ended_at is null;
      if v_id is null then
        insert into servings (church_id, person_id, serving_role_id) values (p_church, v_person, v_role);
        v_opened := v_opened + 1;
      end if;
    end loop;
  end if;
  return jsonb_build_object('opened', v_opened);
end $$;

-- Ends every open serving that no current Planning Center member, position mapping and team supports. Servings
-- only ever come from Planning Center (servings.source), so this is the whole set. Ended, never deleted.
create or replace function pco_end_unsupported(p_church uuid, p_org text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update servings s set ended_at = now()
   where s.church_id = p_church and s.ended_at is null
     and not exists (
       select 1 from planning_center_teams t
         cross join jsonb_array_elements(t.members) m
         join planning_center_positions pos on pos.church_id = t.church_id and pos.external_org_id = t.external_org_id
                                           and pos.external_id = m->>'position' and pos.left_out_at is null
         join planning_center_people pp on pp.church_id = t.church_id and pp.external_org_id = t.external_org_id and pp.external_id = m->>'person'
        where t.church_id = p_church and t.external_org_id = p_org and t.ignored_at is null
          and pos.serving_role_id = s.serving_role_id and pp.person_id = s.person_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- Every team, again, then end what nothing supports: after any change that can move people between roles.
create or replace function pco_apply_all(p_church uuid, p_org text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_opened int := 0;
begin
  for r in select external_id from planning_center_teams where church_id = p_church and external_org_id = p_org loop
    v_opened := v_opened + (pco_apply_team(p_church, p_org, r.external_id)->>'opened')::int;
  end loop;
  return jsonb_build_object('opened', v_opened, 'ended', pco_end_unsupported(p_church, p_org));
end $$;

-- A snapshot's teams no longer count as "waiting" when every position is mapped or left out.
create or replace function pco_team_waiting(p_church uuid, p_org text, p_external text) returns boolean
language sql stable security definer set search_path = public as $$
  select t.ignored_at is null and t.team_id is null and exists (
    select 1 from jsonb_array_elements(t.positions) p
     where not exists (select 1 from planning_center_positions x where x.church_id = t.church_id and x.external_org_id = t.external_org_id
                         and x.external_id = p->>'id' and (x.serving_role_id is not null or x.left_out_at is not null)))
    from planning_center_teams t where t.church_id = p_church and t.external_org_id = p_org and t.external_id = p_external
$$;

-- Same as 0026's, with a team counted as waiting only by pco_team_waiting().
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

    continue when exists (select 1 from planning_center_people where church_id = p_church and external_org_id = v_org
                           and external_id = r->>'id' and held_reason = 'left_out');   -- the admin chose not to bring them in
    select local_id into v_person from external_ids
     where church_id = p_church and provider = 'planning_center' and external_org_id = v_org and external_type = 'Person'
       and external_id = r->>'id' and unlinked_at is null;
    if v_person is null then
      select count(*) into v_same from people p
       where p.church_id = p_church and p.archived_at is null and lower(btrim(p.display_name)) = lower(v_name)
         and not exists (select 1 from external_ids x where x.church_id = p_church and x.local_table = 'people' and x.local_id = p.id and x.unlinked_at is null);
      if v_same > 0 then
        update planning_center_people set held_reason = 'same_name', person_id = null
         where church_id = p_church and external_org_id = v_org and external_id = r->>'id' and person_id is null;
        v_counts := jsonb_set(v_counts, '{people_held}', to_jsonb((v_counts->>'people_held')::int + 1));
        continue;
      end if;
      continue when (r->>'status') = 'inactive';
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

  for r in select * from jsonb_array_elements(coalesce(p_snapshot->'teams', '[]')) loop
    continue when coalesce(r->>'id', '') = '';
    v_counts := jsonb_set(v_counts, '{teams_seen}', to_jsonb((v_counts->>'teams_seen')::int + 1));
    insert into planning_center_teams (church_id, external_org_id, external_id, name, positions, members)
      values (p_church, v_org, r->>'id', coalesce(r->>'name', 'Unnamed team'), coalesce(r->'positions', '[]'), coalesce(r->'members', '[]'))
      on conflict (church_id, external_org_id, external_id) do update set
        name = excluded.name, positions = excluded.positions, members = excluded.members, last_seen_at = now();
  end loop;

  v_applied := pco_apply_all(p_church, v_org);
  v_counts := jsonb_set(v_counts, '{servings_opened}', to_jsonb((v_applied->>'opened')::int));
  v_counts := jsonb_set(v_counts, '{servings_ended}', to_jsonb((v_applied->>'ended')::int));
  v_counts := jsonb_set(v_counts, '{teams_waiting}', to_jsonb((select count(*)::int from planning_center_teams
    where church_id = p_church and external_org_id = v_org and pco_team_waiting(p_church, v_org, external_id))));

  update sync_runs set finished_at = now(), counts = v_counts, diagnostics = coalesce(p_diagnostics, '[]'),
      outcome = case when (v_counts->>'people_held')::int > 0 or (v_counts->>'teams_waiting')::int > 0 then 'partial' else 'ok' end
   where id = p_run;
  return v_counts;
end $$;

-- ── The admin's choices, all changeable ─────────────────────────────────────────────────────────────────────
create or replace function pco_org(p_church uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if not has_role(p_church, array['church_admin']) then
    raise exception 'Only a church admin, signed in with a second factor, can change the Planning Center import.' using errcode = '42501';
  end if;
  select external_org_id into v from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  if v is null then raise exception 'Planning Center isn’t connected.'; end if;
  return v;
end $$;

-- Point a position at a MissionForm role, or leave it out (p_role null).
create or replace function map_planning_center_position(p_church uuid, p_external text, p_role uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); v_team text;
begin
  select team_external_id into v_team from planning_center_positions where church_id = p_church and external_org_id = v_org and external_id = p_external;
  if v_team is null then raise exception 'That Planning Center position isn’t in the last sync. Sync again.'; end if;
  if p_role is not null and not exists (select 1 from serving_roles where id = p_role and church_id = p_church and archived_at is null) then
    raise exception 'That role isn’t in this church.';
  end if;
  update planning_center_positions set serving_role_id = p_role, left_out_at = case when p_role is null then now() end,
      mapped_by = my_person_id(p_church), mapped_at = now()
   where church_id = p_church and external_org_id = v_org and external_id = p_external;
  -- Moving a position can end servings in the role it left: apply every team, so another team's people stay.
  perform pco_apply_all(p_church, v_org);
  return jsonb_build_object('ok', true);
end $$;

-- Set, change or remove (p_team null) a team's default MissionForm team; or create one under a ministry.
-- Positions already mapped keep their mapping; the default only fills positions nobody has mapped.
create or replace function set_planning_center_team(p_church uuid, p_external text, p_team uuid, p_ministry uuid, p_new_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); v_team uuid := p_team;
begin
  if not exists (select 1 from planning_center_teams where church_id = p_church and external_org_id = v_org and external_id = p_external) then
    raise exception 'That Planning Center team isn’t in the last sync. Sync again.';
  end if;
  if v_team is null and p_ministry is not null then
    if not exists (select 1 from ministries where id = p_ministry and church_id = p_church and archived_at is null) then raise exception 'Choose the ministry this team belongs to.'; end if;
    if coalesce(btrim(p_new_name), '') = '' then raise exception 'Give the new team a name.'; end if;
    insert into teams (church_id, ministry_id, name) values (p_church, p_ministry, btrim(p_new_name)) returning id into v_team;
  elsif v_team is not null and not exists (select 1 from teams where id = v_team and church_id = p_church and archived_at is null) then
    raise exception 'That team isn’t in this church.';
  end if;
  update planning_center_teams set team_id = v_team, linked_by = my_person_id(p_church), linked_at = now(), ignored_at = null
   where church_id = p_church and external_org_id = v_org and external_id = p_external;
  return pco_apply_all(p_church, v_org) || jsonb_build_object('team', v_team);
end $$;

-- Leave a team out, or bring it back (p_leave_out false). Leaving out ends the servings only it supported.
create or replace function leave_out_planning_center_team(p_church uuid, p_external text, p_leave_out boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church);
begin
  update planning_center_teams set ignored_at = case when p_leave_out then now() end
   where church_id = p_church and external_org_id = v_org and external_id = p_external;
  perform pco_apply_all(p_church, v_org);
end $$;

-- Who a Planning Center person is in MissionForm. p_person null = someone new; otherwise an existing person not
-- linked to anyone else. The person they were linked to before, if the import created them and they have no
-- sign-in, roles or journeys, is archived: that's a merge. Otherwise they stay, simply unlinked.
create or replace function relink_planning_center_person(p_church uuid, p_external text, p_person uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); v_name text; v_old uuid; v_archived boolean := false;
begin
  select name, person_id into v_name, v_old from planning_center_people where church_id = p_church and external_org_id = v_org and external_id = p_external;
  if v_name is null then raise exception 'That person isn’t in the last sync. Sync again.'; end if;
  if p_person is not null and p_person = v_old then return jsonb_build_object('merged', false); end if;
  if p_person is null then
    insert into people (church_id, display_name) values (p_church, v_name) returning id into p_person;
  elsif not exists (select 1 from people where id = p_person and church_id = p_church and archived_at is null)
     or exists (select 1 from external_ids where church_id = p_church and local_table = 'people' and local_id = p_person and unlinked_at is null) then
    raise exception 'Choose someone in this church who isn’t already linked to Planning Center.';
  end if;
  perform pco_link_person(p_church, v_org, p_external, p_person);

  if v_old is not null then
    update servings set ended_at = now() where church_id = p_church and person_id = v_old and ended_at is null;
    if not exists (select 1 from people where id = v_old and user_id is not null)
       and not exists (select 1 from church_memberships where person_id = v_old and revoked_at is null)
       and not exists (select 1 from enrollments where person_id = v_old) then
      update people set archived_at = now() where id = v_old;
      v_archived := true;
    end if;
  end if;
  perform pco_apply_all(p_church, v_org);
  return jsonb_build_object('merged', v_archived);
end $$;

-- Don't bring a Planning Center person in at all (their record stays in the mirror, unlinked), or undo that.
create or replace function leave_out_planning_center_person(p_church uuid, p_external text)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); v_old uuid;
begin
  select person_id into v_old from planning_center_people where church_id = p_church and external_org_id = v_org and external_id = p_external;
  update external_ids set unlinked_at = now() where church_id = p_church and provider = 'planning_center' and external_org_id = v_org
     and external_type = 'Person' and external_id = p_external and unlinked_at is null;
  update planning_center_people set person_id = null, held_reason = 'left_out' where church_id = p_church and external_org_id = v_org and external_id = p_external;
  if v_old is not null then
    update servings set ended_at = now() where church_id = p_church and person_id = v_old and ended_at is null;
    if not exists (select 1 from people where id = v_old and user_id is not null)
       and not exists (select 1 from church_memberships where person_id = v_old and revoked_at is null)
       and not exists (select 1 from enrollments where person_id = v_old) then
      update people set archived_at = now() where id = v_old;
    end if;
  end if;
end $$;

-- 0026's link and match functions now go through the same paths.
create or replace function link_planning_center_team(p_church uuid, p_external text, p_team uuid, p_ministry uuid, p_new_name text)
returns jsonb language sql security definer set search_path = public as $$
  select set_planning_center_team(p_church, p_external, p_team, p_ministry, p_new_name)
$$;
create or replace function ignore_planning_center_team(p_church uuid, p_external text)
returns void language sql security definer set search_path = public as $$
  select leave_out_planning_center_team(p_church, p_external, true)
$$;
create or replace function match_planning_center_person(p_church uuid, p_external text, p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform relink_planning_center_person(p_church, p_external, p_person);
end $$;

revoke all on function pco_apply_all(uuid, text), pco_end_unsupported(uuid, text), pco_apply_team(uuid, text, text), pco_team_waiting(uuid, text, text), pco_org(uuid),
  map_planning_center_position(uuid, text, uuid), set_planning_center_team(uuid, text, uuid, uuid, text),
  leave_out_planning_center_team(uuid, text, boolean), relink_planning_center_person(uuid, text, uuid),
  leave_out_planning_center_person(uuid, text) from public, anon;
grant execute on function map_planning_center_position(uuid, text, uuid), set_planning_center_team(uuid, text, uuid, uuid, text),
  leave_out_planning_center_team(uuid, text, boolean), relink_planning_center_person(uuid, text, uuid),
  leave_out_planning_center_person(uuid, text) to authenticated;
