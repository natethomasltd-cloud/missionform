-- 0030 Scheduled-serving readiness (MF-032, MF-D-41).
-- For each person Planning Center has scheduled in the coming weeks, in a role MissionForm knows: where they are
-- with that role. Four plain states, never a score, a percentage or a ranking:
--   ready       a leader recorded "ready" after a conversation, and nobody withdrew it since
--   not_yet     the latest conversation said "not yet"
--   on_pathway  on the pathway for that role, no decision yet
--   no_pathway  serving in Planning Center with no journey for this role in MissionForm
-- plus whether a required safeguarding item is still open, for ministries that work with children.
-- Leaders see their own ministries; church admins and staff see every ministry. Nothing here writes anything.

create or replace function scheduled_readiness(p_church uuid, p_ministry uuid default null, p_days int default 28)
returns table (starts_at timestamptz, plan_title text, person_id uuid, person_name text, serving_role_id uuid, role_name text,
               ministry_id uuid, ministry_name text, schedule_status text, readiness text, decided_at timestamptz, safeguarding_open boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not (has_role(p_church, array['church_admin', 'staff'])
          or exists (select 1 from ministries mi where mi.church_id = p_church and mi.archived_at is null
                      and has_ministry_role(p_church, mi.id, array['ministry_leader']))) then
    raise exception 'Only leaders, staff and church admins see who is scheduled.' using errcode = '42501';
  end if;
  return query
  with sched as (
    select s.plan_starts_at, s.plan_title, s.status, pp.person_id, pos.serving_role_id
      from planning_center_schedule s
      join integration_connections c on c.church_id = s.church_id and c.provider = 'planning_center' and c.status = 'active'
                                     and c.external_org_id = s.external_org_id
      join planning_center_people pp on pp.church_id = s.church_id and pp.external_org_id = s.external_org_id and pp.external_id = s.person_external_id
      join planning_center_positions pos on pos.church_id = s.church_id and pos.external_org_id = s.external_org_id
           and pos.team_external_id = s.team_external_id and lower(pos.name) = lower(s.position_name) and pos.left_out_at is null
     where s.church_id = p_church and s.removed_at is null and pp.person_id is not null and pos.serving_role_id is not null
       and s.plan_starts_at >= now() - interval '12 hours'
       and s.plan_starts_at < now() + make_interval(days => least(greatest(p_days, 1), 56))
  ), journeys as (
    -- Every journey this person has had for this role, with its latest decision.
    select sc.person_id, sc.serving_role_id, e.closed_at, d.decision, d.at
      from (select distinct person_id, serving_role_id from sched) sc
      join enrollments e on e.church_id = p_church and e.person_id = sc.person_id and enrollment_role(e.id) = sc.serving_role_id
      left join lateral (select x.decision, x.at from readiness_confirmations x where x.enrollment_id = e.id order by x.at desc, x.id desc limit 1) d on true
  )
  select sc.plan_starts_at, sc.plan_title, sc.person_id, p.display_name, sc.serving_role_id, r.name, m.id, m.name, sc.status,
         case when exists (select 1 from journeys j where j.person_id = sc.person_id and j.serving_role_id = sc.serving_role_id and j.decision = 'ready') then 'ready'
              when exists (select 1 from journeys j where j.person_id = sc.person_id and j.serving_role_id = sc.serving_role_id and j.closed_at is null and j.decision = 'not_yet') then 'not_yet'
              when exists (select 1 from journeys j where j.person_id = sc.person_id and j.serving_role_id = sc.serving_role_id and j.closed_at is null) then 'on_pathway'
              else 'no_pathway' end,
         (select max(j.at) from journeys j where j.person_id = sc.person_id and j.serving_role_id = sc.serving_role_id and j.decision = 'ready'),
         m.safeguarding and exists (select 1 from safeguarding_status(p_church, sc.person_id) g where g.status <> 'complete')
    from sched sc
    join people p on p.id = sc.person_id
    join serving_roles r on r.id = sc.serving_role_id
    join teams t on t.id = r.team_id
    join ministries m on m.id = t.ministry_id
   where (p_ministry is null or m.id = p_ministry)
     and has_ministry_role(p_church, m.id, array['church_admin', 'staff', 'ministry_leader'])
   order by sc.plan_starts_at, m.name, r.name, p.display_name;
end $$;
revoke all on function scheduled_readiness(uuid, uuid, int) from public, anon;
grant execute on function scheduled_readiness(uuid, uuid, int) to authenticated;

-- ── A person can be linked again after a link ends ──────────────────────────────────────────────────────────
-- 0027 ended links instead of deleting them, but the old one-link-per-person rule still counted ended links, so
-- someone unlinked (or linked to a church's earlier Planning Center organization) could never be linked again.
-- One *current* link per local record is the rule.
alter table external_ids drop constraint external_ids_church_id_provider_local_table_local_id_key;
create unique index external_ids_one_current_link on external_ids (church_id, provider, local_table, local_id) where unlinked_at is null;

create or replace function pco_link_person(p_church uuid, p_org text, p_external text, p_person uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from external_ids where church_id = p_church and provider = 'planning_center' and local_table = 'people'
              and local_id = p_person and unlinked_at is null
              and not (external_org_id = p_org and external_type = 'Person' and external_id = p_external)) then
    raise exception 'That person is linked to another Planning Center record. Choose someone else, or someone new.';
  end if;
  insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id)
    values (p_church, 'planning_center', p_org, 'Person', p_external, 'people', p_person)
    on conflict (church_id, provider, external_org_id, external_type, external_id)
    do update set local_id = excluded.local_id, unlinked_at = null, last_seen_at = now();
  update planning_center_people set person_id = p_person, held_reason = null
   where church_id = p_church and external_org_id = p_org and external_id = p_external;
end $$;

-- Relinking a person ends their previous record's link, so that record can be linked again later.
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
