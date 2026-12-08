-- 0006 Named approvers per category (founder decision F-07, 2026-12-08; MF-012).
-- Each church names who may approve each kind of knowledge (belief, culture, operational, safeguarding,
-- emergency, reference), church-wide or for one ministry. Only a named approver can approve a revision of that
-- kind, and it is recorded in their name. Sending a revision back is the approver's decision too; the author can
-- still withdraw their own revision to draft. Nobody approves anything until the church has named someone for it.
-- Being an editor is not enough; being an approver is enough to read and decide revisions in review.

create table knowledge_approvers (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  category text not null check (category in ('belief', 'culture', 'operational', 'safeguarding', 'emergency', 'reference')),
  person_id uuid not null,
  ministry_id uuid,                                -- null = this category across the whole church
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (church_id, person_id) references people (church_id, id),
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, granted_by) references people (church_id, id)
);
create unique index knowledge_approvers_one_active on knowledge_approvers (church_id, category, person_id, coalesce(ministry_id, '00000000-0000-0000-0000-000000000000'::uuid)) where revoked_at is null;

-- Is the signed-in person a named approver for this kind of document in this ministry?
create or replace function is_named_approver(c uuid, cat text, ministry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from knowledge_approvers a
    where a.church_id = c and a.category = cat and a.revoked_at is null
      and a.person_id = my_person_id(c)
      and (a.ministry_id is null or a.ministry_id = ministry))
$$;
grant execute on function is_named_approver(uuid, text, uuid) to authenticated;

-- The approval rule, added to the workflow trigger from 0005.
create or replace function guard_knowledge_approver() returns trigger language plpgsql as $$
declare k record;
begin
  if new.status in ('approved', 'rejected') and old.status = 'in_review' and auth.uid() is not null then
    select category, ministry_id into k from knowledge_records where id = new.record_id;
    if not is_named_approver(new.church_id, k.category, k.ministry_id) then
      raise exception 'only a named approver for % can % this', k.category, case new.status when 'approved' then 'approve' else 'send back' end;
    end if;
  end if;
  return new;
end $$;
create trigger knowledge_revision_approver before update on knowledge_revisions
  for each row execute function guard_knowledge_approver();

-- Approvers can read and decide revisions in review, even if they don't edit that ministry's knowledge.
create policy approver_read on knowledge_revisions for select to authenticated
  using (exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id
    and is_named_approver(k.church_id, k.category, k.ministry_id)));
create policy approver_update on knowledge_revisions for update to authenticated
  using (status = 'in_review' and exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id
    and is_named_approver(k.church_id, k.category, k.ministry_id)))
  with check (church_id in (select my_church_ids()));
create policy approver_read_records on knowledge_records for select to authenticated
  using (is_named_approver(church_id, category, ministry_id));

-- Who approves what is visible to the church's members; only church admins (with the second factor) change it.
alter table knowledge_approvers enable row level security;
create policy member_read on knowledge_approvers for select to authenticated using (church_id in (select my_church_ids()));
create policy admin_insert on knowledge_approvers for insert to authenticated with check (has_role(church_id, array['church_admin']));
create policy admin_update on knowledge_approvers for update to authenticated
  using (has_role(church_id, array['church_admin'])) with check (has_role(church_id, array['church_admin']));
grant select, insert, update (revoked_at) on knowledge_approvers to authenticated;
create trigger knowledge_approvers_audit after insert or update or delete on knowledge_approvers
  for each row execute function write_audit();
