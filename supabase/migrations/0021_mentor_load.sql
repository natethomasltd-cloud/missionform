-- MissionForm 0021 — how many people each mentor is walking with now, so a leader inviting someone can spread the
-- load (founder request, 8 Dec 2026). Counts across every ministry, because a mentor's time isn't split by ministry:
-- enrollments they mentor that haven't been answered no, haven't been stepped back from, and haven't reached "ready".
-- Only a count comes back, and only to admins, staff and ministry leaders of that church.
create or replace function mentor_load(p_church uuid) returns table (person_id uuid, walking_with int)
language sql stable security definer set search_path = public as $$
  select e.mentor_person_id, count(*)::int
    from enrollments e
   where e.church_id = p_church and e.mentor_person_id is not null
     and (has_role(p_church, array['church_admin', 'staff'])
          or exists (select 1 from church_memberships cm where cm.church_id = p_church and cm.person_id = my_person_id(p_church)
                       and cm.role = 'ministry_leader' and cm.revoked_at is null))
     and coalesce((select r.response from enrollment_responses r where r.enrollment_id = e.id order by r.at desc, r.id desc limit 1), 'waiting')
         not in ('declined', 'stepped_back')
     and not exists (select 1 from readiness_confirmations rc where rc.enrollment_id = e.id and rc.decision = 'ready')
   group by e.mentor_person_id
$$;
revoke execute on function mentor_load(uuid) from public;
grant execute on function mentor_load(uuid) to authenticated;
