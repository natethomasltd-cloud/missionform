-- 0002 Knowledge (the approved foundation), templates, pathways and the history people build on them.
-- JSON holds content and pathway definitions; approvals, enrollments and readiness are relational and append-only.
-- Nothing here stores or computes a score. Readiness is a person's decision.

create table knowledge_records (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  ministry_id uuid,
  owner_person_id uuid,
  category text not null check (category in ('belief', 'culture', 'operational', 'safeguarding', 'emergency', 'reference')),
  title text not null,
  review_every interval,
  next_review_on date,
  archived_at timestamptz,
  unique (church_id, id),
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, owner_person_id) references people (church_id, id)
);

create table knowledge_revisions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  record_id uuid not null,
  revision int not null check (revision > 0),
  body jsonb not null,                             -- structured content, links, file and video references
  origin text not null check (origin in ('authored', 'starter', 'imported', 'ai_draft')),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'superseded', 'rejected')),
  effective_on date,
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (record_id, revision),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, record_id) references knowledge_records (church_id, id),
  foreign key (church_id, approved_by) references people (church_id, id),
  check (status <> 'approved' or (approved_by is not null and approved_at is not null))
);

-- Gated categories need a named approver; content is never published by the system on its own.
create or replace function guard_knowledge_revision() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.status in ('approved', 'superseded') then
    if new.body is distinct from old.body or new.record_id is distinct from old.record_id
       or new.revision is distinct from old.revision or new.approved_by is distinct from old.approved_by
       or not (new.status = old.status or (old.status = 'approved' and new.status = 'superseded')) then
      raise exception 'approved knowledge revisions are immutable; create a new revision';
    end if;
  end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
    if new.approved_by is distinct from my_person_id(new.church_id) and auth.uid() is not null then
      raise exception 'the approver must be the signed-in person';
    end if;
    -- The newly approved revision supersedes the previous approved one.
    update knowledge_revisions set status = 'superseded'
      where record_id = new.record_id and status = 'approved' and id <> new.id;
  end if;
  return new;
end $$;
create trigger knowledge_revision_guard before insert or update on knowledge_revisions
  for each row execute function guard_knowledge_revision();
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% rows are immutable', tg_table_name; end $$;
create trigger knowledge_revision_no_delete before delete on knowledge_revisions
  for each row when (old.status in ('approved', 'superseded')) execute function forbid_change();

-- Templates: church_id null = a MissionForm master template, read-only to churches.
create table templates (
  id uuid primary key default gen_random_uuid(),
  church_id uuid references churches on delete cascade,
  family text not null check (family in ('church_wide', 'first_impressions', 'next_gen', 'production', 'worship',
                                         'discipleship_connections', 'leadership', 'custom')),
  source_template_id uuid references templates,    -- copied from a master; drives controlled update adoption
  name text not null,
  archived_at timestamptz
);
create table template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references templates on delete cascade,
  version int not null check (version > 0),
  definition jsonb not null,                       -- stages, lessons, scenarios, experiences, mentor activities, readiness
  content_status text not null default 'starter' check (content_status in ('starter', 'approved')),
  published_at timestamptz,
  unique (template_id, version)
);

create table pathways (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  serving_role_id uuid,                            -- null for a shared foundation
  is_foundation boolean not null default false,
  name text not null,
  archived_at timestamptz,
  unique (church_id, id),
  foreign key (church_id, serving_role_id) references serving_roles (church_id, id),
  check (is_foundation or serving_role_id is not null)
);
create table pathway_versions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  pathway_id uuid not null,
  version int not null check (version > 0),
  definition jsonb not null,                       -- stages, activities, prerequisites, conditions, foundation refs
  knowledge_refs uuid[] not null default '{}',     -- knowledge records this version teaches (impact analysis)
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  unique (pathway_id, version),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, pathway_id) references pathways (church_id, id)
);
-- A published version is frozen: people are enrolled on it.
create or replace function guard_pathway_version() returns trigger language plpgsql as $$
begin
  if old.status in ('published', 'archived') and (new.definition is distinct from old.definition
     or new.knowledge_refs is distinct from old.knowledge_refs or new.version is distinct from old.version) then
    raise exception 'published pathway versions are frozen; create a new version';
  end if;
  return new;
