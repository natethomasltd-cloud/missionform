-- 0033 An invitation makes someone part of the church (MF-D-44).
-- Being "part of a church" in MissionForm means holding a role there (my_church_ids, 0001). An invitation created
-- an enrollment but no role, so the person signed in to "You aren't part of a church yet" and never saw the
-- invitation. Now inviting someone gives them the volunteer role if they hold no role in that church yet.
-- It only ever adds the volunteer role, only for the person on an enrollment the caller leads.

create or replace function ensure_volunteer(p_enrollment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e enrollments;
begin
  select * into e from enrollments where id = p_enrollment;
  if e.id is null or not has_ministry_role(e.church_id, pathway_version_ministry(e.pathway_version_id), array['church_admin', 'staff', 'ministry_leader']) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from church_memberships where church_id = e.church_id and person_id = e.person_id and revoked_at is null) then
    insert into church_memberships (church_id, person_id, role) values (e.church_id, e.person_id, 'volunteer');
  end if;
end $$;
revoke all on function ensure_volunteer(uuid) from public, anon;
grant execute on function ensure_volunteer(uuid) to authenticated;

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
  perform ensure_volunteer(enr);
  return enr;
end $$;

-- People already invited before this, with no role, become volunteers now.
insert into church_memberships (church_id, person_id, role)
select distinct e.church_id, e.person_id, 'volunteer' from enrollments e
 where not exists (select 1 from church_memberships m where m.church_id = e.church_id and m.person_id = e.person_id and m.revoked_at is null);
