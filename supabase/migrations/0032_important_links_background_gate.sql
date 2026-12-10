-- 0032 Important links, and the background check gate (MF-D-43).
-- Setup gets a place for the links a church sends people to. The first that MissionForm acts on is the
-- background check: when a church has one, a ministry that works with children asks for it in two places.
--   Starting the pathway waits until the person says they've filled it out (they learn while it clears).
--   Asking for a shadow Sunday waits until Planning Center says it's cleared.
-- The words that explain why are safeguarding content: a church admin writes or edits them, and saving them is
-- that admin's named, dated approval. MissionForm never starts or reads inside a background check itself; the
-- "cleared" fact comes only from Planning Center (0026).

create table church_links (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  kind text not null check (kind in ('background_check', 'other')),
  label text not null check (length(btrim(label)) between 1 and 80),
  url text not null check (url ~ '^https://[^\s]+$' and length(url) <= 500),
  note text check (length(note) <= 1200),                  -- for the background check: why we ask, as the church says it
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  removed_at timestamptz,
  unique (church_id, id),
  foreign key (church_id, approved_by) references people (church_id, id)
);
create unique index church_links_one_background_check on church_links (church_id) where kind = 'background_check' and removed_at is null;

alter table church_links enable row level security;
create policy member_read on church_links for select to authenticated using (church_id in (select my_church_ids()) and removed_at is null or has_role(church_id, array['church_admin']));
create policy admin_insert on church_links for insert to authenticated with check (has_role(church_id, array['church_admin']) and approved_by = my_person_id(church_id));
create policy admin_remove on church_links for update to authenticated using (has_role(church_id, array['church_admin'])) with check (has_role(church_id, array['church_admin']));
grant select on church_links to authenticated;
grant insert (church_id, kind, label, url, note, approved_by) on church_links to authenticated;
grant update (removed_at) on church_links to authenticated;

-- "I've filled it out": the person's own word that they submitted it. Not a clearance, never shown as one.
create table background_check_submissions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  person_id uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id, person_id) references people (church_id, id)
);
alter table background_check_submissions enable row level security;
create policy own_or_leader_read on background_check_submissions for select to authenticated
  using (church_id in (select my_church_ids()) and (person_id = my_person_id(church_id) or can_see_safeguarding(church_id, person_id)));
create policy own_insert on background_check_submissions for insert to authenticated with check (person_id = my_person_id(church_id));
grant select on background_check_submissions to authenticated;
grant insert (church_id, person_id) on background_check_submissions to authenticated;

do $$
declare t text;
begin
  foreach t in array array['church_links', 'background_check_submissions'] loop
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;
create trigger background_check_submissions_immutable before update or delete on background_check_submissions for each row execute function forbid_change();

-- Where someone stands: cleared (Planning Center says so), submitted (they said they filled it out), or needed.
create or replace function background_check_state(c uuid, person uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when (select status from safeguarding_records where church_id = c and person_id = person and item = 'background_check'
           order by at desc, id desc limit 1) = 'complete' then 'cleared'
    when exists (select 1 from background_check_submissions where church_id = c and person_id = person) then 'submitted'
    else 'needed' end
$$;

-- Does this journey ask for a background check? Its ministry works with children, and the church set a link.
create or replace function enrollment_background_gate(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select enrollment_needs_safeguarding(e)
     and exists (select 1 from church_links l join enrollments x on x.church_id = l.church_id
                  where x.id = e and l.kind = 'background_check' and l.removed_at is null)
$$;
-- Someone's state is private: a person reads their own; the triggers read it for the gates.
create or replace function my_background_check(c uuid) returns text
language sql stable security definer set search_path = public as $$ select background_check_state(c, my_person_id(c)) where my_person_id(c) is not null $$;
revoke all on function background_check_state(uuid, uuid), enrollment_background_gate(uuid), my_background_check(uuid) from public, anon;
grant execute on function enrollment_background_gate(uuid), my_background_check(uuid) to authenticated;

-- Gate 1: no step on the journey until the person has filled it out (or it's already cleared).
create or replace function require_background_submission() returns trigger language plpgsql security definer set search_path = public as $$
declare v_person uuid;
begin
  if auth.uid() is null or not enrollment_background_gate(new.enrollment_id) then return new; end if;
  select person_id into v_person from enrollments where id = new.enrollment_id;
  if background_check_state(new.church_id, v_person) = 'needed' then
    raise exception 'Before you start, fill out the background check.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger activity_events_background_gate before insert on activity_events for each row execute function require_background_submission();

-- Gate 2: no shadow Sunday in a ministry that works with children until it's cleared.
create or replace function require_background_clearance() returns trigger language plpgsql security definer set search_path = public as $$
declare v_person uuid;
begin
  if auth.uid() is null or new.status <> 'requested' or not enrollment_background_gate(new.enrollment_id) then return new; end if;
  select person_id into v_person from enrollments where id = new.enrollment_id;
  if background_check_state(new.church_id, v_person) <> 'cleared' then
    raise exception 'Your background check hasn’t cleared yet. You can pick a shadow Sunday as soon as it does.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger shadow_plans_background_gate before insert on shadow_plans for each row execute function require_background_clearance();
