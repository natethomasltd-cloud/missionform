-- 0025 Connecting a church to Planning Center (MF-019/MF-020, MF-D-36).
-- The OAuth callback runs as the signed-in admin, like every request. This one function is the only way a
-- connection and its encrypted tokens are written: it checks the person is a church admin (second factor
-- included, through has_role), keeps one Planning Center organization to one church, and never lets a
-- signed-in person read the tokens back. integration_secrets stays without policies or grants.
-- Numbered 0025 because 0024 is taken by the least-privilege review (MF-D-35).

create or replace function connect_planning_center(
  p_church uuid, p_org_id text, p_org_name text, p_scopes text[],
  p_access_expires_at timestamptz, p_refresh_valid_until timestamptz,
  p_token_ciphertext bytea, p_key_version int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_person uuid := my_person_id(p_church);
  v_existing integration_connections;
  v_id uuid;
begin
  if p_church is null or not has_role(p_church, array['church_admin']) then
    raise exception 'Only a church admin, signed in with a second factor, can connect Planning Center.' using errcode = '42501';
  end if;
  if coalesce(p_org_id, '') = '' or p_token_ciphertext is null or p_key_version is null then
    raise exception 'Planning Center didn''t return a complete connection. Try connecting again.';
  end if;
  if exists (select 1 from integration_connections c
              where c.provider = 'planning_center' and c.external_org_id = p_org_id and c.church_id <> p_church) then
    raise exception 'That Planning Center organization is already connected to another church.';
  end if;

  select * into v_existing from integration_connections c where c.church_id = p_church and c.provider = 'planning_center';
  if found and v_existing.status <> 'revoked' and v_existing.external_org_id <> p_org_id then
    raise exception 'This church is connected to a different Planning Center organization. Disconnect it first.';
  end if;

  insert into integration_connections as c (church_id, provider, external_org_id, external_org_name, scopes,
      access_expires_at, refresh_valid_until, status, connected_by, connected_at, revoked_at)
    values (p_church, 'planning_center', p_org_id, p_org_name, p_scopes,
      p_access_expires_at, p_refresh_valid_until, 'active', v_person, now(), null)
    on conflict (church_id, provider) do update set
      external_org_id = excluded.external_org_id, external_org_name = excluded.external_org_name,
      scopes = excluded.scopes, access_expires_at = excluded.access_expires_at,
      refresh_valid_until = excluded.refresh_valid_until, status = 'active',
      connected_by = excluded.connected_by, connected_at = now(), revoked_at = null
    returning c.id into v_id;

  insert into integration_secrets (connection_id, token_ciphertext, key_version, updated_at)
    values (v_id, p_token_ciphertext, p_key_version, now())
    on conflict (connection_id) do update set
      token_ciphertext = excluded.token_ciphertext, key_version = excluded.key_version, updated_at = now();
  return v_id;
end $$;

revoke all on function connect_planning_center(uuid, text, text, text[], timestamptz, timestamptz, bytea, int) from public, anon;
grant execute on function connect_planning_center(uuid, text, text, text[], timestamptz, timestamptz, bytea, int) to authenticated;
