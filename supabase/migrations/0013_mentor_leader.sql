-- MissionForm 0013 — mentor and leader views (MF-017).
-- Notes between the people walking with a volunteer, the readiness conversation and its safeguarding gate,
-- procedure updates and who has read them. Everything is append-only and named; nothing is scored.

-- ── Who may read mentor feedback: the church decides (MF-017 criterion) ─────
alter table churches add column note_readers text[] not null default array['volunteer', 'mentor', 'ministry_leader', 'staff', 'church_admin']
  check (note_readers <@ array['volunteer', 'mentor', 'ministry_leader', 'staff', 'church_admin']);
grant update (note_readers) on churches to authenticated;

-- ── Notes ───────────────────────────────────────────────────────────────────
-- invitation:    the leader's personal words on an invitation; the volunteer and leaders read it.
-- feedback:      a mentor (or leader) on how someone is doing, optionally suggesting a leader conversation;
--                read by whoever the church allows (note_readers) and always by its author.
-- encouragement: a leader's note to a volunteer, in their own voice; the volunteer and its author read it.
create table journey_notes (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  kind text not null check (kind in ('invitation', 'feedback', 'encouragement')),
  body text not null check (length(trim(body)) between 1 and 4000),
  suggests_conversation boolean not null default false check (not suggests_conversation or kind = 'feedback'),
  written_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, written_by) references people (church_id, id)
);
create index journey_notes_enrollment on journey_notes (enrollment_id, at);

-- The roles a person holds for one enrollment: volunteer (it's theirs), mentor (assigned), or their leader roles.
create or replace function enrollment_roles(e uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when en.person_id = my_person_id(en.church_id) then 'volunteer' end,
    case when en.mentor_person_id = my_person_id(en.church_id) then 'mentor' end,
    case when has_ministry_role(en.church_id, pathway_version_ministry(en.pathway_version_id), array['ministry_leader']) then 'ministry_leader' end,
    case when has_role(en.church_id, array['staff']) then 'staff' end,
    case when has_role(en.church_id, array['church_admin']) then 'church_admin' end], null)
  from enrollments en where en.id = e
$$;
grant execute on function enrollment_roles(uuid) to authenticated;

create or replace function can_read_note(n journey_notes) returns boolean
language sql stable security definer set search_path = public as $$
  select n.written_by = my_person_id(n.church_id) or case n.kind
    when 'feedback' then enrollment_roles(n.enrollment_id) && (select note_readers from churches where id = n.church_id)
    when 'encouragement' then 'volunteer' = any (enrollment_roles(n.enrollment_id))
    else enrollment_roles(n.enrollment_id) && array['volunteer', 'ministry_leader', 'staff', 'church_admin'] end
$$;

alter table journey_notes enable row level security;
create policy readers on journey_notes for select to authenticated using (church_id in (select my_church_ids()) and can_read_note(journey_notes));
-- Feedback comes from the mentor or a leader; invitations and encouragement from leaders. Always as yourself.
create policy writers on journey_notes for insert to authenticated with check (
  written_by = my_person_id(church_id)
  and exists (select 1 from enrollments e where e.id = journey_notes.enrollment_id and e.church_id = journey_notes.church_id)
  and case kind when 'feedback' then enrollment_roles(enrollment_id) && array['mentor', 'ministry_leader', 'staff', 'church_admin']
                else enrollment_roles(enrollment_id) && array['ministry_leader', 'staff', 'church_admin'] end);
grant select, insert on journey_notes to authenticated;
create trigger journey_notes_audit after insert or update or delete on journey_notes for each row execute function write_audit();
create trigger journey_notes_immutable before update or delete on journey_notes for each row execute function forbid_change();

-- ── Safeguarding: separate from learning ────────────────────────────────────
-- Ministries marked for safeguarding need three things before anyone is confirmed ready. Lessons finished
-- never change them. Background-check status only ever comes from Planning Center (written by the sync, MF-021,
-- never re-run or decided here); until Forms is connected, a leader records the signed policy, and the
-- in-person training, with their name and the date (MF-D-19).
create table safeguarding_records (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  person_id uuid not null,
  item text not null check (item in ('background_check', 'policy_signed', 'training')),
  status text not null check (status in ('complete', 'pending', 'not_started')),
  source text not null check (source in ('planning_center', 'leader')),
  recorded_by uuid,                                   -- the leader; null when Planning Center reported it
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, recorded_by) references people (church_id, id),
  check ((item = 'background_check') = (source = 'planning_center')),
  check ((source = 'leader') = (recorded_by is not null))
);
create index safeguarding_records_person on safeguarding_records (person_id, item, at);

