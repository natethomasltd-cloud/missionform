-- MissionForm 0023 — OVERWATCH independent architecture review 001, corrective work.
--
-- 1. Within-church privacy. Journeys were visible per person: a leader or mentor who could see one of someone's
--    journeys could see all of them (a First Impressions leader saw the same volunteer's Next Gen journey, and a
--    mentor saw journeys they don't mentor). Visibility is now per journey. Progress, reflections, notes, answers and
--    shadow plans follow, because their policies go through the journey. The shared church-wide foundations stay
--    visible to whoever can see one of that person's role journeys, since leaders need to know where someone is.
-- 2. Suspended churches are read-only. Terminated churches already had no access (my_church_ids). Members of a
--    suspended church can still sign in, read and export what's theirs; nothing signed in can change anything until
--    MissionForm restores the church. Status itself was never writable by a signed-in user (0001 column grant).

-- ── 1. Journey visibility per journey ──────────────────────────────────────────────────────────────────────────
create or replace function can_see_enrollment(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with x as (
    select en.church_id, en.person_id, en.mentor_person_id, pathway_version_ministry(en.pathway_version_id) as ministry
      from enrollments en where en.id = e
  )
  select exists (
    select 1 from x
     where x.person_id = my_person_id(x.church_id)                                          -- their own
        or has_role(x.church_id, array['church_admin', 'staff', 'ministry_leader'])         -- church-wide roles
        or x.mentor_person_id = my_person_id(x.church_id)                                   -- the journey they mentor
        or (x.ministry is not null
            and has_ministry_role(x.church_id, x.ministry, array['church_admin', 'staff', 'ministry_leader']))
        or (x.ministry is null and exists (                                                 -- shared foundations
              select 1 from enrollments r
               where r.church_id = x.church_id and r.person_id = x.person_id and r.closed_at is null
                 and pathway_version_ministry(r.pathway_version_id) is not null
                 and (r.mentor_person_id = my_person_id(x.church_id)
                      or has_ministry_role(x.church_id, pathway_version_ministry(r.pathway_version_id), array['church_admin', 'staff', 'ministry_leader'])))))
$$;
grant execute on function can_see_enrollment(uuid) to authenticated;

drop policy journey_read on enrollments;
create policy journey_read on enrollments for select to authenticated
  using (church_id in (select my_church_ids()) and can_see_enrollment(id));
-- 0002's involved_read is already per journey (the person, their mentor, the journey's ministry roles) and stays.

-- ── 2. Suspended churches are read-only ────────────────────────────────────────────────────────────────────────
create or replace function refuse_when_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if auth.uid() is null then return new; end if;          -- MissionForm's own work (sync, restore)
  c := (to_jsonb(new) ->> case when tg_table_name = 'churches' then 'id' else 'church_id' end)::uuid;
  if exists (select 1 from churches where id = c and status = 'suspended') then
    raise exception 'this church is suspended: MissionForm is read-only until it is restored' using errcode = '42501';
  end if;
  return new;
end $$;

-- Every table that belongs to a church, now and later (tests/db/suspension.test.js fails if a new table misses it).
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables tb
             on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
            where c.table_schema = 'public' and c.column_name = 'church_id' and c.table_name <> 'audit_log'
  loop
    execute format('create trigger %I before insert or update on %I for each row execute function refuse_when_suspended()', t || '_suspended', t);
  end loop;
end $$;
create trigger churches_suspended before update on churches for each row execute function refuse_when_suspended();

-- ── 3. Terminated means no access through any door ───────────────────────────────────────────────────────────
-- my_church_ids() already left terminated churches out, but role checks (has_role, has_ministry_role, named
-- approvers) and "my own" rules go through my_person_id(), which didn't look at the church's status: a former admin
-- could still read documents through the editor policies. A terminated church now has no "me" in it at all, so every
-- one of those checks fails closed at once.
create or replace function my_person_id(c uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select p.id from people p join churches ch on ch.id = p.church_id and ch.status <> 'terminated'
   where p.church_id = c and p.user_id = auth.uid() and p.archived_at is null
$$;
