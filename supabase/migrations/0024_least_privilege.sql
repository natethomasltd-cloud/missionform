-- MissionForm 0024 — least privilege (independent security review, 9 Dec 2026; MF-D-35).
--
-- Findings reproduced and fixed here:
-- 1. Broad default privileges. On Supabase, every table and function in "public" is granted to anon and
--    authenticated by default. Column-level limits (only the mentor on enrollments; only name, branding, mission
--    and note readers on churches) were void, because the table-level UPDATE was there too: through Supabase's
--    REST API a church admin could set their own church's status (undoing a suspension) and a leader could move a
--    journey to another person. Every function was executable by anon, an unauthenticated oracle on any guessed id.
--    Now: everything is revoked from public, anon and authenticated; authenticated gets back exactly the
--    privileges the migrations intended (generated from a clean build without Supabase's defaults); anon gets
--    nothing; and future objects in "public" start with no privileges for anyone but their owner.
-- 2. The app connected as the table owner and only SET ROLE to authenticated, so RESET ROLE (reachable only with
--    direct SQL, not through the app) returned owner rights. The app now logs in as mf_app: no privileges of its
--    own, owns nothing, not a superuser, no BYPASSRLS, NOINHERIT; it can only SET ROLE authenticated. Forcing
--    row-level security on tables is deliberately not used: it would bind the owner's own security-definer
--    functions, and a superuser bypasses it anyway; keeping the app off the owner role is what closes the gap.
-- 3. "No signed-in user" was read as trusted system work in several triggers. System work is now recognised by
--    the connection itself (no SET ROLE in effect, and not the app's login), so a request that somehow carries no
--    user is treated as untrusted, never as MissionForm.
-- 4. Erasing a church deleted its audit history at once, with no waiting period and no record of the erasure.
--    Erasure now requires the church to have been terminated for at least the retention period (30 days, MF-035),
--    only MissionForm's own connections can declare it, and a permanent erasure record (no personal data) is kept.

-- ── 1. Privileges: revoke the broad defaults, re-grant exactly what is intended ─────────────────────────────────
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
-- Postgres lets everyone execute new functions unless the global default says otherwise (per-schema defaults can
-- only add): turn that off for functions this role creates from now on.
alter default privileges revoke execute on functions from public;

-- Tables and columns signed-in people may use (row-level security then decides which rows).
grant insert, select on activity_events to authenticated;
grant select on audit_log to authenticated;
grant insert, select, update on campuses to authenticated;
grant insert, select, update on church_logos to authenticated;
grant insert, select, update on church_memberships to authenticated;
grant select on churches to authenticated;
grant select on current_knowledge to authenticated;
grant insert, select on enrollment_moves to authenticated;
grant insert, select on enrollment_responses to authenticated;
grant insert, select on enrollments to authenticated;
grant select on external_ids to authenticated;
grant select on integration_connections to authenticated;
grant insert, select on journey_notes to authenticated;
grant insert, select on knowledge_approvers to authenticated;
grant select on knowledge_due_for_review to authenticated;
grant insert, select, update on knowledge_records to authenticated;
grant insert, select, update on knowledge_revisions to authenticated;
grant insert, select, update on ministries to authenticated;
grant insert, select, update on pathway_includes to authenticated;
grant insert, select, update on pathway_versions to authenticated;
grant insert, select, update on pathways to authenticated;
grant insert, select, update on people to authenticated;
grant insert, select on procedure_updates to authenticated;
grant insert, select on readiness_confirmations to authenticated;
grant insert, select on reflections to authenticated;
grant insert, select on safeguarding_records to authenticated;
grant insert, select, update on serving_roles to authenticated;
grant insert, select on shadow_plans to authenticated;
grant select on sync_runs to authenticated;
grant insert, select, update on teams to authenticated;
grant select on template_adoptions to authenticated;
grant insert, select on template_versions to authenticated;
grant insert, select, update on templates to authenticated;
grant insert, select on update_acknowledgments to authenticated;
grant update (branding, mission, name, note_readers) on churches to authenticated;
grant update (mentor_person_id) on enrollments to authenticated;
grant update (revoked_at, status) on integration_connections to authenticated;
grant update (revoked_at) on knowledge_approvers to authenticated;

-- Functions signed-in people may call (policies and the app use these; trigger functions need no grant).
grant execute on function activity_recorder(text) to authenticated;
grant execute on function adopt_template(uuid,uuid,uuid) to authenticated;
grant execute on function apply_pathway_include(uuid) to authenticated;
grant execute on function approve_all(uuid,boolean,boolean,boolean) to authenticated;
grant execute on function armor(bytea) to authenticated;
grant execute on function armor(bytea,text[],text[]) to authenticated;
grant execute on function build_pathway_from_template(uuid,uuid,uuid,text) to authenticated;
grant execute on function can_read_note(journey_notes) to authenticated;
grant execute on function can_see_enrollment(uuid) to authenticated;
grant execute on function can_see_journey(uuid,uuid) to authenticated;
grant execute on function can_see_safeguarding(uuid,uuid) to authenticated;
grant execute on function crypt(text,text) to authenticated;
grant execute on function dearmor(text) to authenticated;
grant execute on function decrypt(bytea,bytea,text) to authenticated;
grant execute on function decrypt_iv(bytea,bytea,bytea,text) to authenticated;
grant execute on function definition_teaches(jsonb,uuid) to authenticated;
grant execute on function digest(bytea,text) to authenticated;
grant execute on function digest(text,text) to authenticated;
grant execute on function duplicate_pathway(uuid,uuid,text) to authenticated;
grant execute on function encrypt(bytea,bytea,text) to authenticated;
grant execute on function encrypt_iv(bytea,bytea,bytea,text) to authenticated;
grant execute on function enroll(uuid,uuid,uuid) to authenticated;
grant execute on function enroll_foundations(uuid) to authenticated;
grant execute on function enrollment_answer(uuid) to authenticated;
grant execute on function enrollment_done(uuid) to authenticated;
grant execute on function enrollment_ministry(uuid) to authenticated;
grant execute on function enrollment_needs_safeguarding(uuid) to authenticated;
grant execute on function enrollment_role(uuid) to authenticated;
grant execute on function enrollment_roles(uuid) to authenticated;
grant execute on function enrollment_version(uuid) to authenticated;
grant execute on function gen_random_bytes(integer) to authenticated;
grant execute on function gen_salt(text) to authenticated;
grant execute on function gen_salt(text,integer) to authenticated;
grant execute on function has_blanks(jsonb) to authenticated;
grant execute on function has_ministry_role(uuid,uuid,text[]) to authenticated;
grant execute on function has_role(uuid,text[]) to authenticated;
grant execute on function hmac(bytea,bytea,text) to authenticated;
grant execute on function hmac(text,text,text) to authenticated;
grant execute on function include_in_draft(uuid) to authenticated;
grant execute on function include_rule_pathways(uuid) to authenticated;
grant execute on function is_named_approver(uuid,text,uuid) to authenticated;
grant execute on function knowledge_impact(uuid) to authenticated;
grant execute on function launch_checklist(uuid) to authenticated;
grant execute on function launch_church(uuid) to authenticated;
grant execute on function mentor_load(uuid) to authenticated;
grant execute on function move_everyone(uuid,uuid) to authenticated;
grant execute on function my_church_ids() to authenticated;
grant execute on function my_person_id(uuid) to authenticated;
grant execute on function needs_second_factor() to authenticated;
grant execute on function pathway_activities(jsonb) to authenticated;
grant execute on function pathway_draft(uuid) to authenticated;
grant execute on function pathway_preview(uuid) to authenticated;
grant execute on function pathway_progress(uuid) to authenticated;
grant execute on function pathway_version_ministry(uuid) to authenticated;
grant execute on function pgp_armor_headers(text) to authenticated;
grant execute on function pgp_key_id(bytea) to authenticated;
grant execute on function pgp_pub_decrypt(bytea,bytea) to authenticated;
grant execute on function pgp_pub_decrypt(bytea,bytea,text) to authenticated;
grant execute on function pgp_pub_decrypt(bytea,bytea,text,text) to authenticated;
grant execute on function pgp_pub_decrypt_bytea(bytea,bytea) to authenticated;
grant execute on function pgp_pub_decrypt_bytea(bytea,bytea,text) to authenticated;
grant execute on function pgp_pub_decrypt_bytea(bytea,bytea,text,text) to authenticated;
grant execute on function pgp_pub_encrypt(text,bytea) to authenticated;
grant execute on function pgp_pub_encrypt(text,bytea,text) to authenticated;
grant execute on function pgp_pub_encrypt_bytea(bytea,bytea) to authenticated;
grant execute on function pgp_pub_encrypt_bytea(bytea,bytea,text) to authenticated;
grant execute on function pgp_sym_decrypt(bytea,text) to authenticated;
grant execute on function pgp_sym_decrypt(bytea,text,text) to authenticated;
grant execute on function pgp_sym_decrypt_bytea(bytea,text) to authenticated;
grant execute on function pgp_sym_decrypt_bytea(bytea,text,text) to authenticated;
grant execute on function pgp_sym_encrypt(text,text) to authenticated;
grant execute on function pgp_sym_encrypt(text,text,text) to authenticated;
grant execute on function pgp_sym_encrypt_bytea(bytea,text) to authenticated;
grant execute on function pgp_sym_encrypt_bytea(bytea,text,text) to authenticated;
grant execute on function public.gen_random_uuid() to authenticated;
grant execute on function publish_pathway_version(uuid) to authenticated;
grant execute on function record_adoption(uuid,uuid,uuid,uuid,integer) to authenticated;
grant execute on function requested_sunday(uuid) to authenticated;
grant execute on function safeguarding_status(uuid,uuid) to authenticated;
grant execute on function save_pathway_draft(uuid,jsonb) to authenticated;
grant execute on function serves_in(uuid,uuid) to authenticated;
grant execute on function session_mfa_verified() to authenticated;

-- ── 2. The app's own login: mf_app, no privileges of its own ──────────────────────────────────────────────────
-- It can only become "authenticated" (SET ROLE, done by withUser for every request). RESET ROLE returns it to a
-- role that can read and change nothing. Its password is set outside migrations (scripts/deploy-db.mjs from the
-- MF_APP_DB_PASSWORD secret; locally by scripts/db-reset.sh), never stored in the repository.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'mf_app') then
    create role mf_app nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
end $$;
grant authenticated to mf_app;
grant usage on schema public to mf_app;

-- ── 3. Who is MissionForm itself ──────────────────────────────────────────────────────────────────────────────
-- System work (migrations, seeding, imports, sync, erasure) runs on MissionForm's own connections without SET ROLE.
-- A request (the app as mf_app, or Supabase's API) always runs as anon or authenticated. Inside security-definer
-- functions current_user changes, but the session's role setting and login do not, so this holds there too.
create or replace function is_system() returns boolean language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('role', true), ''), 'none') = 'none'
     and session_user not in ('mf_app', 'authenticator', 'anon', 'authenticated')
