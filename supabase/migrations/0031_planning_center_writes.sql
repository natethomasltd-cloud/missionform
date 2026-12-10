-- 0031 Planning Center writes (MF-050; MF-D-36, MF-D-42).
-- Two kinds of write, each switched on per church by a church admin, both off by default:
--   workflow_cards   enrolling in a linked pathway creates the person's workflow card; completing a mapped step
--                    promotes it from that step (MF-D-36)
--   shadow_schedule  a confirmed shadow Sunday puts the volunteer on that Sunday's plan in the team's shadow
--                    position; a shadow Sunday changed or called off declines it (MF-D-42)
-- Every write starts as an outbox row, written by a trigger in the same transaction as the MissionForm change,
-- with an idempotency key. The server works the outbox: it re-reads Planning Center before acting, acts only when
-- what it finds is what MissionForm expects, reads back, and records the result. Anything unexpected stops at
-- `needs_admin` with the reason. MissionForm never deletes anything in Planning Center. Every outbox row and
-- every result is audited.

-- ── Switches (append-only: the latest row for a kind is where it stands) ────────────────────────────────────
create table planning_center_write_switches (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  kind text not null check (kind in ('workflow_cards', 'shadow_schedule')),
  enabled boolean not null,
  by_person uuid not null,
  at timestamptz not null default clock_timestamp(),
  foreign key (church_id, by_person) references people (church_id, id)
);
create or replace function pco_write_on(p_church uuid, p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from planning_center_write_switches where church_id = p_church and kind = p_kind order by at desc, id desc limit 1), false)
     and exists (select 1 from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active')
$$;

-- ── What the writes need to know ────────────────────────────────────────────────────────────────────────────
-- Planning Center workflows and their steps, read by the sync.
create table planning_center_workflows (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  external_id text not null,
  name text not null,
  steps jsonb not null default '[]',                       -- [{id, name, sequence}]
  last_seen_at timestamptz not null default now(),
  primary key (church_id, external_org_id, external_id)
);
-- A pathway linked to a workflow, and which MissionForm step promotes the card from which Planning Center step.
create table planning_center_pathway_links (
  church_id uuid not null references churches on delete cascade,
  pathway_id uuid not null,
  external_org_id text not null,
  workflow_external_id text,                               -- null: not linked
  step_map jsonb not null default '{}',                    -- {activity_key: planning center step id}
  by_person uuid,
  at timestamptz not null default now(),
  primary key (church_id, pathway_id),
  foreign key (church_id, pathway_id) references pathways (church_id, id),
  foreign key (church_id, by_person) references people (church_id, id)
);
alter table planning_center_teams add column service_type_external_id text, add column shadow_position text;

-- ── The outbox and what it has done ─────────────────────────────────────────────────────────────────────────
create table planning_center_outbox (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  kind text not null check (kind in ('create_card', 'promote_card', 'schedule_shadow', 'decline_shadow')),
  idempotency_key text not null,
  enrollment_id uuid,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'working', 'done', 'needs_admin', 'dropped')),
  attempts int not null default 0,
  detail text,                                             -- what happened, in words an admin can act on
  result jsonb,
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  done_at timestamptz,
  unique (church_id, idempotency_key),
  foreign key (church_id, enrollment_id) references enrollments (church_id, id)
);
create index planning_center_outbox_open on planning_center_outbox (church_id, created_at) where status in ('pending', 'working', 'needs_admin');

create table planning_center_cards (                       -- one card per enrollment, once known
  church_id uuid not null references churches on delete cascade,
  enrollment_id uuid not null,
  external_org_id text not null,
  person_external_id text not null,
  workflow_external_id text not null,
  card_external_id text not null,
  current_step text,                                       -- where MissionForm last saw it
  updated_at timestamptz not null default now(),
  primary key (church_id, enrollment_id),
  foreign key (church_id, enrollment_id) references enrollments (church_id, id)
);