-- Leaders of a safeguarding ministry the person is on see their records; the person sees their own.
create or replace function can_see_safeguarding(c uuid, person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select person = my_person_id(c) or has_role(c, array['church_admin', 'staff'])
      or exists (select 1 from enrollments e where e.church_id = c and e.person_id = person
                  and has_ministry_role(c, pathway_version_ministry(e.pathway_version_id), array['ministry_leader']))
$$;
alter table safeguarding_records enable row level security;
create policy involved_read on safeguarding_records for select to authenticated
  using (church_id in (select my_church_ids()) and can_see_safeguarding(church_id, person_id));
-- Leaders record only what they witness: the signed policy and the training. Never a background check.
create policy leader_insert on safeguarding_records for insert to authenticated with check (
  source = 'leader' and item in ('policy_signed', 'training') and recorded_by = my_person_id(church_id)
  and exists (select 1 from enrollments e where e.church_id = safeguarding_records.church_id and e.person_id = safeguarding_records.person_id
               and has_ministry_role(e.church_id, pathway_version_ministry(e.pathway_version_id), array['church_admin', 'staff', 'ministry_leader'])));
grant select, insert on safeguarding_records to authenticated;
create trigger safeguarding_records_audit after insert or update or delete on safeguarding_records for each row execute function write_audit();
create trigger safeguarding_records_immutable before update or delete on safeguarding_records for each row execute function forbid_change();

-- The latest status of each item for a person (missing items read as not started).
create or replace function safeguarding_status(c uuid, person uuid)
returns table (item text, status text, source text, recorded_by uuid, at timestamptz)
language sql stable as $$
  select i.item, coalesce(r.status, 'not_started'), r.source, r.recorded_by, r.at
    from unnest(array['background_check', 'policy_signed', 'training']) as i(item)
    left join lateral (select * from safeguarding_records s where s.church_id = c and s.person_id = person and s.item = i.item
                        order by s.at desc, s.id desc limit 1) r on true
$$;
grant execute on function safeguarding_status(uuid, uuid) to authenticated;

create or replace function enrollment_needs_safeguarding(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select m.safeguarding from ministries m where m.id = enrollment_ministry(e)), false)
$$;
grant execute on function enrollment_needs_safeguarding(uuid) to authenticated;

-- ── The readiness conversation ──────────────────────────────────────────────
-- A leader records it as themselves; "ready" is refused while a required safeguarding item is incomplete.
-- Recording it also marks the pathway's leader-conversation step done, so the first Sunday opens.
alter table readiness_confirmations alter column at set default clock_timestamp();
create or replace function guard_readiness() returns trigger language plpgsql set search_path = public as $$
declare e record; open_items text;
begin
  select * into e from enrollments where id = new.enrollment_id;
  if new.decision = 'ready' and enrollment_needs_safeguarding(new.enrollment_id) then
    select string_agg(replace(item, '_', ' '), ', ') into open_items from safeguarding_status(e.church_id, e.person_id) where status <> 'complete';
    if open_items is not null then raise exception 'safeguarding isn''t complete yet: %', open_items; end if;
  end if;
  return new;
end $$;
create trigger readiness_guard before insert on readiness_confirmations for each row execute function guard_readiness();

create or replace function mark_conversation_done() returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if new.decision <> 'ready' then return new; end if;
  -- only steps that are open now; if earlier steps aren't done yet, the conversation step stays for later
  for k in select p.activity_key from pathway_progress(new.enrollment_id) p
            where p.source = 'pathway' and p.recorder = 'leader' and p.state = 'available' loop
    insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values (new.church_id, new.enrollment_id, k, 'completed', new.confirmed_by);
  end loop;
  return new;
end $$;
create trigger readiness_marks_conversation after insert on readiness_confirmations for each row execute function mark_conversation_done();

-- The first Sunday waits for a leader's "ready" (prototype: convo and first can't be done until confirmed).
create or replace function guard_first_sunday() returns trigger language plpgsql set search_path = public as $$
declare k text;
begin
  select a.kind into k from pathway_activities((select definition from pathway_versions where id = enrollment_version(new.enrollment_id))) a
   where a.activity_key = new.activity_key;
  if k = 'first' and new.kind <> 'reopened' and coalesce((select decision from readiness_confirmations where enrollment_id = new.enrollment_id
                                       order by at desc, id desc limit 1), '') <> 'ready' then
    raise exception 'your first Sunday comes after your leader confirms you''re ready';
  end if;
  return new;
end $$;
create trigger activity_events_first_sunday before insert on activity_events for each row execute function guard_first_sunday();

-- ── Procedure updates ───────────────────────────────────────────────────────
create table procedure_updates (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  ministry_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 200),
  body text,
  published_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, published_by) references people (church_id, id)
);
create table update_acknowledgments (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  update_id uuid not null,
  person_id uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  unique (update_id, person_id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, update_id) references procedure_updates (church_id, id),
  foreign key (church_id, person_id) references people (church_id, id)
);

-- Everyone serving on (or preparing for) the ministry reads its updates; its leaders, staff and admins publish them.
create or replace function serves_in(c uuid, ministry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from enrollments e where e.church_id = c and e.person_id = my_person_id(c)
                  and pathway_version_ministry(e.pathway_version_id) = ministry and enrollment_answer(e.id) = 'accepted')
$$;
alter table procedure_updates enable row level security;
create policy readers on procedure_updates for select to authenticated using (church_id in (select my_church_ids())
  and (serves_in(church_id, ministry_id) or has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader'])));
create policy publishers on procedure_updates for insert to authenticated with check (published_by = my_person_id(church_id)
  and has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']));
grant select, insert on procedure_updates to authenticated;

alter table update_acknowledgments enable row level security;
create policy readers on update_acknowledgments for select to authenticated using (person_id = my_person_id(church_id)
  or exists (select 1 from procedure_updates u where u.id = update_acknowledgments.update_id
              and has_ministry_role(u.church_id, u.ministry_id, array['church_admin', 'staff', 'ministry_leader'])));
create policy self_insert on update_acknowledgments for insert to authenticated with check (person_id = my_person_id(church_id)
  and exists (select 1 from procedure_updates u where u.id = update_acknowledgments.update_id and u.church_id = update_acknowledgments.church_id));
grant select, insert on update_acknowledgments to authenticated;

do $$
declare t text;
begin
  foreach t in array array['procedure_updates', 'update_acknowledgments'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
    execute format('create trigger %I before update or delete on %I for each row execute function forbid_change()', t || '_immutable', t);
  end loop;
end $$;

-- ── Mentors: a leader can change who walks with someone ─────────────────────
-- (enrollments.mentor_person_id is already updatable by the ministry's leaders, 0002; the audit log records it.)
