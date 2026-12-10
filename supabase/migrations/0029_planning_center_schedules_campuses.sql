-- 0029 Planning Center schedules and campuses, read-only (MF-021, MF-D-40).
-- Schedules: who Planning Center has on upcoming plans (the next 8 weeks), in which position, and whether they've
-- confirmed, declined or not answered. MissionForm keeps the upcoming window only, not schedule history, and uses
-- it to compare scheduled serving with readiness (MF-0xx). A schedule entry Planning Center drops is marked
-- removed, never deleted. Campuses: each Planning Center campus maps to a MissionForm campus, or is left out.

create table planning_center_schedule (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,                              -- Planning Center's PlanPerson ID
  plan_external_id text not null,
  plan_starts_at timestamptz not null,
  plan_title text,
  service_type_name text,
  person_external_id text not null,
  team_external_id text,
  position_name text not null,
  status text not null check (status in ('confirmed', 'unconfirmed', 'declined')),
  seen_at timestamptz not null default now(),
  removed_at timestamptz,                                  -- no longer on the plan in Planning Center
  primary key (church_id, external_org_id, external_id)
);
create index planning_center_schedule_upcoming on planning_center_schedule (church_id, plan_starts_at) where removed_at is null;

create table planning_center_campuses (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,
  name text not null,
  campus_id uuid,                                          -- the MissionForm campus; null = not mapped
  left_out_at timestamptz,
  mapped_by uuid,
  mapped_at timestamptz,
  primary key (church_id, external_org_id, external_id),
  foreign key (church_id, campus_id) references campuses (church_id, id),
  foreign key (church_id, mapped_by) references people (church_id, id)
);

alter table planning_center_schedule enable row level security;
alter table planning_center_campuses enable row level security;
create policy admin_read on planning_center_schedule for select to authenticated using (has_role(church_id, array['church_admin']));
create policy admin_read on planning_center_campuses for select to authenticated using (has_role(church_id, array['church_admin']));
grant select on planning_center_schedule, planning_center_campuses to authenticated;
do $$
declare t text;
begin
  foreach t in array array['planning_center_schedule', 'planning_center_campuses'] loop
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;

-- Applied in the same transaction as the people-and-teams snapshot, after it.
-- {window_start, window_end, campuses: [{id, name}],
--  schedule: [{id, plan, starts_at, title, service_type, person, team, position, status}]}
create or replace function apply_planning_center_schedule(p_church uuid, p_run uuid, p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org text := pco_org(p_church);
  r jsonb; v_seen text[] := '{}'; v_removed int; v_entries int := 0; v_campuses int := 0;
  v_from timestamptz := coalesce((p_snapshot->>'window_start')::timestamptz, now());
  v_to timestamptz := coalesce((p_snapshot->>'window_end')::timestamptz, now() + interval '8 weeks');
begin
  if not exists (select 1 from sync_runs where id = p_run and church_id = p_church and finished_at is not null and outcome <> 'failed') then
    raise exception 'That sync run isn’t one that finished.';
  end if;

  for r in select * from jsonb_array_elements(coalesce(p_snapshot->'campuses', '[]')) loop
    continue when coalesce(r->>'id', '') = '';
    insert into planning_center_campuses (church_id, external_org_id, external_id, name)
      values (p_church, v_org, r->>'id', coalesce(r->>'name', 'Campus'))
      on conflict (church_id, external_org_id, external_id) do update set name = excluded.name;
    v_campuses := v_campuses + 1;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_snapshot->'schedule', '[]')) loop
    continue when coalesce(r->>'id', '') = '' or coalesce(r->>'person', '') = '' or (r->>'starts_at') is null;
    continue when coalesce(r->>'status', '') not in ('confirmed', 'unconfirmed', 'declined');
    insert into planning_center_schedule (church_id, external_org_id, external_id, plan_external_id, plan_starts_at, plan_title,
        service_type_name, person_external_id, team_external_id, position_name, status)
      values (p_church, v_org, r->>'id', r->>'plan', (r->>'starts_at')::timestamptz, r->>'title', r->>'service_type',
        r->>'person', r->>'team', coalesce(r->>'position', ''), r->>'status')
      on conflict (church_id, external_org_id, external_id) do update set
        plan_starts_at = excluded.plan_starts_at, plan_title = excluded.plan_title, service_type_name = excluded.service_type_name,
        team_external_id = excluded.team_external_id, position_name = excluded.position_name, status = excluded.status,
        seen_at = now(), removed_at = null;
    v_seen := v_seen || (r->>'id');
    v_entries := v_entries + 1;
  end loop;

  -- In the window Planning Center was asked about, anything it no longer lists is off the plan.
  update planning_center_schedule set removed_at = now()
   where church_id = p_church and external_org_id = v_org and removed_at is null
     and plan_starts_at >= v_from and plan_starts_at < v_to and not (external_id = any (v_seen));
  get diagnostics v_removed = row_count;

  update sync_runs set counts = counts || jsonb_build_object('scheduled', v_entries, 'schedule_removed', v_removed, 'campuses_seen', v_campuses)
   where id = p_run;
  return jsonb_build_object('scheduled', v_entries, 'removed', v_removed, 'campuses', v_campuses);
