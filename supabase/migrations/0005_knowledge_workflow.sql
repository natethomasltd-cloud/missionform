-- 0005 Knowledge approval workflow (MF-010).
-- A revision moves draft → in_review → approved (or rejected, or withdrawn back to draft). Its words can change
-- only while it is a draft. Approval names the signed-in person. What volunteers see is the newest approved
-- revision whose effective date has arrived; history stays readable. Archived records disappear for members.

alter table knowledge_revisions
  add column submitted_by uuid,
  add column submitted_at timestamptz,
  add column rejected_by uuid,
  add column rejected_at timestamptz,
  add column decision_note text,
  add constraint knowledge_revisions_submitted_by_fk foreign key (church_id, submitted_by) references people (church_id, id),
  add constraint knowledge_revisions_rejected_by_fk foreign key (church_id, rejected_by) references people (church_id, id),
  add constraint knowledge_revisions_rejected_named check (status <> 'rejected' or (rejected_by is not null and rejected_at is not null));

create or replace function guard_knowledge_revision() returns trigger language plpgsql as $$
declare me uuid := my_person_id(new.church_id);
declare signed_in boolean := auth.uid() is not null;
begin
  if tg_op = 'INSERT' then
    -- Signed-in people always start with a draft. Only seeding and imports (no signed-in user) insert decided rows.
    if signed_in and new.status <> 'draft' then raise exception 'a new revision starts as a draft'; end if;
    return new;
  end if;

  -- Identity of a revision never changes.
  if new.record_id is distinct from old.record_id or new.revision is distinct from old.revision
     or new.church_id is distinct from old.church_id or new.origin is distinct from old.origin then
    raise exception 'a revision''s record, number and origin can''t change';
  end if;
  -- Words change only in a draft.
  if old.status <> 'draft' and (new.body is distinct from old.body or new.effective_on is distinct from old.effective_on) then
    raise exception 'approved knowledge revisions are immutable; only a draft can be edited';
  end if;

  if new.status is distinct from old.status then
    case old.status || '>' || new.status
      when 'draft>in_review' then
        if signed_in then new.submitted_by := me; end if;
        new.submitted_at := now();
      when 'in_review>draft' then
        new.submitted_by := null; new.submitted_at := null;
      when 'in_review>approved' then
        if signed_in and new.approved_by is distinct from me then raise exception 'the approver must be the signed-in person'; end if;
        new.approved_at := coalesce(new.approved_at, now());
        new.effective_on := coalesce(new.effective_on, current_date);
      when 'in_review>rejected' then
        if signed_in then new.rejected_by := me; end if;
        new.rejected_at := now();
      when 'approved>superseded' then
        null;
      else
        raise exception 'a revision can''t go from % to %', old.status, new.status;
    end case;
  elsif old.status in ('approved', 'superseded', 'rejected')
        and (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at
             or new.rejected_by is distinct from old.rejected_by or new.decision_note is distinct from old.decision_note) then
    raise exception 'a decided revision is immutable';
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    update knowledge_revisions set status = 'superseded'
      where record_id = new.record_id and status = 'approved' and id <> new.id;
    -- The review clock restarts from the new revision's effective date.
    update knowledge_records set next_review_on = new.effective_on + review_every
      where id = new.record_id and review_every is not null;
  end if;
  return new;
end $$;

-- Only one revision of a record may be in progress at a time.
create unique index knowledge_one_open_revision on knowledge_revisions (record_id) where status in ('draft', 'in_review');

-- Members: records that aren't archived; editors see archived ones too.
drop policy member_read on knowledge_records;
create policy member_read on knowledge_records for select to authenticated
  using (church_id in (select my_church_ids()) and archived_at is null);
create policy editor_read on knowledge_records for select to authenticated
  using (has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']));

-- Members: approved and superseded revisions (the history), of records they can see.
drop policy member_read_approved on knowledge_revisions;
create policy member_read_decided on knowledge_revisions for select to authenticated
  using (status in ('approved', 'superseded') and exists (select 1 from knowledge_records k where k.id = knowledge_revisions.record_id));

-- What volunteers read: the newest approved-or-superseded revision already in effect, per record.
-- security_invoker: the view runs with the caller's rights, so the policies above still decide.
create view current_knowledge with (security_invoker = true) as
  select distinct on (r.record_id) r.record_id, r.id as revision_id, r.church_id, r.revision, r.body, r.effective_on, r.approved_at
  from knowledge_revisions r
  where r.status in ('approved', 'superseded') and r.effective_on <= current_date
  order by r.record_id, r.revision desc;
grant select on current_knowledge to authenticated;

-- Records due for review, for their owners and editors.
create view knowledge_due_for_review with (security_invoker = true) as
  select k.id as record_id, k.church_id, k.title, k.owner_person_id, k.next_review_on
  from knowledge_records k
  where k.archived_at is null and k.next_review_on is not null and k.next_review_on <= current_date + 14;
grant select on knowledge_due_for_review to authenticated;
