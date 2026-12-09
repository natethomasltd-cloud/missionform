-- MissionForm 0022 — one open journey per person per serving role (founder report, 8 Dec 2026: a volunteer showed
-- three Greeter journeys). Nothing stopped a leader inviting the same person to the same role twice, so each
-- invitation made another enrollment. Now: a second invitation to a role someone is already on is refused (they can
-- start again on the one they have), and existing duplicates are closed. Closing is a recorded fact, never a delete:
-- the row and everything done on it stay in history; closed journeys simply stop appearing anywhere.

alter table enrollments add column closed_at timestamptz;
alter table enrollments add column closed_reason text check (closed_reason in ('duplicate'));
alter table enrollments add column closed_into uuid;
alter table enrollments add constraint enrollments_closed_into_fk foreign key (church_id, closed_into) references enrollments (church_id, id);
alter table enrollments add constraint enrollments_closed_shape check ((closed_at is null) = (closed_reason is null));
-- Signed-in people can still only change the mentor (0002's column grant); closing is the database's own work.

-- Closed journeys are invisible to everyone signed in, on top of the existing read policies.
create policy open_only on enrollments as restrictive for select to authenticated using (closed_at is null);

-- The serving role an enrollment is for (null for the church-wide foundations).
create or replace function enrollment_role(e uuid) returns uuid language sql stable security definer set search_path = public as $$
  select p.serving_role_id from enrollments en join pathway_versions v on v.id = en.pathway_version_id join pathways p on p.id = v.pathway_id
   where en.id = e and not p.is_foundation
$$;

create or replace function guard_one_enrollment_per_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare role uuid;
begin
  select p.serving_role_id into role from pathway_versions v join pathways p on p.id = v.pathway_id
   where v.id = new.pathway_version_id and not p.is_foundation;
  if role is null then return new; end if;   -- foundations have their own once-only rule (enroll_foundations)
  -- Someone who may not enroll here at all is refused by row-level security, not told who is already on what.
  if auth.uid() is not null and not has_ministry_role(new.church_id, pathway_version_ministry(new.pathway_version_id), array['church_admin', 'staff', 'ministry_leader']) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext(new.person_id::text || role::text));
  if exists (select 1 from enrollments e where e.church_id = new.church_id and e.person_id = new.person_id and e.closed_at is null
               and enrollment_role(e.id) = role) then
    raise exception 'already on a pathway for this role' using errcode = '23505';
  end if;
  return new;
end $$;
create trigger enrollments_one_per_role before insert on enrollments for each row execute function guard_one_enrollment_per_role();

-- Close existing duplicates: per person and role, keep the journey with the most done (then the earliest started).
with ranked as (
  select e.id, e.church_id, enrollment_role(e.id) as role, e.person_id,
         row_number() over (partition by e.church_id, e.person_id, enrollment_role(e.id)
                            order by (select count(*) from activity_events a where a.enrollment_id = e.id) desc, e.started_at, e.id) as n,
         first_value(e.id) over (partition by e.church_id, e.person_id, enrollment_role(e.id)
                                 order by (select count(*) from activity_events a where a.enrollment_id = e.id) desc, e.started_at, e.id) as keep
    from enrollments e where e.closed_at is null and enrollment_role(e.id) is not null
)
update enrollments e set closed_at = now(), closed_reason = 'duplicate', closed_into = r.keep
  from ranked r where r.id = e.id and r.n > 1;

-- mentor_load (0021) runs with the definer's rights, so it skips closed journeys itself.
create or replace function mentor_load(p_church uuid) returns table (person_id uuid, walking_with int)
language sql stable security definer set search_path = public as $$
  select e.mentor_person_id, count(*)::int
    from enrollments e
   where e.church_id = p_church and e.mentor_person_id is not null and e.closed_at is null
     and (has_role(p_church, array['church_admin', 'staff'])
          or exists (select 1 from church_memberships cm where cm.church_id = p_church and cm.person_id = my_person_id(p_church)
                       and cm.role = 'ministry_leader' and cm.revoked_at is null))
     and coalesce((select r.response from enrollment_responses r where r.enrollment_id = e.id order by r.at desc, r.id desc limit 1), 'waiting')
         not in ('declined', 'stepped_back')
     and not exists (select 1 from readiness_confirmations rc where rc.enrollment_id = e.id and rc.decision = 'ready')
   group by e.mentor_person_id
$$;