end $$;
create trigger pathway_version_guard before update on pathway_versions for each row execute function guard_pathway_version();

create table enrollments (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  person_id uuid not null,
  pathway_version_id uuid not null,               -- pinned: later edits never rewrite this person's history
  mentor_person_id uuid,
  started_at timestamptz not null default now(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, pathway_version_id) references pathway_versions (church_id, id),
  foreign key (church_id, mentor_person_id) references people (church_id, id)
);

create table activity_events (                     -- append-only
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  activity_key text not null,                      -- key inside the pinned definition
  kind text not null check (kind in ('completed', 'acknowledged', 'demonstrated', 'conversation', 'reopened')),
  recorded_by uuid not null,
  knowledge_revision_id uuid,                      -- the exact revision acknowledged
  note text,
  at timestamptz not null default now(),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, recorded_by) references people (church_id, id),
  foreign key (church_id, knowledge_revision_id) references knowledge_revisions (church_id, id)
);

create table readiness_confirmations (             -- append-only; a person decides
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  enrollment_id uuid not null,
  confirmed_by uuid not null,
  decision text not null check (decision in ('ready', 'not_yet', 'withdrawn')),
  note text,
  at timestamptz not null default now(),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, enrollment_id) references enrollments (church_id, id),
  foreign key (church_id, confirmed_by) references people (church_id, id)
);
create trigger activity_events_immutable before update or delete on activity_events
  for each row execute function forbid_change();
create trigger readiness_immutable before update or delete on readiness_confirmations
  for each row execute function forbid_change();

-- ── Row-level security ───────────────────────────────────────────────────────
-- Knowledge: members read approved revisions; editors (admin, staff, ministry leaders) read drafts and write.
alter table knowledge_records enable row level security;
create policy member_read on knowledge_records for select to authenticated using (church_id in (select my_church_ids()));
create policy editor_write on knowledge_records for insert to authenticated
  with check (has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']));
create policy editor_update on knowledge_records for update to authenticated
  using (has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']))
  with check (has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']));
grant select, insert, update on knowledge_records to authenticated;

alter table knowledge_revisions enable row level security;
create policy member_read_approved on knowledge_revisions for select to authenticated
  using (church_id in (select my_church_ids()) and status = 'approved');
create policy editor_read on knowledge_revisions for select to authenticated
  using (exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id
    and has_ministry_role(k.church_id, k.ministry_id, array['church_admin', 'staff', 'ministry_leader'])));
create policy editor_insert on knowledge_revisions for insert to authenticated
  with check (exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id and k.church_id = knowledge_revisions.church_id
    and has_ministry_role(k.church_id, k.ministry_id, array['church_admin', 'staff', 'ministry_leader'])));
create policy editor_update on knowledge_revisions for update to authenticated
  using (exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id
    and has_ministry_role(k.church_id, k.ministry_id, array['church_admin', 'staff', 'ministry_leader'])))
  with check (church_id in (select my_church_ids()));
grant select, insert, update on knowledge_revisions to authenticated;

alter table templates enable row level security;
create policy template_read on templates for select to authenticated using (church_id is null or church_id in (select my_church_ids()));
create policy template_write on templates for insert to authenticated with check (church_id is not null and has_role(church_id, array['church_admin', 'staff']));
create policy template_update on templates for update to authenticated
  using (church_id is not null and has_role(church_id, array['church_admin', 'staff']))
  with check (church_id is not null and has_role(church_id, array['church_admin', 'staff']));
grant select, insert, update on templates to authenticated;

alter table template_versions enable row level security;
create policy version_read on template_versions for select to authenticated
  using (exists (select 1 from templates t where t.id = template_versions.template_id and (t.church_id is null or t.church_id in (select my_church_ids()))));
