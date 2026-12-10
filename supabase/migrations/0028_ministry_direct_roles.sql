-- 0028 A ministry can hold roles directly (MF-D-39).
-- Teams are optional: Production may split into Online, In the Room and Creative, while a Café ministry is just
-- its roles. Rather than make serving_roles.team_id optional (every pathway, journey and policy hangs off a role's
-- team), a ministry's direct roles live on one hidden team flagged `direct`, named after the ministry and kept in
-- step with it. Screens never show that team: its roles appear straight under the ministry.

alter table teams add column direct boolean not null default false;
create unique index teams_one_direct on teams (church_id, ministry_id) where direct and archived_at is null;

-- The ministry's direct-roles team, made on first use. Church admins only.
create or replace function ministry_direct_team(p_church uuid, p_ministry uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; v_name text;
begin
  if not has_role(p_church, array['church_admin']) then
    raise exception 'Only a church admin, signed in with a second factor, can change setup.' using errcode = '42501';
  end if;
  select name into v_name from ministries where id = p_ministry and church_id = p_church and archived_at is null;
  if v_name is null then raise exception 'That ministry isn’t in this church.'; end if;
  select id into v from teams where church_id = p_church and ministry_id = p_ministry and direct and archived_at is null;
  if v is null then
    insert into teams (church_id, ministry_id, name, direct) values (p_church, p_ministry, v_name, true) returning id into v;
  end if;
  return v;
end $$;
revoke all on function ministry_direct_team(uuid, uuid) from public, anon;
grant execute on function ministry_direct_team(uuid, uuid) to authenticated;

-- The hidden team carries its ministry's name, so anything that does show a team name still reads right.
create or replace function sync_direct_team_name() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update teams set name = new.name where ministry_id = new.id and direct;
  end if;
  return new;
end $$;
create trigger ministries_direct_team_name after update of name on ministries for each row execute function sync_direct_team_name();

-- A direct team is never renamed, moved or flagged by hand.
create or replace function guard_direct_team() returns trigger language plpgsql as $$
begin
  if old.direct is distinct from new.direct then raise exception 'A team can’t switch between direct and named.'; end if;
  if old.direct and (new.ministry_id is distinct from old.ministry_id) then raise exception 'A ministry’s own roles stay with it.'; end if;
  return new;
end $$;
create trigger teams_guard_direct before update on teams for each row execute function guard_direct_team();

-- Leaders read "Safety Team · Security", not "Safety Team · Safety Team · Security".
create or replace function pathways_queue(p_church uuid)
returns table (serving_id uuid, person_id uuid, person_name text, serving_role_id uuid, role_name text, team_name text, ministry_id uuid, since timestamptz)
language sql stable security invoker set search_path = public as $$
  select s.id, s.person_id, p.display_name, s.serving_role_id, r.name, case when t.direct then m.name else t.name end, t.ministry_id, s.started_at
    from servings s
    join people p on p.id = s.person_id
    join serving_roles r on r.id = s.serving_role_id
    join teams t on t.id = r.team_id
    join ministries m on m.id = t.ministry_id
   where s.church_id = p_church and s.ended_at is null
     and not exists (select 1 from enrollments e where e.church_id = s.church_id and e.person_id = s.person_id
                      and e.closed_at is null and enrollment_role(e.id) = s.serving_role_id)
     and not exists (select 1 from pathway_queue_decisions d where d.serving_id = s.id)
   order by 6, 5, 3
$$;
