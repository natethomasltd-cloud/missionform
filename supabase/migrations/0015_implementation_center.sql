-- MissionForm 0015 — implementation center (MF-018).
-- A church admin sets the church up without engineering: name, mission, logo and colours, structure, people and
-- roles, templates, pathways. Launching ("live") happens only through launch_church(), which refuses until the
-- checklist is complete, including the approvals a church must record before volunteers see its content.

-- ── Logo: private to the church, stored with it ──────────────────────────────
-- Raster images only (SVG can carry script). Small enough to live in the database; members read it through
-- the app, which checks membership like every other query.
create table church_logos (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null unique,
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  bytes bytea not null check (octet_length(bytes) between 1 and 524288),
  uploaded_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  unique (church_id, id),
  foreign key (church_id) references churches on delete cascade,
  foreign key (church_id, uploaded_by) references people (church_id, id)
);
alter table church_logos enable row level security;
create policy member_read on church_logos for select to authenticated using (church_id in (select my_church_ids()));
create policy admin_insert on church_logos for insert to authenticated with check (has_role(church_id, array['church_admin']) and uploaded_by = my_person_id(church_id));
create policy admin_update on church_logos for update to authenticated using (has_role(church_id, array['church_admin']))
  with check (has_role(church_id, array['church_admin']) and uploaded_by = my_person_id(church_id));
grant select, insert, update on church_logos to authenticated;
create trigger church_logos_audit after insert or update or delete on church_logos for each row execute function write_audit();

-- ── The launch checklist ─────────────────────────────────────────────────────
-- What a church needs before volunteers use it. Runs as the caller (admins see every row it reads).
create or replace function launch_checklist(c uuid)
returns table (pos int, item text, done boolean, detail text)
language sql stable set search_path = public as $$
  with
  ch as (select * from churches where id = c),
  used_categories as (select distinct category from knowledge_records where church_id = c and archived_at is null),
  missing_approvers as (
    select string_agg(u.category, ', ' order by u.category) as list from used_categories u
     where u.category <> 'reference' and not exists (select 1 from knowledge_approvers a where a.church_id = c and a.category = u.category and a.revoked_at is null)),
  taught as (   -- documents that published pathways teach
    select distinct unnest(v.knowledge_refs) as record_id from pathway_versions v join pathways p on p.id = v.pathway_id
     where v.church_id = c and v.status = 'published' and p.archived_at is null),
  unapproved as (
    select count(*)::int as n, string_agg(k.title, ', ' order by k.title) as list from taught t join knowledge_records k on k.id = t.record_id
     where not exists (select 1 from current_knowledge ck where ck.record_id = t.record_id))
  select * from (values
    (1, 'Name and colours', (select coalesce(branding ->> 'primary', '') <> '' from ch), 'Your church’s name and main colour, which replaces MissionForm orange.'),
    (2, 'Mission', (select coalesce(mission ->> 'mission', '') <> '' from ch), 'One sentence volunteers will see.'),
    (3, 'A campus', exists (select 1 from campuses where church_id = c and archived_at is null), 'Where you meet.'),
    (4, 'A ministry with a team and a serving role', exists (select 1 from serving_roles r join teams t on t.id = r.team_id
        where r.church_id = c and r.archived_at is null and t.archived_at is null), 'Somewhere for people to serve.'),
    (5, 'A ministry leader', exists (select 1 from church_memberships where church_id = c and role = 'ministry_leader' and revoked_at is null),
        'Someone to invite people and have the readiness conversations.'),
    (6, 'Named approvers', (select list is null from missing_approvers),
        coalesce('Nobody is named yet to approve: ' || (select list from missing_approvers) || '.', 'Someone is named for every kind of document you use.')),
    (7, 'Church-wide foundations published', exists (select 1 from pathway_versions v join pathways p on p.id = v.pathway_id
        where v.church_id = c and p.is_foundation and v.status = 'published'), 'What everyone learns first.'),
    (8, 'A role pathway published', exists (select 1 from pathway_versions v join pathways p on p.id = v.pathway_id
        where v.church_id = c and not p.is_foundation and v.status = 'published' and p.archived_at is null), 'At least one way to start serving.'),
    (9, 'Every lesson approved', (select n = 0 from unapproved) and exists (select 1 from taught),
        coalesce('Waiting for your approvers: ' || (select list from unapproved) || '.', 'Every document your pathways teach has your church’s approval.'))
  ) as x(pos, item, done, detail)
$$;
grant execute on function launch_checklist(uuid) to authenticated;

-- Launch: admins with a second factor, only while setting up, only with a complete checklist.
create or replace function launch_church(c uuid) returns void
language plpgsql security definer set search_path = public as $$
declare open_items text;
begin
  if not has_role(c, array['church_admin']) then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select status from churches where id = c) <> 'implementing' then raise exception 'this church isn''t in setup'; end if;
  select string_agg(item, ', ' order by pos) into open_items from launch_checklist(c) where not done;
  if open_items is not null then raise exception 'launch is waiting on: %', open_items; end if;
  update churches set status = 'live' where id = c;
end $$;
revoke all on function launch_church(uuid) from public;
grant execute on function launch_church(uuid) to authenticated;
