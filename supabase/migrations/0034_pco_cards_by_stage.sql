-- 0034 Workflow cards follow stages; full background check status (MF-050 follow-up; MF-D-45, MF-D-46).
-- Cards:
--   * A card is created when the person accepts the invitation, not when they're invited.
--   * Linking a pathway (or switching cards on) catches up: everyone who has already accepted gets their card.
--   * A pathway's stages (Belong, Understand, Equip, Experience, Serve, Grow) map to the workflow's steps. The card
--     sits on the step for the furthest stage the person has reached across every pathway linked to that workflow,
--     and only ever moves forward. Each move is its own outbox row (move_card), checked before and after.
-- Background checks:
--   * The sync reads each person's current Planning Center check with its full status.
--   * The raw result is kept where only the church's named safeguarding lead can read it. Everyone else, the person
--     included, sees cleared / in progress / with the safeguarding lead. "Not clear" is never shown to anyone else.

-- ── Cards by stage ──────────────────────────────────────────────────────────────────────────────────────────
alter table planning_center_pathway_links add column stage_map jsonb not null default '{}';   -- {stage_key: step id}
alter table planning_center_outbox drop constraint planning_center_outbox_kind_check;
alter table planning_center_outbox add constraint planning_center_outbox_kind_check
  check (kind in ('create_card', 'promote_card', 'move_card', 'schedule_shadow', 'decline_shadow'));
drop trigger enrollments_planning_center on enrollments;   -- cards wait for the person's yes

-- A pathway version's stages in the order a volunteer meets them: the foundations' first, then its own.
create or replace function pathway_stage_list(p_version uuid)
returns table (pos int, stage_key text, stage_name text)
language sql stable security definer set search_path = public as $$
  with parts as (
    select fv.definition, x.ord::int as ord from pathway_versions v
      cross join jsonb_array_elements_text(coalesce(v.definition -> 'foundations', '[]')) with ordinality as x(fvid, ord)
      join pathway_versions fv on fv.id = x.fvid::uuid
     where v.id = p_version
    union all
    select v.definition, 1000 from pathway_versions v where v.id = p_version
  ), st as (
    select p.ord * 100 + s.o::int as pos, s.st ->> 'key' as stage_key, coalesce(s.st ->> 'name', initcap(s.st ->> 'key')) as stage_name
      from parts p cross join jsonb_array_elements(coalesce(p.definition -> 'stages', '[]')) with ordinality as s(st, o)
  )
  select min(pos)::int, stage_key, min(stage_name) from st group by stage_key order by 1
$$;

-- Stages matched to steps by name (Belong ↔ Belong), the default when an admin links a pathway.
create or replace function pco_default_stage_map(p_church uuid, p_pathway uuid, p_workflow text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s.stage_key, st->>'id'), '{}')
    from pathway_stage_list((select v.id from pathway_versions v where v.pathway_id = p_pathway and v.status = 'published' order by v.version desc limit 1)) s
    join planning_center_workflows w on w.church_id = p_church and w.external_id = p_workflow
    cross join lateral jsonb_array_elements(w.steps) st
   where lower(btrim(st->>'name')) = lower(btrim(s.stage_name))
$$;

-- Where one journey has reached: the stage of its first activity not yet done (the last stage when all are done).
create or replace function enrollment_current_stage(p_enrollment uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select stage_key from pathway_progress(p_enrollment) where state <> 'done' order by stage_pos, pos limit 1),
    (select stage_key from pathway_progress(p_enrollment) order by stage_pos desc, pos desc limit 1))
$$;