create table planning_center_shadow_entries (              -- the plan entry a confirmed shadow Sunday made
  church_id uuid not null references churches on delete cascade,
  shadow_plan_id uuid not null,
  external_org_id text not null,
  plan_external_id text not null,
  plan_person_external_id text not null,
  service_type_external_id text not null,
  declined_at timestamptz,
  primary key (church_id, shadow_plan_id),
  foreign key (church_id, shadow_plan_id) references shadow_plans (church_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['planning_center_write_switches', 'planning_center_workflows', 'planning_center_pathway_links',
                           'planning_center_outbox', 'planning_center_cards', 'planning_center_shadow_entries'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_read on %I for select to authenticated using (has_role(church_id, array[''church_admin'']))', t);
    execute format('grant select on %I to authenticated', t);
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;
create trigger planning_center_write_switches_immutable before update or delete on planning_center_write_switches for each row execute function forbid_change();

-- ── Enqueueing (triggers; they run as whoever made the MissionForm change) ──────────────────────────────────
create or replace function pco_person_of(p_church uuid, p_person uuid) returns text
language sql stable security definer set search_path = public as $$
  select x.external_id from external_ids x join integration_connections c on c.church_id = x.church_id and c.provider = 'planning_center'
         and c.status = 'active' and c.external_org_id = x.external_org_id
   where x.church_id = p_church and x.provider = 'planning_center' and x.external_type = 'Person' and x.local_table = 'people'
     and x.local_id = p_person and x.unlinked_at is null
$$;

create or replace function pco_enqueue(p_church uuid, p_kind text, p_key text, p_enrollment uuid, p_payload jsonb)
returns void language sql security definer set search_path = public as $$
  insert into planning_center_outbox (church_id, kind, idempotency_key, enrollment_id, payload)
  values (p_church, p_kind, p_key, p_enrollment, p_payload) on conflict (church_id, idempotency_key) do nothing
$$;

create or replace function pco_on_enrollment() returns trigger language plpgsql security definer set search_path = public as $$
declare v_link planning_center_pathway_links; v_person text;
begin
  if not pco_write_on(new.church_id, 'workflow_cards') then return new; end if;
  select l.* into v_link from planning_center_pathway_links l join pathway_versions v on v.pathway_id = l.pathway_id
   where v.id = new.pathway_version_id and l.church_id = new.church_id and l.workflow_external_id is not null;
  v_person := pco_person_of(new.church_id, new.person_id);
  if v_link.pathway_id is null then return new; end if;
  if v_person is null then
    insert into planning_center_outbox (church_id, kind, idempotency_key, enrollment_id, payload, status, detail)
    values (new.church_id, 'create_card', 'card:' || new.id, new.id, jsonb_build_object('workflow', v_link.workflow_external_id), 'needs_admin',
            'This person isn’t linked to a Planning Center person yet. Link them in Review import, then retry.')
    on conflict do nothing;
    return new;
  end if;
  perform pco_enqueue(new.church_id, 'create_card', 'card:' || new.id, new.id,
    jsonb_build_object('person', v_person, 'workflow', v_link.workflow_external_id));
  return new;
end $$;
create trigger enrollments_planning_center after insert on enrollments for each row execute function pco_on_enrollment();

create or replace function pco_on_activity() returns trigger language plpgsql security definer set search_path = public as $$
declare v_link planning_center_pathway_links; v_step text; v_person text; v_enr enrollments;
begin
  if new.kind = 'reopened' or not pco_write_on(new.church_id, 'workflow_cards') then return new; end if;
  select * into v_enr from enrollments where id = new.enrollment_id;
  select l.* into v_link from planning_center_pathway_links l join pathway_versions v on v.pathway_id = l.pathway_id
   where v.id = v_enr.pathway_version_id and l.church_id = new.church_id and l.workflow_external_id is not null;
  v_step := v_link.step_map->>new.activity_key;
  if v_step is null then return new; end if;
  v_person := pco_person_of(new.church_id, v_enr.person_id);
  perform pco_enqueue(new.church_id, 'promote_card', 'promote:' || new.enrollment_id || ':' || new.activity_key, new.enrollment_id,
    jsonb_build_object('person', v_person, 'workflow', v_link.workflow_external_id, 'from_step', v_step, 'activity', new.activity_key));
  return new;
end $$;
create trigger activity_events_planning_center after insert on activity_events for each row execute function pco_on_activity();

-- The Planning Center team, service type and shadow position for an enrollment's role: from the positions
-- mapped to that role, the first team (by name) that has a shadow position set.
create or replace function pco_shadow_target(p_church uuid, p_enrollment uuid)
returns table (team text, service_type text, shadow_position text)
language sql stable security definer set search_path = public as $$
  select t.external_id, t.service_type_external_id, t.shadow_position
    from planning_center_positions pos
    join planning_center_teams t on t.church_id = pos.church_id and t.external_org_id = pos.external_org_id and t.external_id = pos.team_external_id
    join integration_connections c on c.church_id = t.church_id and c.provider = 'planning_center' and c.status = 'active' and c.external_org_id = t.external_org_id
   where pos.church_id = p_church and pos.serving_role_id = enrollment_role(p_enrollment) and pos.left_out_at is null
     and t.ignored_at is null and t.shadow_position is not null and t.service_type_external_id is not null
   order by t.name limit 1
$$;

create or replace function pco_on_shadow() returns trigger language plpgsql security definer set search_path = public as $$
declare v_enr enrollments; v_person text; v_target record; r record;
begin
  if not pco_write_on(new.church_id, 'shadow_schedule') then return new; end if;
  select * into v_enr from enrollments where id = new.enrollment_id;
  -- Any earlier confirmed Sunday for this journey that isn't this one is off: decline it.
  for r in select s.id from shadow_plans s where s.enrollment_id = new.enrollment_id and s.status = 'confirmed' and s.id <> new.id
             and (new.status <> 'confirmed' or s.sunday <> new.sunday) loop
    perform pco_enqueue(new.church_id, 'decline_shadow', 'unshadow:' || r.id, new.enrollment_id, jsonb_build_object('shadow_plan', r.id));
  end loop;
  if new.status <> 'confirmed' then return new; end if;
  v_person := pco_person_of(new.church_id, v_enr.person_id);
  select * into v_target from pco_shadow_target(new.church_id, new.enrollment_id);
  if v_person is null or v_target.team is null then
    insert into planning_center_outbox (church_id, kind, idempotency_key, enrollment_id, payload, status, detail)
    values (new.church_id, 'schedule_shadow', 'shadow:' || new.id, new.enrollment_id, jsonb_build_object('shadow_plan', new.id, 'sunday', new.sunday), 'needs_admin',
            case when v_person is null then 'This person isn’t linked to a Planning Center person yet. Link them in Review import, then retry.'
                 else 'No shadow position is set for this role’s Planning Center team. Set one in Review import, then retry.' end)
    on conflict do nothing;
    return new;
  end if;
  perform pco_enqueue(new.church_id, 'schedule_shadow', 'shadow:' || new.id, new.enrollment_id,
    jsonb_build_object('shadow_plan', new.id, 'sunday', new.sunday, 'person', v_person, 'team', v_target.team,
                       'service_type', v_target.service_type, 'position', v_target.shadow_position,
                       'note', 'Shadowing' || coalesce(' with ' || (select split_part(p.display_name, ' ', 1) from people p where p.id = v_enr.mentor_person_id), '')));
  return new;
end $$;
create trigger shadow_plans_planning_center after insert on shadow_plans for each row execute function pco_on_shadow();

-- ── Working the outbox (the server, as a signed-in leader or admin) ─────────────────────────────────────────
-- Anyone who leads or mentors in the church may carry writes out; volunteers' changes go out with the next
-- leader's or admin's request. Tokens stay encrypted here; only the server can open them.
create or replace function pco_can_work(p_church uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select has_role(p_church, array['church_admin', 'staff'])
      or exists (select 1 from ministries m where m.church_id = p_church and has_ministry_role(p_church, m.id, array['ministry_leader', 'mentor']))
$$;

create or replace function pco_outbox_claim(p_church uuid, p_limit int default 10)
returns table (id uuid, kind text, payload jsonb, attempts int, enrollment_id uuid, card jsonb, shadow jsonb, still_on boolean, token_ciphertext bytea, external_org_id text)
language plpgsql security definer set search_path = public as $$
begin
  if not pco_can_work(p_church) then raise exception 'Only leaders, mentors and admins carry out Planning Center writes.' using errcode = '42501'; end if;
  return query
  with picked as (
    update planning_center_outbox o set status = 'working', claimed_at = now(), attempts = o.attempts + 1
     where o.id in (select o2.id from planning_center_outbox o2
                     where o2.church_id = p_church and (o2.status = 'pending' or (o2.status = 'working' and o2.claimed_at < now() - interval '5 minutes'))
                       and pco_write_on(p_church, case when o2.kind in ('create_card', 'promote_card') then 'workflow_cards' else 'shadow_schedule' end)
                     order by o2.created_at limit least(greatest(p_limit, 1), 25) for update skip locked)
    returning o.*)
  select pk.id, pk.kind, pk.payload, pk.attempts, pk.enrollment_id,
         (select to_jsonb(c) from planning_center_cards c where c.church_id = p_church and c.enrollment_id = pk.enrollment_id),
         (select to_jsonb(e) from planning_center_shadow_entries e where e.church_id = p_church and e.shadow_plan_id = (pk.payload->>'shadow_plan')::uuid),
         -- A shadow Sunday is still on only while it's the journey's latest shadow decision, confirmed.
         coalesce((select sp.id = (pk.payload->>'shadow_plan')::uuid and sp.status = 'confirmed' from shadow_plans sp
                    where sp.enrollment_id = pk.enrollment_id order by sp.at desc, sp.id desc limit 1), false),
         s.token_ciphertext, c.external_org_id
    from picked pk
    join integration_connections c on c.church_id = p_church and c.provider = 'planning_center' and c.status = 'active'
    join integration_secrets s on s.connection_id = c.id
   order by pk.created_at;
end $$;

-- Record what happened. p_status: done | needs_admin | pending (retry later). p_result carries what to remember.
create or replace function pco_outbox_finish(p_church uuid, p_id uuid, p_status text, p_detail text, p_result jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o planning_center_outbox; v_org text;
begin
  if not pco_can_work(p_church) then raise exception 'Only leaders, mentors and admins carry out Planning Center writes.' using errcode = '42501'; end if;
  if p_status not in ('done', 'needs_admin', 'pending') then raise exception 'Unknown outcome.'; end if;
  select * into o from planning_center_outbox where id = p_id and church_id = p_church and status = 'working';
  if o.id is null then return; end if;                    -- already finished elsewhere
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  update planning_center_outbox set status = p_status, detail = left(p_detail, 500), result = p_result,
      done_at = case when p_status = 'done' then now() end where id = p_id;
  if p_status = 'done' and o.kind in ('create_card', 'promote_card') and p_result ? 'card' then
    insert into planning_center_cards (church_id, enrollment_id, external_org_id, person_external_id, workflow_external_id, card_external_id, current_step)
    values (p_church, o.enrollment_id, v_org, o.payload->>'person', o.payload->>'workflow', p_result->>'card', p_result->>'step')
    on conflict (church_id, enrollment_id) do update set card_external_id = excluded.card_external_id, current_step = excluded.current_step, updated_at = now();
  elsif p_status = 'done' and o.kind = 'schedule_shadow' and p_result ? 'plan_person' then
    insert into planning_center_shadow_entries (church_id, shadow_plan_id, external_org_id, plan_external_id, plan_person_external_id, service_type_external_id)
    values (p_church, (o.payload->>'shadow_plan')::uuid, v_org, p_result->>'plan', p_result->>'plan_person', o.payload->>'service_type')
    on conflict do nothing;
  elsif p_status = 'done' and o.kind = 'decline_shadow' then
    update planning_center_shadow_entries set declined_at = now() where church_id = p_church and shadow_plan_id = (o.payload->>'shadow_plan')::uuid;
  end if;
end $$;

-- ── The admin's controls ────────────────────────────────────────────────────────────────────────────────────
create or replace function set_planning_center_write(p_church uuid, p_kind text, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform pco_org(p_church);                               -- church admin, connected
  insert into planning_center_write_switches (church_id, kind, enabled, by_person) values (p_church, p_kind, p_enabled, my_person_id(p_church));
end $$;

create or replace function link_pathway_workflow(p_church uuid, p_pathway uuid, p_workflow text, p_step_map jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church);
begin
  if not exists (select 1 from pathways where id = p_pathway and church_id = p_church) then raise exception 'That pathway isn’t in this church.'; end if;
  if p_workflow is not null and not exists (select 1 from planning_center_workflows where church_id = p_church and external_org_id = v_org and external_id = p_workflow) then
    raise exception 'That Planning Center workflow isn’t in the last sync. Sync again.';
  end if;
  insert into planning_center_pathway_links (church_id, pathway_id, external_org_id, workflow_external_id, step_map, by_person, at)
  values (p_church, p_pathway, v_org, p_workflow, case when p_workflow is null then '{}' else coalesce(p_step_map, '{}') end, my_person_id(p_church), now())
  on conflict (church_id, pathway_id) do update set external_org_id = excluded.external_org_id, workflow_external_id = excluded.workflow_external_id,
    step_map = excluded.step_map, by_person = excluded.by_person, at = now();
end $$;

create or replace function set_planning_center_shadow_position(p_church uuid, p_team text, p_position text)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church);
begin
  update planning_center_teams set shadow_position = nullif(btrim(p_position), '')
   where church_id = p_church and external_org_id = v_org and external_id = p_team;
end $$;

-- Retry an item that stopped for an admin (after they fixed the cause), or drop it.
create or replace function planning_center_outbox_decide(p_church uuid, p_id uuid, p_retry boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o planning_center_outbox; v_enr enrollments; v_person text; v_target record; v_payload jsonb;
begin
  perform pco_org(p_church);
  select * into o from planning_center_outbox where id = p_id and church_id = p_church and status = 'needs_admin';
  if o.id is null then raise exception 'That item isn’t waiting on you.'; end if;
  if not p_retry then
    update planning_center_outbox set status = 'dropped', detail = coalesce(detail, '') || ' Dropped by an admin.' where id = p_id;
    return;
  end if;
  -- Rebuild what the write needs from today's links and mappings.
  v_payload := o.payload;
  select * into v_enr from enrollments where id = o.enrollment_id;
  v_person := pco_person_of(p_church, v_enr.person_id);
  if v_person is null then raise exception 'This person still isn’t linked to a Planning Center person.'; end if;
  v_payload := v_payload || jsonb_build_object('person', v_person);
  if o.kind = 'schedule_shadow' then
    select * into v_target from pco_shadow_target(p_church, o.enrollment_id);
    if v_target.team is null then raise exception 'No shadow position is set for this role’s Planning Center team yet.'; end if;
    v_payload := v_payload || jsonb_build_object('team', v_target.team, 'service_type', v_target.service_type, 'position', v_target.shadow_position,
      'note', 'Shadowing' || coalesce(' with ' || (select split_part(p.display_name, ' ', 1) from people p where p.id = v_enr.mentor_person_id), ''));
  end if;
  update planning_center_outbox set status = 'pending', payload = v_payload, detail = null, claimed_at = null where id = p_id;
end $$;

-- Workflows come with the read sync (people_v2 /workflows?include=steps).
create or replace function apply_planning_center_workflows(p_church uuid, p_workflows jsonb, p_team_service_types jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); r jsonb; k text;
begin
  for r in select * from jsonb_array_elements(coalesce(p_workflows, '[]')) loop
    continue when coalesce(r->>'id', '') = '';
    insert into planning_center_workflows (church_id, external_org_id, external_id, name, steps)
    values (p_church, v_org, r->>'id', coalesce(r->>'name', 'Workflow'), coalesce(r->'steps', '[]'))
    on conflict (church_id, external_org_id, external_id) do update set name = excluded.name, steps = excluded.steps, last_seen_at = now();
  end loop;
  for k in select * from jsonb_object_keys(coalesce(p_team_service_types, '{}')) loop
    update planning_center_teams set service_type_external_id = p_team_service_types->>k
     where church_id = p_church and external_org_id = v_org and external_id = k;
  end loop;
end $$;

revoke all on function pco_write_on(uuid, text), pco_person_of(uuid, uuid), pco_enqueue(uuid, text, text, uuid, jsonb), pco_shadow_target(uuid, uuid),
  pco_can_work(uuid), pco_outbox_claim(uuid, int), pco_outbox_finish(uuid, uuid, text, text, jsonb), set_planning_center_write(uuid, text, boolean),
  link_pathway_workflow(uuid, uuid, text, jsonb), set_planning_center_shadow_position(uuid, text, text), planning_center_outbox_decide(uuid, uuid, boolean),
  apply_planning_center_workflows(uuid, jsonb, jsonb) from public, anon;
grant execute on function pco_write_on(uuid, text), pco_can_work(uuid), pco_outbox_claim(uuid, int), pco_outbox_finish(uuid, uuid, text, text, jsonb),
  set_planning_center_write(uuid, text, boolean), link_pathway_workflow(uuid, uuid, text, jsonb), set_planning_center_shadow_position(uuid, text, text),
  planning_center_outbox_decide(uuid, uuid, boolean), apply_planning_center_workflows(uuid, jsonb, jsonb) to authenticated;
