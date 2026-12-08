-- MissionForm 0014 — shadow Sundays (MF-017, added after 0013 merged).
-- ── Shadow Sundays: the volunteer picks, the mentor confirms ────────────────
-- Until Planning Center schedules are read (MF-021) and writes are authorized (MF-050), the shadow Sunday is
-- agreed here: the volunteer asks for a Sunday, their mentor (or a leader) confirms it or asks for another.
-- Each step is a new row; the latest one is where it stands.
create table shadow_plans (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  sunday date not null check (extract(isodow from sunday) = 7),
  status text not null check (status in ('requested', 'confirmed', 'declined')),
  by_person uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, by_person) references people (church_id, id)
);
create index shadow_plans_enrollment on shadow_plans (enrollment_id, at);

-- The Sunday most recently asked for (read outside the policy, which can't query its own table).
create or replace function requested_sunday(e uuid) returns date language sql stable security definer set search_path = public as $$
  select sunday from shadow_plans where enrollment_id = e and status = 'requested' order by at desc, id desc limit 1
$$;
grant execute on function requested_sunday(uuid) to authenticated;

alter table shadow_plans enable row level security;
create policy involved_read on shadow_plans for select to authenticated
  using (exists (select 1 from enrollments e where e.id = shadow_plans.enrollment_id));
-- The volunteer asks (for a Sunday still ahead); their mentor or a leader answers that request.
create policy request_or_answer on shadow_plans for insert to authenticated with check (
  by_person = my_person_id(church_id)
  and exists (select 1 from enrollments e where e.id = shadow_plans.enrollment_id and e.church_id = shadow_plans.church_id)
  and case status
        when 'requested' then 'volunteer' = any (enrollment_roles(enrollment_id)) and sunday > current_date
        else enrollment_roles(enrollment_id) && array['mentor', 'ministry_leader', 'staff', 'church_admin']
             and sunday = requested_sunday(enrollment_id)
      end);
grant select, insert on shadow_plans to authenticated;
create trigger shadow_plans_audit after insert or update or delete on shadow_plans for each row execute function write_audit();
create trigger shadow_plans_immutable before update or delete on shadow_plans for each row execute function forbid_change();
