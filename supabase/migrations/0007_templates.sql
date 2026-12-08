-- 0007 Templates and adoption (MF-012).
-- A master template (church_id null) is MissionForm's starter content for one family: its documents (the lessons,
-- each with a kind such as culture or safeguarding) and its stages. When a church adopts a template version, each
-- document becomes the church's own knowledge record, with a starter revision sent straight to review. It reaches
-- volunteers only when one of the church's named approvers (0006) approves it. Starter is never approved by default.

-- Where an adopted record came from, so it is never adopted twice and later master updates can be offered (MF-030).
alter table knowledge_records
  add column source_template_version_id uuid references template_versions,
  add column source_key text,
  add constraint knowledge_records_source_pair check ((source_template_version_id is null) = (source_key is null));
create unique index knowledge_records_one_per_source on knowledge_records (church_id, source_key) where source_key is not null;

-- The first seed held a placeholder master template with no documents. It was never adopted; remove it so the
-- master templates below are the only ones.
delete from template_versions tv using templates t
 where t.id = tv.template_id and t.church_id is null and not (tv.definition ? 'documents');
delete from templates t where t.church_id is null and not exists (select 1 from template_versions v where v.template_id = t.id);

alter table templates add column title text, add column description text;
alter table templates add constraint templates_master_family unique nulls not distinct (church_id, family);
alter table template_versions add constraint template_versions_definition_shape
  check (jsonb_typeof(definition -> 'documents') = 'array' and jsonb_typeof(definition -> 'stages') = 'array');

create table template_adoptions (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  template_version_id uuid not null references template_versions,
  ministry_id uuid,                                -- where the template's ministry documents live (null for church-wide)
  adopted_by uuid,
  adopted_at timestamptz not null default now(),
  documents_created int not null default 0,
  unique (church_id, template_version_id),
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, adopted_by) references people (church_id, id)
);
alter table template_adoptions enable row level security;
create policy member_read on template_adoptions for select to authenticated using (church_id in (select my_church_ids()));
grant select on template_adoptions to authenticated;   -- written only through adopt_template()
create trigger template_adoptions_audit after insert or update or delete on template_adoptions
  for each row execute function write_audit();

-- Adopt a master template version into a church. Runs with the caller's rights (security invoker), so row-level
-- security and the knowledge workflow trigger apply to every row it writes; only the adoption record itself is
-- written with the definer's rights. Church admins and staff only. Documents the church already has (same key,
-- e.g. a shared foundation adopted through another template) are skipped, never duplicated.
create or replace function adopt_template(p_version uuid, p_church uuid, p_ministry uuid default null) returns int
language plpgsql security invoker set search_path = public as $$
declare
  v record; d jsonb; rec_id uuid; rev_id uuid; made int := 0; me uuid := my_person_id(p_church);
begin
  if not has_role(p_church, array['church_admin', 'staff']) then
    raise exception 'only church admins and staff can adopt a template' using errcode = '42501';
  end if;
  select tv.id, tv.definition, t.family into v from template_versions tv join templates t on t.id = tv.template_id
   where tv.id = p_version and t.church_id is null and tv.published_at is not null;
  if v.id is null then raise exception 'that template version isn''t available'; end if;
  if exists (select 1 from jsonb_array_elements(v.definition -> 'documents') x where x ->> 'scope' = 'ministry') and p_ministry is null then
    raise exception 'choose the ministry this template is for';
  end if;

  for d in select * from jsonb_array_elements(v.definition -> 'documents') loop
    continue when exists (select 1 from knowledge_records where church_id = p_church and source_key = d ->> 'key');
    insert into knowledge_records (church_id, ministry_id, owner_person_id, category, title, review_every, next_review_on,
                                   source_template_version_id, source_key)
    values (p_church, case when d ->> 'scope' = 'ministry' then p_ministry end, me, d ->> 'category', d ->> 'title',
            '1 year', current_date + 365, v.id, d ->> 'key')
    returning id into rec_id;
    insert into knowledge_revisions (church_id, record_id, revision, body, origin, created_by)
    values (p_church, rec_id, 1, d -> 'body', 'starter', me) returning id into rev_id;
    update knowledge_revisions set status = 'in_review' where id = rev_id;
    made := made + 1;
  end loop;

  perform record_adoption(p_church, p_version, p_ministry, me, made);
  return made;
end $$;
grant execute on function adopt_template(uuid, uuid, uuid) to authenticated;

-- The adoption record is written with the definer's rights (members can't insert it directly), but only after
-- adopt_template has checked the caller.
create or replace function record_adoption(p_church uuid, p_version uuid, p_ministry uuid, p_by uuid, p_made int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_role(p_church, array['church_admin', 'staff']) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into template_adoptions (church_id, template_version_id, ministry_id, adopted_by, documents_created)
  values (p_church, p_version, p_ministry, p_by, p_made)
  on conflict (church_id, template_version_id) do update set documents_created = template_adoptions.documents_created + excluded.documents_created;
end $$;
revoke all on function record_adoption(uuid, uuid, uuid, uuid, int) from public;
grant execute on function record_adoption(uuid, uuid, uuid, uuid, int) to authenticated;
