-- MissionForm 0011 — pathway studio (MF-015).
-- Editing happens on a draft version; published versions stay frozen (0002). A published change reaches people who
-- start after it. An admin may choose to move everyone on an older version to a newer one: that move is a new,
-- append-only row (enrollment_moves), so the enrollment itself and everything already recorded never change (MF-D-19).

-- ── Moves ───────────────────────────────────────────────────────────────────
create table enrollment_moves (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  from_version_id uuid not null,
  to_version_id uuid not null,
  moved_by uuid not null,
  moved_at timestamptz not null default now(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, from_version_id) references pathway_versions (church_id, id),
  foreign key (church_id, to_version_id) references pathway_versions (church_id, id),
  foreign key (church_id, moved_by) references people (church_id, id)
);
create index enrollment_moves_enrollment on enrollment_moves (enrollment_id, moved_at);

-- The version an enrollment follows now: the latest move, or the version it started on.
create or replace function enrollment_version(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select m.to_version_id from enrollment_moves m where m.enrollment_id = e order by m.moved_at desc, m.id desc limit 1),
                  (select pathway_version_id from enrollments where id = e))
$$;
grant execute on function enrollment_version(uuid) to authenticated;

alter table enrollment_moves enable row level security;
create policy involved_read on enrollment_moves for select to authenticated
  using (exists (select 1 from enrollments e where e.id = enrollment_moves.enrollment_id));
create policy builder_insert on enrollment_moves for insert to authenticated
  with check (has_role(church_id, array['church_admin', 'staff']) and moved_by = my_person_id(church_id));
grant select, insert on enrollment_moves to authenticated;
create trigger enrollment_moves_audit after insert or update or delete on enrollment_moves for each row execute function write_audit();
create trigger enrollment_moves_immutable before update or delete on enrollment_moves for each row execute function forbid_change();

-- A move must stay inside one pathway and land on a published version.
create or replace function guard_enrollment_move() returns trigger language plpgsql set search_path = public as $$
declare f record; t record;
begin
  select * into f from pathway_versions where id = new.from_version_id;
  select * into t from pathway_versions where id = new.to_version_id;
  if f.pathway_id is distinct from t.pathway_id then raise exception 'people can only move to another version of the same pathway'; end if;
  if t.status <> 'published' then raise exception 'people can only move to a published version'; end if;
  if enrollment_version(new.enrollment_id) is distinct from new.from_version_id then raise exception 'that person isn''t on that version'; end if;
  return new;
end $$;
create trigger enrollment_move_guard before insert on enrollment_moves for each row execute function guard_enrollment_move();

-- Move everyone currently on one version to another. Returns how many people moved.
create or replace function move_everyone(p_from uuid, p_to uuid) returns int
language plpgsql security invoker set search_path = public as $$
declare n int; c uuid;
begin
  select church_id into c from pathway_versions where id = p_to;
  insert into enrollment_moves (church_id, enrollment_id, from_version_id, to_version_id, moved_by)
  select e.church_id, e.id, p_from, p_to, my_person_id(e.church_id)
    from enrollments e where e.church_id = c and enrollment_version(e.id) = p_from;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function move_everyone(uuid, uuid) to authenticated;

-- ── Progress and recording follow the current version ───────────────────────
create or replace function pathway_progress(p_enrollment uuid)
returns table (source text, source_enrollment uuid, stage_pos int, stage_key text, stage_name text, pos int,
               activity_key text, kind text, title text, record_id uuid, recorder text, state text, done_at timestamptz)