create policy version_write on template_versions for insert to authenticated
  with check (exists (select 1 from templates t where t.id = template_versions.template_id and t.church_id is not null and has_role(t.church_id, array['church_admin', 'staff'])));
grant select, insert on template_versions to authenticated;

do $$
declare t text;
begin
  foreach t in array array['pathways', 'pathway_versions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy member_read on %I for select to authenticated using (church_id in (select my_church_ids()))', t);
    execute format('create policy builder_insert on %I for insert to authenticated with check (has_role(church_id, array[''church_admin'', ''staff'']))', t);
    execute format('create policy builder_update on %I for update to authenticated using (has_role(church_id, array[''church_admin'', ''staff''])) with check (has_role(church_id, array[''church_admin'', ''staff'']))', t);
    execute format('grant select, insert, update on %I to authenticated', t);
  end loop;
end $$;

-- The ministry a pathway version belongs to (through its serving role and team); null for shared foundations.
create or replace function pathway_version_ministry(pv uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.ministry_id from pathway_versions v
  join pathways p on p.id = v.pathway_id
  left join serving_roles r on r.id = p.serving_role_id
  left join teams t on t.id = r.team_id
  where v.id = pv
$$;
create or replace function enrollment_ministry(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select pathway_version_ministry(pathway_version_id) from enrollments where id = e
$$;
grant execute on function pathway_version_ministry(uuid), enrollment_ministry(uuid) to authenticated;

-- Enrollments: the person, their mentor and leaders see them; leaders enroll.
alter table enrollments enable row level security;
create policy involved_read on enrollments for select to authenticated using (church_id in (select my_church_ids()) and (
  person_id = my_person_id(church_id) or mentor_person_id = my_person_id(church_id)
  or has_ministry_role(church_id, pathway_version_ministry(pathway_version_id), array['church_admin', 'staff', 'ministry_leader'])));
create policy leader_insert on enrollments for insert to authenticated
  with check (has_ministry_role(church_id, pathway_version_ministry(pathway_version_id), array['church_admin', 'staff', 'ministry_leader']));
create policy leader_update on enrollments for update to authenticated
  using (has_ministry_role(church_id, pathway_version_ministry(pathway_version_id), array['church_admin', 'staff', 'ministry_leader']))
  with check (has_ministry_role(church_id, pathway_version_ministry(pathway_version_id), array['church_admin', 'staff', 'ministry_leader']));
grant select, insert, update (mentor_person_id) on enrollments to authenticated;

-- Activity: anyone who can see the enrollment reads it; you record only as yourself.
alter table activity_events enable row level security;
create policy involved_read on activity_events for select to authenticated
  using (exists (select 1 from enrollments e where e.id = activity_events.enrollment_id));
create policy self_insert on activity_events for insert to authenticated
  with check (recorded_by = my_person_id(church_id) and exists (select 1 from enrollments e
    where e.id = activity_events.enrollment_id and e.church_id = activity_events.church_id));
grant select, insert on activity_events to authenticated;

-- Readiness: leaders decide, as themselves.
alter table readiness_confirmations enable row level security;
create policy involved_read on readiness_confirmations for select to authenticated
  using (exists (select 1 from enrollments e where e.id = readiness_confirmations.enrollment_id));
create policy leader_insert on readiness_confirmations for insert to authenticated
  with check (confirmed_by = my_person_id(church_id)
    and has_ministry_role(church_id, enrollment_ministry(enrollment_id), array['church_admin', 'staff', 'ministry_leader'])
    and exists (select 1 from enrollments e where e.id = readiness_confirmations.enrollment_id and e.church_id = readiness_confirmations.church_id));
grant select, insert on readiness_confirmations to authenticated;

do $$
declare t text;
begin
  foreach t in array array['knowledge_records', 'knowledge_revisions', 'pathways', 'pathway_versions', 'enrollments',
                           'activity_events', 'readiness_confirmations'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function write_audit()', t || '_audit', t);
  end loop;
end $$;
