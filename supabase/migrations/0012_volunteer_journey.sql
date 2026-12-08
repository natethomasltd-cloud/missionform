-- MissionForm 0012 — the volunteer's journey (MF-016).
-- An enrollment made by a leader is an invitation until the person answers it. Answers and reflections are the
-- person's own words, recorded as new rows (history never moves). Nothing here is scored: the practice situation's
-- answers are shown and forgotten, never stored.

-- ── Answering an invitation ─────────────────────────────────────────────────
create table enrollment_responses (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  response text not null check (response in ('accepted', 'declined', 'stepped_back')),
  responded_by uuid not null,
  at timestamptz not null default clock_timestamp(),   -- the moment, not the transaction: two answers in one transaction keep their order
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, responded_by) references people (church_id, id)
);
create index enrollment_responses_enrollment on enrollment_responses (enrollment_id, at);

alter table enrollment_responses enable row level security;
create policy involved_read on enrollment_responses for select to authenticated
  using (exists (select 1 from enrollments e where e.id = enrollment_responses.enrollment_id));
-- Only the person on the pathway answers, as themselves.
create policy self_insert on enrollment_responses for insert to authenticated
  with check (responded_by = my_person_id(church_id)
    and exists (select 1 from enrollments e where e.id = enrollment_responses.enrollment_id and e.church_id = enrollment_responses.church_id
                  and e.person_id = my_person_id(enrollment_responses.church_id)));
grant select, insert on enrollment_responses to authenticated;
create trigger enrollment_responses_audit after insert or update or delete on enrollment_responses for each row execute function write_audit();
create trigger enrollment_responses_immutable before update or delete on enrollment_responses for each row execute function forbid_change();

-- The latest answer, or null while the invitation is open.
create or replace function enrollment_answer(e uuid) returns text language sql stable as $$
  select response from enrollment_responses where enrollment_id = e order by at desc, id desc limit 1
$$;
grant execute on function enrollment_answer(uuid) to authenticated;

-- ── Reflections ─────────────────────────────────────────────────────────────
-- The volunteer's own words on a step. Saving again adds a row; the newest is the one shown. Their mentor and
-- leaders read them through the same visibility as the enrollment (who exactly may read them becomes a church
-- setting with the mentor views, MF-017).
create table reflections (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  activity_key text not null check (activity_key ~ '^[a-z0-9_]{1,60}$'),
  body text not null check (length(trim(body)) between 1 and 4000),
  written_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, written_by) references people (church_id, id)
);
create index reflections_enrollment on reflections (enrollment_id, activity_key, at);

alter table reflections enable row level security;
create policy involved_read on reflections for select to authenticated
  using (exists (select 1 from enrollments e where e.id = reflections.enrollment_id));
create policy self_insert on reflections for insert to authenticated
  with check (written_by = my_person_id(church_id)
    and exists (select 1 from enrollments e where e.id = reflections.enrollment_id and e.church_id = reflections.church_id
                  and e.person_id = my_person_id(reflections.church_id)));
grant select, insert on reflections to authenticated;
create trigger reflections_audit after insert or update or delete on reflections for each row execute function write_audit();
create trigger reflections_immutable before update or delete on reflections for each row execute function forbid_change();

-- Moves are read newest-first too; give them the same clock (0011 used the transaction time).
alter table enrollment_moves alter column moved_at set default clock_timestamp();

-- ── Recording a step needs an accepted invitation ───────────────────────────
-- A person who hasn't said yes (or has stepped back) can't move forward on that pathway. Leaders and imports can.
create or replace function guard_answered() returns trigger language plpgsql set search_path = public as $$
declare e record;
begin
  if auth.uid() is null then return new; end if;
  select * into e from enrollments where id = new.enrollment_id;
  if e.person_id = my_person_id(new.church_id) and enrollment_answer(new.enrollment_id) is distinct from 'accepted'
     and not exists (select 1 from pathway_versions v join pathways p on p.id = v.pathway_id where v.id = e.pathway_version_id and p.is_foundation) then
    raise exception 'say yes to the invitation first';
  end if;
  return new;
end $$;
create trigger activity_events_answered before insert on activity_events for each row execute function guard_answered();