language sql stable as $$
  with me as (
    select e.id, e.person_id, e.church_id, v.definition from enrollments e join pathway_versions v on v.id = enrollment_version(e.id)
     where e.id = p_enrollment
  ), parts as (
    -- the person's own foundation enrollment for each foundation this pathway names, on the version it follows now
    select 'foundation' as source, f.id as enr, (select v3.definition from pathway_versions v3 where v3.id = enrollment_version(f.id)) as definition, ord::int as ord
      from me, jsonb_array_elements_text(coalesce(me.definition -> 'foundations', '[]')) with ordinality as x(fvid, ord)
      join pathway_versions fv on fv.id = x.fvid::uuid
      join lateral (select e2.id from enrollments e2 join pathway_versions v2 on v2.id = e2.pathway_version_id
                     where e2.person_id = me.person_id and v2.pathway_id = fv.pathway_id order by e2.started_at limit 1) f on true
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

create or replace function guard_activity_event() returns trigger language plpgsql as $$
declare
  e record; a record; recorder text; me uuid; leader boolean; prog record;
begin
  if auth.uid() is null then return new; end if;   -- seeding and imports
  select en.*, v.definition into e from enrollments en join pathway_versions v on v.id = enrollment_version(en.id) where en.id = new.enrollment_id;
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

-- ── Editing drafts ──────────────────────────────────────────────────────────
-- The draft to edit: the open draft if there is one, otherwise a new draft copied from the latest version.
create or replace function pathway_draft(p_pathway uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare d uuid; latest record;
begin
  select id into d from pathway_versions where pathway_id = p_pathway and status = 'draft' order by version desc limit 1;
  if d is not null then return d; end if;
  select * into latest from pathway_versions where pathway_id = p_pathway order by version desc limit 1;
  if latest.id is null then raise exception 'pathway not found'; end if;
  insert into pathway_versions (church_id, pathway_id, version, definition, knowledge_refs)
  values (latest.church_id, p_pathway, latest.version + 1, latest.definition, latest.knowledge_refs)
  returning id into d;
  return d;
end $$;

-- Save a draft's definition. Checks the shape here; publish_pathway_version checks the rest.
create or replace function save_pathway_draft(p_version uuid, p_definition jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare v record; bad text;
begin
  select * into v from pathway_versions where id = p_version;
  if v.id is null then raise exception 'pathway version not found'; end if;
  if v.status <> 'draft' then raise exception 'only a draft can be edited; start a new version'; end if;
  if jsonb_typeof(p_definition -> 'stages') is distinct from 'array' then raise exception 'a pathway needs its stages'; end if;
  select string_agg(coalesce(a.title, '?'), ', ') into bad from pathway_activities(p_definition) a
   where coalesce(a.activity_key, '') !~ '^[a-z0-9_]{1,60}$' or length(trim(coalesce(a.title, ''))) = 0;
  if bad is not null then raise exception 'every step needs a title: %', bad; end if;
  update pathway_versions set definition = p_definition,
         knowledge_refs = coalesce(array(select a.record_id from pathway_activities(p_definition) a where a.record_id is not null), '{}')
   where id = p_version;   -- builders only, through the pathway_versions policies
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;

-- A new role pathway for another role, starting as a draft copy of this one.
create or replace function duplicate_pathway(p_pathway uuid, p_role uuid, p_name text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare src record; latest record; pw uuid; ver uuid;
begin
  select * into src from pathways where id = p_pathway;
  if src.id is null then raise exception 'pathway not found'; end if;
  if src.is_foundation then raise exception 'the church-wide foundations can''t be copied; every role pathway already builds on them'; end if;
  if p_role is null then raise exception 'choose the serving role this pathway is for'; end if;
  if exists (select 1 from pathways where church_id = src.church_id and serving_role_id = p_role and archived_at is null) then
    raise exception 'that role already has a pathway';
  end if;
  select * into latest from pathway_versions where pathway_id = p_pathway order by version desc limit 1;
  insert into pathways (church_id, serving_role_id, is_foundation, name) values (src.church_id, p_role, false, coalesce(nullif(trim(p_name), ''), src.name || ' (copy)'))
  returning id into pw;
  insert into pathway_versions (church_id, pathway_id, version, definition, knowledge_refs)
  values (src.church_id, pw, 1, latest.definition, latest.knowledge_refs) returning id into ver;
  return pw;
end $$;

-- What a volunteer will see before they start: foundations first and open, the rest waiting. No enrollment needed.
create or replace function pathway_preview(p_version uuid)
returns table (source text, stage_pos int, stage_key text, stage_name text, pos int, activity_key text, kind text, title text,
               record_id uuid, recorder text, state text)
language sql stable as $$
  with v as (select definition from pathway_versions where id = p_version),
  parts as (
    select 'foundation' as source, fv.definition, ord::int as ord
      from v, jsonb_array_elements_text(coalesce(v.definition -> 'foundations', '[]')) with ordinality as x(fvid, ord)
      join pathway_versions fv on fv.id = x.fvid::uuid
    union all select 'pathway', v.definition, 1000 from v
  )
  select p.source, a.stage_pos + p.ord * 100, a.stage_key, a.stage_name, a.pos, a.activity_key, a.kind, a.title, a.record_id,
         activity_recorder(a.kind),
         case when p.ord = (select min(ord) from parts) and a.stage_pos = 0 and (a.requires = '{}' or a.requires is null) then 'available' else 'locked' end
    from parts p cross join lateral pathway_activities(p.definition) a
   order by p.ord, a.stage_pos, a.pos
$$;

-- People can only join a pathway that isn't archived.
create or replace function enroll(p_version uuid, p_person uuid, p_mentor uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v record; enr uuid;
begin
  select pv.*, p.archived_at as pathway_archived into v from pathway_versions pv join pathways p on p.id = pv.pathway_id where pv.id = p_version;
  if v.status is distinct from 'published' then raise exception 'only a published pathway can be joined'; end if;
  if v.pathway_archived is not null then raise exception 'that pathway is archived'; end if;
  insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id)
  values (v.church_id, p_person, p_version, p_mentor) returning id into enr;   -- RLS decides who may enroll
  perform enroll_foundations(enr);
  return enr;
end $$;

grant execute on function pathway_draft(uuid), save_pathway_draft(uuid, jsonb), duplicate_pathway(uuid, uuid, text),
  pathway_preview(uuid) to authenticated;
