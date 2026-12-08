-- 0004 Second factor for church admins and staff (MF-004).
-- An admin or staff membership grants its powers only in a session that passed a second factor
-- (Supabase sets aal = 'aal2'). Without it, the person keeps what any member has: they can read their
-- church, but they can't change it. Enforced here so no screen can forget it.

create or replace function session_mfa_verified() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;
grant execute on function session_mfa_verified() to authenticated;

create or replace function has_role(c uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from church_memberships m
    where m.church_id = c and m.person_id = my_person_id(c) and m.revoked_at is null
      and m.ministry_id is null and m.role = any (roles)
      and (m.role not in ('church_admin', 'staff') or session_mfa_verified()))
$$;

create or replace function has_ministry_role(c uuid, ministry uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from church_memberships m
    where m.church_id = c and m.person_id = my_person_id(c) and m.revoked_at is null
      and (m.ministry_id is null or m.ministry_id = ministry) and m.role = any (roles)
      and (m.role not in ('church_admin', 'staff') or session_mfa_verified()))
$$;

-- Does this person need a second factor anywhere? The app uses it to send them to set one up.
create or replace function needs_second_factor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from people p join church_memberships m on m.person_id = p.id and m.revoked_at is null
    where p.user_id = auth.uid() and p.archived_at is null and m.role in ('church_admin', 'staff'))
$$;
grant execute on function needs_second_factor() to authenticated;
