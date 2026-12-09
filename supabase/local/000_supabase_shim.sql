-- LOCAL ONLY. Recreates the small part of Supabase that the migrations rely on, so the same
-- migrations and policy tests run against plain Postgres. Never applied to a Supabase project:
-- Supabase already provides these roles, the auth schema and auth.uid().

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;

create schema if not exists auth;
create extension if not exists pgcrypto;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  aud text default 'authenticated',
  role text default 'authenticated',
  email_confirmed_at timestamptz default now(),
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

-- Authentication assurance level, as Supabase puts it in the JWT ("aal1" password, "aal2" MFA verified).
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase grants everything in "public" to anon, authenticated and service_role by default. Reproduce that here,
-- so local and CI runs see the same privileges the hosted database does (0024 revokes them and grants exactly
-- what MissionForm intends; tests/db/privileges.test.js proves it).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
