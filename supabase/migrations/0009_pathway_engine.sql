-- 0009 Pathway engine (MF-014).
--
-- A pathway version's definition (JSON) is a list of stages, each a list of activities:
--   { "foundations": ["<foundation pathway_version id>", ...],
--     "stages": [ { "key", "name", "description", "activities": [
--        { "key", "kind", "title", "record": "<knowledge_record id>", "requires": ["<activity key>", ...] } ] } ] }
-- * An activity is available when everything it requires is done. Without "requires", it requires every activity
--   of the previous stage (stages run in order). "requires" may only name activities earlier in the definition, so
--   a published pathway can never contain a cycle.
-- * Shared foundations are pathways of their own (is_foundation). A role pathway names the foundation versions it
--   builds on; enrolling someone also enrolls them in those foundations once, so nobody repeats them for a second team.
-- * Who records what is decided by the activity's kind: volunteers complete their own lessons; only a mentor or
--   leader records a demonstration; only a leader records a leader conversation. Readiness stays a separate,
--   person-made decision (readiness_confirmations); nothing here computes it, and nothing is scored.
-- * Enrollments pin the version a person started (0002); publishing a new version changes nobody's history.
-- The first seeded pathways used an earlier, minimal shape ("knowledge" instead of "record", no titles); the
-- engine reads both, because published versions are frozen.

-- ── Reading a definition ──────────────────────────────────────────────────────
-- One row per activity, in order: stage position, activity position, and what it requires (explicit or implied).
create or replace function pathway_activities(def jsonb)
returns table (stage_pos int, stage_key text, stage_name text, pos int, activity_key text, kind text, title text,
               record_id uuid, requires text[])
language sql immutable as $$
  with s as (
    select (o - 1)::int as stage_pos, st from jsonb_array_elements(coalesce(def -> 'stages', '[]')) with ordinality as x(st, o)
  ), a as (
    select s.stage_pos, s.st ->> 'key' as stage_key, coalesce(s.st ->> 'name', initcap(s.st ->> 'key')) as stage_name,
           (o - 1)::int as pos, act
      from s, jsonb_array_elements(coalesce(s.st -> 'activities', '[]')) with ordinality as y(act, o)
  )
  select a.stage_pos, a.stage_key, a.stage_name, a.pos, a.act ->> 'key', coalesce(a.act ->> 'kind', 'lesson'),
         coalesce(a.act ->> 'title', initcap(replace(a.act ->> 'key', '_', ' '))),
         nullif(coalesce(a.act ->> 'record', a.act ->> 'knowledge'), '')::uuid,
         case when a.act ? 'requires' then array(select jsonb_array_elements_text(a.act -> 'requires'))
              else array(select p.act ->> 'key' from a p where p.stage_pos = a.stage_pos - 1) end
    from a order by a.stage_pos, a.pos
$$;

-- Who may record an activity of this kind: 'self' (the person on the pathway), 'mentor' (their mentor or a
-- leader) or 'leader'. Unknown kinds default to 'self'.
create or replace function activity_recorder(kind text) returns text language sql immutable as $$
  select case
    when kind in ('mentor', 'shadow', 'demonstration', 'experience_with_mentor') then 'mentor'
    when kind in ('convo', 'conversation', 'leader_conversation') then 'leader'
    else 'self' end
$$;