-- Queue whatever this person's cards need: one card per linked workflow, then a move to the furthest step reached.
create or replace function pco_queue_cards(p_church uuid, p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org text; v_person text; w record; v_first uuid; v_step text; v_seq int; v_cstep text; v_cseq int; v_min int; r record;
begin
  if not pco_write_on(p_church, 'workflow_cards') then return; end if;
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  v_person := pco_person_of(p_church, p_person);
  for w in select distinct l.workflow_external_id as wf from planning_center_pathway_links l
            where l.church_id = p_church and l.external_org_id = v_org and l.workflow_external_id is not null loop
    v_first := null; v_step := null; v_seq := null;
    for r in select e.id, l.stage_map from enrollments e
               join pathway_versions pv on pv.id = e.pathway_version_id
               join planning_center_pathway_links l on l.church_id = e.church_id and l.pathway_id = pv.pathway_id and l.workflow_external_id = w.wf
              where e.church_id = p_church and e.person_id = p_person and enrollment_answer(e.id) = 'accepted'
              order by e.started_at, e.id loop
      v_first := coalesce(v_first, r.id);
      -- the furthest mapped step among the stages this journey has reached
      select st->>'id', (st->>'sequence')::int into v_cstep, v_cseq
        from pathway_stage_list(enrollment_version(r.id)) s
        join planning_center_workflows wf on wf.church_id = p_church and wf.external_org_id = v_org and wf.external_id = w.wf
        cross join lateral jsonb_array_elements(wf.steps) st
       where st->>'id' = r.stage_map->>s.stage_key
         and s.pos <= coalesce((select s2.pos from pathway_stage_list(enrollment_version(r.id)) s2 where s2.stage_key = enrollment_current_stage(r.id)), -1)
       order by (st->>'sequence')::int desc limit 1;
      if v_cseq is not null and v_cseq > coalesce(v_seq, -1) then v_step := v_cstep; v_seq := v_cseq; end if;
      v_cstep := null; v_cseq := null;
    end loop;
    continue when v_first is null;
    if v_person is null then
      insert into planning_center_outbox (church_id, kind, idempotency_key, enrollment_id, payload, status, detail)
      values (p_church, 'create_card', 'card:' || v_first, v_first, jsonb_build_object('workflow', w.wf), 'needs_admin',
              'This person isn’t linked to a Planning Center person yet. Link them in Review import, then retry.')
      on conflict do nothing;
      continue;
    end if;
    perform pco_enqueue(p_church, 'create_card', 'card:' || v_first, v_first, jsonb_build_object('person', v_person, 'workflow', w.wf));
    select min((st->>'sequence')::int) into v_min from planning_center_workflows wf cross join lateral jsonb_array_elements(wf.steps) st
     where wf.church_id = p_church and wf.external_org_id = v_org and wf.external_id = w.wf;
    if v_step is not null and v_seq > v_min then          -- a new card starts on the first step; anything further is a move
      perform pco_enqueue(p_church, 'move_card', 'move:' || v_person || ':' || w.wf || ':' || v_step, v_first,
        jsonb_build_object('person', v_person, 'workflow', w.wf, 'to_step', v_step, 'to_sequence', v_seq));
    end if;
  end loop;
end $$;

create or replace function pco_on_response() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.response = 'accepted' then perform pco_queue_cards(new.church_id, (select person_id from enrollments where id = new.enrollment_id)); end if;
  return new;
end $$;
create trigger enrollment_responses_planning_center after insert on enrollment_responses for each row execute function pco_on_response();

create or replace function pco_on_activity() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'reopened' then perform pco_queue_cards(new.church_id, (select person_id from enrollments where id = new.enrollment_id)); end if;
  return new;
end $$;

-- Everyone who has accepted a journey on these pathways (or on any linked pathway when p_pathway is null).
create or replace function pco_catch_up(p_church uuid, p_pathway uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select distinct e.person_id from enrollments e join pathway_versions v on v.id = e.pathway_version_id
             join planning_center_pathway_links l on l.church_id = e.church_id and l.pathway_id = v.pathway_id and l.workflow_external_id is not null
            where e.church_id = p_church and (p_pathway is null or v.pathway_id = p_pathway) and enrollment_answer(e.id) = 'accepted' loop
    perform pco_queue_cards(p_church, r.person_id); n := n + 1;
  end loop;
  return n;
end $$;

-- The map is now stage → step; null means "match by name". Linking catches up.
create or replace function link_pathway_workflow(p_church uuid, p_pathway uuid, p_workflow text, p_step_map jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); v_map jsonb;
begin
  if not exists (select 1 from pathways where id = p_pathway and church_id = p_church) then raise exception 'That pathway isn’t in this church.'; end if;
  if p_workflow is not null and not exists (select 1 from planning_center_workflows where church_id = p_church and external_org_id = v_org and external_id = p_workflow) then
    raise exception 'That Planning Center workflow isn’t in the last sync. Sync again.';
  end if;
  v_map := case when p_workflow is null then '{}' when p_step_map is null then pco_default_stage_map(p_church, p_pathway, p_workflow) else p_step_map end;
  if exists (select 1 from jsonb_each_text(v_map) m where not exists (select 1 from planning_center_workflows w cross join lateral jsonb_array_elements(w.steps) st
              where w.church_id = p_church and w.external_org_id = v_org and w.external_id = p_workflow and st->>'id' = m.value)) then
    raise exception 'That step isn’t in this workflow.';
  end if;
  insert into planning_center_pathway_links (church_id, pathway_id, external_org_id, workflow_external_id, step_map, stage_map, by_person, at)
  values (p_church, p_pathway, v_org, p_workflow, '{}', v_map, my_person_id(p_church), now())
  on conflict (church_id, pathway_id) do update set external_org_id = excluded.external_org_id, workflow_external_id = excluded.workflow_external_id,
    step_map = '{}', stage_map = excluded.stage_map, by_person = excluded.by_person, at = now();
  if p_workflow is not null then perform pco_catch_up(p_church, p_pathway); end if;
end $$;

create or replace function set_planning_center_write(p_church uuid, p_kind text, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform pco_org(p_church);                               -- church admin, connected
  insert into planning_center_write_switches (church_id, kind, enabled, by_person) values (p_church, p_kind, p_enabled, my_person_id(p_church));
  if p_kind = 'workflow_cards' and p_enabled then perform pco_catch_up(p_church, null); end if;
end $$;

-- move_card belongs to the workflow_cards switch, and records the card it moved.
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
                       and pco_write_on(p_church, case when o2.kind in ('create_card', 'promote_card', 'move_card') then 'workflow_cards' else 'shadow_schedule' end)
                     order by o2.created_at limit least(greatest(p_limit, 1), 25) for update skip locked)
    returning o.*)
  select pk.id, pk.kind, pk.payload, pk.attempts, pk.enrollment_id,
         (select to_jsonb(c) from planning_center_cards c where c.church_id = p_church and c.enrollment_id = pk.enrollment_id),
         (select to_jsonb(e) from planning_center_shadow_entries e where e.church_id = p_church and e.shadow_plan_id = (pk.payload->>'shadow_plan')::uuid),
         coalesce((select sp.id = (pk.payload->>'shadow_plan')::uuid and sp.status = 'confirmed' from shadow_plans sp
                    where sp.enrollment_id = pk.enrollment_id order by sp.at desc, sp.id desc limit 1), false),
         s.token_ciphertext, c.external_org_id
    from picked pk
    join integration_connections c on c.church_id = p_church and c.provider = 'planning_center' and c.status = 'active'
    join integration_secrets s on s.connection_id = c.id
   order by pk.created_at;
end $$;

create or replace function pco_outbox_finish(p_church uuid, p_id uuid, p_status text, p_detail text, p_result jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o planning_center_outbox; v_org text;
begin
  if not pco_can_work(p_church) then raise exception 'Only leaders, mentors and admins carry out Planning Center writes.' using errcode = '42501'; end if;
  if p_status not in ('done', 'needs_admin', 'pending') then raise exception 'Unknown outcome.'; end if;
  select * into o from planning_center_outbox where id = p_id and church_id = p_church and status = 'working';
  if o.id is null then return; end if;
  select external_org_id into v_org from integration_connections where church_id = p_church and provider = 'planning_center' and status = 'active';
  update planning_center_outbox set status = p_status, detail = left(p_detail, 500), result = p_result,
      done_at = case when p_status = 'done' then now() end where id = p_id;
  if p_status = 'done' and o.kind in ('create_card', 'promote_card', 'move_card') and p_result ? 'card' then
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

-- ── Background checks: the full status, for the safeguarding lead only ─────────────────────────────────────
-- The church's safeguarding lead, named by an admin (append-only: the latest row is who it is; a null person means
-- nobody is named).
create table safeguarding_leads (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  person_id uuid,
  by_person uuid not null,
  at timestamptz not null default clock_timestamp(),
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, by_person) references people (church_id, id)
);
create or replace function safeguarding_lead(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select person_id from safeguarding_leads where church_id = c order by at desc, id desc limit 1
$$;
create or replace function is_safeguarding_lead(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select my_person_id(c) is not null and safeguarding_lead(c) = my_person_id(c)
$$;

-- Planning Center's current check for each person, as Planning Center reports it.
create table planning_center_background_checks (
  church_id uuid not null references churches on delete cascade,
  external_org_id text not null,
  person_external_id text not null,
  person_id uuid,
  status text not null,                                    -- awaiting_applicant, report_processing, needs_review, complete_clear, …
  status_at timestamptz,
  last_seen_at timestamptz not null default now(),
  primary key (church_id, external_org_id, person_external_id),
  foreign key (church_id, person_id) references people (church_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['safeguarding_leads', 'planning_center_background_checks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('grant select on %I to authenticated', t);
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;
create policy admin_read on safeguarding_leads for select to authenticated using (has_role(church_id, array['church_admin']));
create policy lead_read on planning_center_background_checks for select to authenticated using (is_safeguarding_lead(church_id));
create trigger safeguarding_leads_immutable before update or delete on safeguarding_leads for each row execute function forbid_change();

create or replace function set_safeguarding_lead(p_church uuid, p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_church, array['church_admin']) then raise exception 'Only a church admin names the safeguarding lead.' using errcode = '42501'; end if;
  if p_person is not null and not (
       exists (select 1 from church_memberships m where m.church_id = p_church and m.person_id = p_person and m.revoked_at is null
                and m.role in ('church_admin', 'staff', 'ministry_leader'))) then
    raise exception 'The safeguarding lead needs to be an admin, staff member or ministry leader.';
  end if;
  insert into safeguarding_leads (church_id, person_id, by_person) values (p_church, p_person, my_person_id(p_church));
end $$;

-- From the sync: [{person, status, at}]. Records the raw status for the lead and, for the linked MissionForm person,
-- a safeguarding record when its meaning changes: cleared → complete; anything else → pending.
create or replace function apply_planning_center_background_checks(p_church uuid, p_checks jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_org text := pco_org(p_church); r jsonb; v_person uuid; v_status text; v_last text; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_checks, '[]')) loop
    continue when coalesce(r->>'person', '') = '' or coalesce(r->>'status', '') = '';
    select x.local_id into v_person from external_ids x where x.church_id = p_church and x.provider = 'planning_center' and x.external_org_id = v_org
       and x.external_type = 'Person' and x.local_table = 'people' and x.external_id = r->>'person' and x.unlinked_at is null;
    insert into planning_center_background_checks (church_id, external_org_id, person_external_id, person_id, status, status_at)
    values (p_church, v_org, r->>'person', v_person, left(r->>'status', 40), (r->>'at')::timestamptz)
    on conflict (church_id, external_org_id, person_external_id) do update
      set person_id = excluded.person_id, status = excluded.status, status_at = excluded.status_at, last_seen_at = now();
    continue when v_person is null;
    v_status := case when r->>'status' in ('complete_clear', 'manual_clear') then 'complete' else 'pending' end;
    select status into v_last from safeguarding_records
     where church_id = p_church and person_id = v_person and item = 'background_check' order by at desc, id desc limit 1;
    if v_last is distinct from v_status then
      insert into safeguarding_records (church_id, person_id, item, status, source) values (p_church, v_person, 'background_check', v_status, 'planning_center');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- What anyone but the lead sees: cleared, in_progress (Planning Center is working on it), in_review (it's with the
-- safeguarding lead: needs review, or not clear), submitted (the person's word), needed.
create or replace function background_check_state(c uuid, person uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when (select status from safeguarding_records where church_id = c and person_id = person and item = 'background_check'
           order by at desc, id desc limit 1) = 'complete' then 'cleared'
    when exists (select 1 from planning_center_background_checks b where b.church_id = c and b.person_id = person
                  and b.status in ('needs_review', 'complete_not_clear', 'manual_not_clear')) then 'in_review'
    when exists (select 1 from planning_center_background_checks b where b.church_id = c and b.person_id = person
                  and b.status in ('awaiting_applicant', 'report_processing')) then 'in_progress'
    when exists (select 1 from background_check_submissions where church_id = c and person_id = person) then 'submitted'
    else 'needed' end
$$;

-- The lead's list: checks that need a person to look at them.
create or replace function background_checks_for_lead(c uuid)
returns table (person_id uuid, name text, status text, status_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.person_id, coalesce(p.display_name, pp.name, 'Someone in Planning Center'), b.status, b.status_at
    from planning_center_background_checks b
    left join people p on p.id = b.person_id
    left join planning_center_people pp on pp.church_id = b.church_id and pp.external_org_id = b.external_org_id and pp.external_id = b.person_external_id
   where b.church_id = c and is_safeguarding_lead(c) and b.status in ('needs_review', 'complete_not_clear', 'manual_not_clear')
   order by b.status_at desc nulls last
$$;

revoke all on function pathway_stage_list(uuid), pco_default_stage_map(uuid, uuid, text), enrollment_current_stage(uuid), pco_queue_cards(uuid, uuid),
  pco_catch_up(uuid, uuid), safeguarding_lead(uuid), is_safeguarding_lead(uuid), set_safeguarding_lead(uuid, uuid),
  apply_planning_center_background_checks(uuid, jsonb), background_checks_for_lead(uuid) from public, anon;
grant execute on function pathway_stage_list(uuid), is_safeguarding_lead(uuid), set_safeguarding_lead(uuid, uuid),
  apply_planning_center_background_checks(uuid, jsonb), background_checks_for_lead(uuid) to authenticated;

-- ── Catch up what's already linked ──────────────────────────────────────────────────────────────────────────
-- Links made before this mapped activities; map their stages by name now, then queue anyone already accepted.
update planning_center_pathway_links l set stage_map = pco_default_stage_map(l.church_id, l.pathway_id, l.workflow_external_id), step_map = '{}'
 where l.workflow_external_id is not null and l.stage_map = '{}';
select pco_catch_up(c.church_id, null) from integration_connections c where c.provider = 'planning_center' and c.status = 'active';