end $$;

-- Map a Planning Center campus to a MissionForm campus, or leave it out (p_campus null).
create or replace function map_planning_center_campus(p_church uuid, p_external text, p_campus uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church);
begin
  if not exists (select 1 from planning_center_campuses where church_id = p_church and external_org_id = v_org and external_id = p_external) then
    raise exception 'That Planning Center campus isn’t in the last sync. Sync again.';
  end if;
  if p_campus is not null and not exists (select 1 from campuses where id = p_campus and church_id = p_church and archived_at is null) then
    raise exception 'That campus isn’t in this church.';
  end if;
  update planning_center_campuses set campus_id = p_campus, left_out_at = case when p_campus is null then now() end,
      mapped_by = my_person_id(p_church), mapped_at = now()
   where church_id = p_church and external_org_id = v_org and external_id = p_external;
end $$;

-- Who is scheduled to serve, in MissionForm's terms: the person and role their Planning Center entry maps to.
-- Admins only for now; the readiness comparison will decide what leaders see.
create or replace function planning_center_upcoming(p_church uuid, p_days int default 56)
returns table (starts_at timestamptz, plan_title text, service_type text, person_id uuid, person_name text,
               serving_role_id uuid, role_name text, position_name text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform pco_org(p_church);
  return query
  select s.plan_starts_at, s.plan_title, s.service_type_name, pp.person_id, coalesce(p.display_name, pp.name), pos.serving_role_id, r.name, s.position_name, s.status
    from planning_center_schedule s
    join planning_center_people pp on pp.church_id = s.church_id and pp.external_org_id = s.external_org_id and pp.external_id = s.person_external_id
    left join people p on p.id = pp.person_id
    left join planning_center_positions pos on pos.church_id = s.church_id and pos.external_org_id = s.external_org_id
         and pos.team_external_id = s.team_external_id and lower(pos.name) = lower(s.position_name) and pos.left_out_at is null
    left join serving_roles r on r.id = pos.serving_role_id
   where s.church_id = p_church and s.removed_at is null and s.plan_starts_at >= now() - interval '1 day'
     and s.plan_starts_at < now() + make_interval(days => least(greatest(p_days, 1), 120))
   order by s.plan_starts_at, r.name nulls last, 5;
end $$;

revoke all on function apply_planning_center_schedule(uuid, uuid, jsonb), map_planning_center_campus(uuid, text, uuid),
  planning_center_upcoming(uuid, int) from public, anon;
grant execute on function apply_planning_center_schedule(uuid, uuid, jsonb), map_planning_center_campus(uuid, text, uuid),
  planning_center_upcoming(uuid, int) to authenticated;