-- ── Visibility of a person's journey ─────────────────────────────────────────
-- A leader who can see someone's role enrollment must also see that person's foundation enrollment.
create or replace function can_see_journey(c uuid, person uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select person = my_person_id(c)
      or has_role(c, array['church_admin', 'staff', 'ministry_leader'])
      or exists (select 1 from enrollments e where e.church_id = c and e.person_id = person
                  and (e.mentor_person_id = my_person_id(c)
                       or has_ministry_role(c, pathway_version_ministry(e.pathway_version_id), array['church_admin', 'staff', 'ministry_leader'])))
$$;
grant execute on function can_see_journey(uuid, uuid) to authenticated;
create policy journey_read on enrollments for select to authenticated
  using (church_id in (select my_church_ids()) and can_see_journey(church_id, person_id));

-- ── What's done ──────────────────────────────────────────────────────────────
-- Latest event per activity; 'reopened' undoes completion (history is kept: it's a new row).
create or replace function enrollment_done(e uuid) returns table (activity_key text, done_at timestamptz, kind text)
language sql stable as $$
  select distinct on (ev.activity_key) ev.activity_key, ev.at, ev.kind
    from activity_events ev where ev.enrollment_id = e
   order by ev.activity_key, ev.at desc, ev.id desc
$$;

-- ── Progress ─────────────────────────────────────────────────────────────────
-- Every activity of an enrollment, foundations first, with done / available / locked. Runs as the caller, so it
-- returns nothing the caller can't see.
create or replace function pathway_progress(p_enrollment uuid)
returns table (source text, source_enrollment uuid, stage_pos int, stage_key text, stage_name text, pos int,
               activity_key text, kind text, title text, record_id uuid, recorder text, state text, done_at timestamptz)
language sql stable as $$
  with me as (
    select e.id, e.person_id, e.church_id, v.definition from enrollments e join pathway_versions v on v.id = e.pathway_version_id
     where e.id = p_enrollment
  ), parts as (
    -- foundation enrollments of the same person for the foundation versions this pathway names
    select 'foundation' as source, f.id as enr, fv.definition, ord::int as ord
      from me, jsonb_array_elements_text(coalesce(me.definition -> 'foundations', '[]')) with ordinality as x(fvid, ord)
      join pathway_versions fv on fv.id = x.fvid::uuid
      join pathways fp on fp.id = fv.pathway_id
      join lateral (select e2.id from enrollments e2 join pathway_versions v2 on v2.id = e2.pathway_version_id
                     where e2.person_id = me.person_id and v2.pathway_id = fp.id order by e2.started_at limit 1) f on true
    union all
    select 'pathway', me.id, me.definition, 1000 from me
  ), acts as (
    select p.source, p.enr, p.ord, a.*, d.done_at, (d.activity_key is not null and d.kind <> 'reopened') as done
      from parts p cross join lateral pathway_activities(p.definition) a
      left join lateral enrollment_done(p.enr) d on d.activity_key = a.activity_key
  )
  select a.source, a.enr, a.stage_pos + a.ord * 100, a.stage_key, a.stage_name, a.pos, a.activity_key, a.kind, a.title, a.record_id,
         activity_recorder(a.kind),
         case when a.done then 'done'
              when (a.source = 'pathway' and exists (select 1 from acts f where f.source = 'foundation' and not f.done))
                or exists (select 1 from unnest(a.requires) r
                            where not exists (select 1 from acts b where b.enr = a.enr and b.activity_key = r and b.done))
              then 'locked' else 'available' end,
         case when a.done then a.done_at end
    from acts a order by a.ord, a.stage_pos, a.pos
$$;
grant execute on function pathway_activities(jsonb), activity_recorder(text), enrollment_done(uuid), pathway_progress(uuid) to authenticated;

-- ── Recording progress: the engine's rules, enforced on every insert ─────────
create or replace function guard_activity_event() returns trigger language plpgsql as $$
declare
  e record; a record; recorder text; me uuid; leader boolean; prog record;
begin
  if auth.uid() is null then return new; end if;   -- seeding and imports
  select en.*, v.definition into e from enrollments en join pathway_versions v on v.id = en.pathway_version_id where en.id = new.enrollment_id;
  if e.id is null then raise exception 'not allowed' using errcode = '42501'; end if;   -- an enrollment you can't see
  select * into a from pathway_activities(e.definition) x where x.activity_key = new.activity_key;
  if a.activity_key is null then raise exception 'that activity isn''t part of this pathway'; end if;
  me := my_person_id(new.church_id);
  leader := has_ministry_role(new.church_id, pathway_version_ministry(e.pathway_version_id), array['church_admin', 'staff', 'ministry_leader']);
  recorder := activity_recorder(a.kind);

  if new.kind = 'reopened' then
    if not leader then raise exception 'only a leader can reopen an activity'; end if;
    return new;
  end if;
  if recorder = 'self' and me <> e.person_id and not leader then
    raise exception 'only the person on this pathway (or a leader) records this activity';
  elsif recorder = 'mentor' and me is distinct from e.mentor_person_id and not leader then
    raise exception 'only their mentor or a leader records this activity';
  elsif recorder = 'leader' and not leader then
    raise exception 'only a leader records this activity';
  end if;
  if recorder in ('mentor', 'leader') and me = e.person_id and not leader then
    raise exception 'you can''t record this for yourself';
  end if;

  select state into prog from pathway_progress(new.enrollment_id) p where p.source = 'pathway' and p.activity_key = new.activity_key;
  if prog.state = 'locked' then raise exception 'that activity isn''t available yet: finish what comes before it'; end if;
  if prog.state = 'done' then raise exception 'that activity is already done'; end if;
  return new;
end $$;
create trigger activity_events_guard before insert on activity_events for each row execute function guard_activity_event();

-- ── Building pathways from adopted templates ────────────────────────────────
-- A draft pathway version from an adopted template: each activity's document becomes the church's own knowledge
-- record (by source key). The church-wide foundations template makes the church's foundation pathway; any other
-- template makes a role pathway that builds on the church's published foundation and leaves out what it covers.
-- Runs as the caller: admins and staff only, through the pathways policies.
create or replace function build_pathway_from_template(p_church uuid, p_template_version uuid, p_role uuid default null, p_name text default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  tv record; foundation_version uuid; covered text[] := '{}'; def jsonb; pw uuid; ver uuid; next_version int;
  missing text;
begin
  select v.id, v.definition, t.family, t.title into tv from template_versions v join templates t on t.id = v.template_id
   where v.id = p_template_version and t.church_id is null;
  if tv.id is null then raise exception 'that template version isn''t available'; end if;
  if not exists (select 1 from template_adoptions where church_id = p_church and template_version_id = tv.id) then
    raise exception 'adopt the % template first', tv.title;
  end if;

  if tv.family <> 'church_wide' then
    if p_role is null then raise exception 'choose the serving role this pathway is for'; end if;
    select v.id, coalesce(array(select a.activity_key from pathway_activities(v.definition) a), '{}') into foundation_version, covered
      from pathway_versions v join pathways p on p.id = v.pathway_id
     where p.church_id = p_church and p.is_foundation and v.status = 'published'
     order by v.published_at desc limit 1;
    if foundation_version is null then raise exception 'publish your church-wide foundations pathway first'; end if;
  end if;

  -- Map every activity's document key to this church's record; refuse if any document wasn't adopted.
  select string_agg(act ->> 'document', ', ') into missing
    from jsonb_array_elements(tv.definition -> 'stages') st, jsonb_array_elements(st -> 'activities') act
   where act ? 'document' and not (act ->> 'key' = any (covered))
     and not exists (select 1 from knowledge_records k where k.church_id = p_church and k.source_key = act ->> 'document');
  if missing is not null then raise exception 'these documents haven''t been adopted: %', missing; end if;

  select jsonb_build_object(
           'foundations', case when foundation_version is null then '[]'::jsonb else jsonb_build_array(foundation_version) end,
           'stages', coalesce(jsonb_agg(st_out order by st_pos), '[]'))
    into def
    from (
      select st_pos, jsonb_build_object('key', st ->> 'key', 'name', st ->> 'name', 'description', st ->> 'description',
               'activities', jsonb_agg(
                  (act - 'document') || case when act ? 'document' then jsonb_build_object('record',
                     (select k.id from knowledge_records k where k.church_id = p_church and k.source_key = act ->> 'document')) else '{}' end
                  order by a_pos)) as st_out
        from jsonb_array_elements(tv.definition -> 'stages') with ordinality as s(st, st_pos),
             jsonb_array_elements(st -> 'activities') with ordinality as x(act, a_pos)
       where not (act ->> 'key' = any (covered))
       group by st_pos, st
    ) stages;

  select id into pw from pathways
   where church_id = p_church and is_foundation = (tv.family = 'church_wide') and serving_role_id is not distinct from p_role and archived_at is null
   limit 1;
  if pw is null then
    insert into pathways (church_id, serving_role_id, is_foundation, name)
    values (p_church, p_role, tv.family = 'church_wide', coalesce(p_name, case when tv.family = 'church_wide' then 'Church-wide foundations' else tv.title end))
    returning id into pw;
  end if;
  select coalesce(max(version), 0) + 1 into next_version from pathway_versions where pathway_id = pw;
  insert into pathway_versions (church_id, pathway_id, version, definition, knowledge_refs)
  values (p_church, pw, next_version, def,
          coalesce(array(select a.record_id from pathway_activities(def) a where a.record_id is not null), '{}'))
  returning id into ver;
  return ver;
end $$;
grant execute on function build_pathway_from_template(uuid, uuid, uuid, text) to authenticated;

-- Publish a draft version after checking it: unique keys, prerequisites that exist earlier in the pathway, documents
-- that belong to this church, foundations that are this church's published foundations.
create or replace function publish_pathway_version(p_version uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare v record; bad text;
begin
  select * into v from pathway_versions where id = p_version;
  if v.id is null then raise exception 'pathway version not found'; end if;
  if v.status <> 'draft' then raise exception 'only a draft can be published'; end if;

  select string_agg(activity_key, ', ') into bad from (
    select activity_key from pathway_activities(v.definition) group by activity_key having count(*) > 1) d;
  if bad is not null then raise exception 'activity keys must be unique: %', bad; end if;

  select string_agg(a.activity_key || ' → ' || r, ', ') into bad
    from pathway_activities(v.definition) a cross join unnest(a.requires) r
   where not exists (select 1 from pathway_activities(v.definition) b
                      where b.activity_key = r and (b.stage_pos < a.stage_pos or (b.stage_pos = a.stage_pos and b.pos < a.pos)));
  if bad is not null then raise exception 'a step can only require steps that come before it: %', bad; end if;

  select string_agg(a.activity_key, ', ') into bad from pathway_activities(v.definition) a
   where a.record_id is not null and not exists (select 1 from knowledge_records k where k.id = a.record_id and k.church_id = v.church_id);
  if bad is not null then raise exception 'these steps point to documents that aren''t this church''s: %', bad; end if;

  select string_agg(f, ', ') into bad from jsonb_array_elements_text(coalesce(v.definition -> 'foundations', '[]')) f
   where not exists (select 1 from pathway_versions fv join pathways fp on fp.id = fv.pathway_id
                      where fv.id = f::uuid and fv.church_id = v.church_id and fp.is_foundation and fv.status = 'published');
  if bad is not null then raise exception 'foundations must be this church''s published foundations'; end if;

  update pathway_versions set status = 'published', published_at = now() where id = p_version;
end $$;
grant execute on function publish_pathway_version(uuid) to authenticated;

-- Enroll a person in a published pathway, and in its foundations if they aren't already on them.
-- The caller must be allowed to enroll in the role pathway (leaders of its ministry); the foundation enrollments
-- that follow are written with the definer's rights.
create or replace function enroll(p_version uuid, p_person uuid, p_mentor uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v record; enr uuid;
begin
  select * into v from pathway_versions where id = p_version;
  if v.status is distinct from 'published' then raise exception 'only a published pathway can be joined'; end if;
  insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id)
  values (v.church_id, p_person, p_version, p_mentor) returning id into enr;   -- RLS decides who may enroll
  perform enroll_foundations(enr);
  return enr;
end $$;

create or replace function enroll_foundations(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; f text;
begin
  select en.*, v.definition into e from enrollments en join pathway_versions v on v.id = en.pathway_version_id where en.id = p_enrollment;
  if not has_ministry_role(e.church_id, pathway_version_ministry(e.pathway_version_id), array['church_admin', 'staff', 'ministry_leader']) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  for f in select jsonb_array_elements_text(coalesce(e.definition -> 'foundations', '[]')) loop
    insert into enrollments (church_id, person_id, pathway_version_id)
    select e.church_id, e.person_id, f::uuid
     where not exists (select 1 from enrollments x join pathway_versions xv on xv.id = x.pathway_version_id
                        where x.person_id = e.person_id
                          and xv.pathway_id = (select pathway_id from pathway_versions where id = f::uuid));
  end loop;
end $$;
revoke all on function enroll_foundations(uuid) from public;
grant execute on function enroll(uuid, uuid, uuid), enroll_foundations(uuid) to authenticated;
