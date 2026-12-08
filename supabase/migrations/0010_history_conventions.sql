-- MissionForm 0010 — history conventions (MF-005).
-- 1. Nothing user-facing is hard-deleted: people, structure, knowledge, pathways and progress are archived or revoked.
-- 2. Every insert, update, archive and revoke on a tenant table writes an audit row with the actor and church.
-- 3. The audit log itself is append-only.
-- The one way rows leave the database is erasing a whole church on termination (MF-035), which must say so first:
--   set local missionform.erasing_church = '<church id>'; delete from churches where id = '<church id>';

-- ── Audit: name archive, restore and revoke, not just "update" ────────────────
create or replace function write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; act text := lower(tg_op); o jsonb; n jsonb; j jsonb;
begin
  r := coalesce(new, old);
  j := to_jsonb(r);  -- external_ids has no id of its own; its row is the local row it maps
  if tg_op = 'DELETE' and current_setting('missionform.erasing_church', true) = j->>'church_id' then return null; end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old); n := to_jsonb(new);
    if (o ? 'archived_at') and (o->>'archived_at') is null and (n->>'archived_at') is not null then act := 'archive';
    elsif (o ? 'archived_at') and (o->>'archived_at') is not null and (n->>'archived_at') is null then act := 'restore';
    elsif (o ? 'revoked_at') and (o->>'revoked_at') is null and (n->>'revoked_at') is not null then act := 'revoke';
    end if;
  end if;
  insert into audit_log (church_id, actor, table_name, row_id, action)
  values ((j->>'church_id')::uuid, auth.uid(), tg_table_name, coalesce(j->>'id', j->>'local_id')::uuid, act);
  return null;
end $$;

-- Churches have no church_id column; their own changes (name, colours, mission) are audited against themselves.
create or replace function write_church_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then  -- erasing a church removes its log with it (MF-035)
    delete from audit_log where church_id = old.id;
    return null;
  end if;
  insert into audit_log (church_id, actor, table_name, row_id, action) values (new.id, auth.uid(), 'churches', new.id, lower(tg_op));
  return null;
end $$;
create trigger churches_audit after insert or update or delete on churches for each row execute function write_church_audit();

-- Tenant tables that weren't audited yet. Master templates (church_id null) are product content and are audited too.
create trigger external_ids_audit after insert or update or delete on external_ids for each row execute function write_audit();
create trigger sync_runs_audit after insert or update or delete on sync_runs for each row execute function write_audit();
create trigger templates_audit after insert or update or delete on templates for each row execute function write_audit();

-- ── No hard deletes ──────────────────────────────────────────────────────────
-- Structure used to allow admin deletes; archive (archived_at) and revoke (revoked_at) replace them.
do $$
declare t text;
begin
  foreach t in array array['campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships'] loop
    execute format('drop policy admin_delete on %I', t);
    execute format('revoke delete on %I from authenticated', t);
  end loop;
end $$;

-- Belt and braces: even a privileged connection can't delete user-facing history, except while erasing that whole church.
create or replace function refuse_hard_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.church_id is not null and current_setting('missionform.erasing_church', true) = old.church_id::text then
    return old;
  end if;
  raise exception '% rows are never deleted. Archive or revoke instead.', tg_table_name using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships',
                           'knowledge_records', 'knowledge_revisions', 'knowledge_approvers', 'template_adoptions',
                           'pathways', 'pathway_versions', 'enrollments', 'activity_events', 'readiness_confirmations',
                           'integration_connections', 'external_ids', 'audit_log'] loop
    execute format('create trigger %I before delete on %I for each row execute function refuse_hard_delete()', t || '_no_delete', t);
  end loop;
end $$;

-- Append-only tables (activity, readiness) refuse every update and delete, except erasing their whole church.
create or replace function forbid_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('missionform.erasing_church', true) = old.church_id::text then return old; end if;
  raise exception '% rows are immutable', tg_table_name;
end $$;

-- A church can only be deleted while its erasure is declared.
create or replace function refuse_church_delete() returns trigger language plpgsql as $$
begin
  if current_setting('missionform.erasing_church', true) = old.id::text then return old; end if;
  raise exception 'Churches are erased only on termination (MF-035), and the erase has to be declared first' using errcode = '42501';
end $$;
create trigger churches_no_delete before delete on churches for each row execute function refuse_church_delete();

-- The audit log is append-only.
create or replace function refuse_audit_change() returns trigger
language plpgsql as $$
begin
  raise exception 'The audit log is append-only' using errcode = '42501';
end $$;
create trigger audit_log_append_only before update on audit_log for each row execute function refuse_audit_change();