$$;
grant execute on function is_system() to authenticated;

-- Every change to a church's data either is system work or carries a signed-in user. Several older guards read
-- "no user" as "seeding or import"; this makes that reading true by refusing the third case before any guard runs.
create or replace function require_identity() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_system() and auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
do $$
declare t text;
begin
  for t in select distinct c.table_name from information_schema.columns c join information_schema.tables tb
             on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
            where c.table_schema = 'public' and c.column_name = 'church_id' and c.table_name <> 'audit_log'
  loop
    execute format('create trigger %I before insert or update or delete on %I for each row execute function require_identity()', t || '_identity', t);
  end loop;
end $$;
create trigger churches_identity before insert or update or delete on churches for each row execute function require_identity();

-- The suspension guard (0023) recognised system work by "no user"; it now uses is_system().
create or replace function refuse_when_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if is_system() then return new; end if;
  c := (to_jsonb(new) ->> case when tg_table_name = 'churches' then 'id' else 'church_id' end)::uuid;
  if exists (select 1 from churches where id = c and status = 'suspended') then
    raise exception 'this church is suspended: MissionForm is read-only until it is restored' using errcode = '42501';
  end if;
  return new;
end $$;

-- ── 4. Erasure: only after the retention period, only by MissionForm, and always recorded ─────────────────────
alter table churches add column terminated_at timestamptz;
update churches set terminated_at = now() where status = 'terminated' and terminated_at is null;
create or replace function track_termination() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'terminated' and old.status is distinct from 'terminated' then new.terminated_at := now();
  elsif new.status <> 'terminated' then new.terminated_at := null;
  end if;
  return new;
end $$;
create trigger churches_termination before update of status on churches for each row execute function track_termination();

-- MF-035: a terminated church's data, its audit history included, is kept for the retention period so a dispute,
-- a public-records request or a mistaken termination can still be answered; then it can be erased.
create or replace function erasure_retention() returns interval language sql immutable as $$ select interval '30 days' $$;

-- What was erased, when, and by whom: no personal data, kept permanently. Only MissionForm's own connections
-- can read it (row-level security with no policies, and no grants).
create table church_erasures (
  id uuid primary key default gen_random_uuid(),
  erased_church_id uuid not null,
  church_slug text not null,
  terminated_at timestamptz not null,
  erased_at timestamptz not null default clock_timestamp(),
  erased_by text not null default session_user,
  audit_rows_erased int not null
);
alter table church_erasures enable row level security;
create trigger church_erasures_append_only before update or delete on church_erasures for each row execute function refuse_audit_change();

create or replace function refuse_church_delete() returns trigger language plpgsql set search_path = public as $$
begin
  if not is_system() or current_setting('missionform.erasing_church', true) is distinct from old.id::text then
    raise exception 'Churches are erased only on termination (MF-035), by MissionForm, and the erase has to be declared first' using errcode = '42501';
  end if;
  if old.status <> 'terminated' or old.terminated_at is null then
    raise exception 'only a terminated church can be erased' using errcode = '42501';
  end if;
  if old.terminated_at > now() - erasure_retention() then
    raise exception 'this church was terminated on %; its records are kept until %', old.terminated_at::date, (old.terminated_at + erasure_retention())::date using errcode = '42501';
  end if;
  return old;
end $$;

create or replace function write_church_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if tg_op = 'DELETE' then  -- erasure after the retention period (MF-035): keep a record of it, then remove the log
    select count(*) into n from audit_log where church_id = old.id;
    insert into church_erasures (erased_church_id, church_slug, terminated_at, audit_rows_erased) values (old.id, old.slug, old.terminated_at, n);
    delete from audit_log where church_id = old.id;
    return null;
  end if;
  insert into audit_log (church_id, actor, table_name, row_id, action) values (new.id, auth.uid(), 'churches', new.id, lower(tg_op));
  return null;
end $$;

-- Final sweep: nothing in this migration (or before it) is executable by anon or everyone.
revoke all on all functions in schema public from public, anon;
