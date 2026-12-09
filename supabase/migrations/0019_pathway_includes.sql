-- MissionForm 0019 — documents included in pathways automatically (founder request, 8 Dec 2026; MF-D-30).
-- A builder marks a document "include in every pathway" (the church-wide foundations, which every role pathway
-- builds on) or "include in every <ministry> pathway", at a stage. The rule adds it to every matching pathway now
-- and to every pathway built later. Published versions never change: a pathway gets a new version and people already
-- on it stay where they are until a builder moves everyone. Removing a rule stops future additions only.

create table pathway_includes (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references churches on delete cascade,
  record_id uuid not null,
  ministry_id uuid,                  -- null: the church-wide foundations
  stage_key text not null check (stage_key ~ '^[a-z0-9_]{1,40}$'),
  added_by uuid not null,
  added_at timestamptz not null default clock_timestamp(),
  removed_by uuid,
  removed_at timestamptz,
  unique (church_id, id),
  foreign key (church_id, record_id) references knowledge_records (church_id, id),
  foreign key (church_id, ministry_id) references ministries (church_id, id),
  foreign key (church_id, added_by) references people (church_id, id),
  foreign key (church_id, removed_by) references people (church_id, id),
  check ((removed_at is null) = (removed_by is null))
);
create unique index pathway_includes_one_active on pathway_includes (record_id, ministry_id) nulls not distinct where removed_at is null;

create or replace function guard_pathway_include() returns trigger
language plpgsql set search_path = public as $$
declare k record;
begin
  if tg_op = 'INSERT' then
    select ministry_id, archived_at into k from knowledge_records where id = new.record_id;
    if k.archived_at is not null then raise exception 'that document is archived'; end if;
    if k.ministry_id is not null and new.ministry_id is distinct from k.ministry_id then
      raise exception 'a ministry''s document can only be included in that ministry''s pathways';
    end if;
    if new.removed_at is not null then raise exception 'a new rule starts active'; end if;
    if auth.uid() is not null then new.added_by := my_person_id(new.church_id); end if;
    return new;
  end if;
  -- An update can only remove an active rule, once. Everything else is history.
  if old.removed_at is not null then raise exception 'a removed rule can''t change'; end if;
  if (to_jsonb(new) - 'removed_at' - 'removed_by') is distinct from (to_jsonb(old) - 'removed_at' - 'removed_by') then
    raise exception 'a rule can''t be edited; remove it and add a new one';
  end if;
  if auth.uid() is not null then new.removed_by := my_person_id(new.church_id); end if;
  new.removed_at := coalesce(new.removed_at, clock_timestamp());
  return new;
end $$;
create trigger pathway_includes_guard before insert or update on pathway_includes for each row execute function guard_pathway_include();
create trigger pathway_includes_no_delete before delete on pathway_includes for each row execute function refuse_hard_delete();
create trigger pathway_includes_audit after insert or update or delete on pathway_includes for each row execute function write_audit();

alter table pathway_includes enable row level security;
create policy editor_read on pathway_includes for select to authenticated
  using (has_ministry_role(church_id, ministry_id, array['church_admin', 'staff', 'ministry_leader']));
create policy builder_insert on pathway_includes for insert to authenticated
  with check (has_role(church_id, array['church_admin', 'staff']) and added_by = my_person_id(church_id));
create policy builder_update on pathway_includes for update to authenticated
  using (has_role(church_id, array['church_admin', 'staff'])) with check (has_role(church_id, array['church_admin', 'staff']));
grant select, insert, update on pathway_includes to authenticated;

-- Does a pathway definition teach a document, itself or through the foundations it builds on?
create or replace function definition_teaches(def jsonb, p_record uuid) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from pathway_activities(def) a where a.record_id = p_record)
      or exists (select 1 from jsonb_array_elements_text(coalesce(def -> 'foundations', '[]')) f
                   join pathway_versions fv on fv.id = f::uuid
                  cross join lateral pathway_activities(fv.definition) a where a.record_id = p_record)
$$;

-- The pathways a rule reaches: the foundations for a church-wide rule, every role pathway of the ministry otherwise.
create or replace function include_rule_pathways(p_rule uuid) returns setof pathways
language sql stable security invoker set search_path = public as $$
  select p.* from pathway_includes i
    join pathways p on p.church_id = i.church_id and p.archived_at is null
    left join serving_roles r on r.id = p.serving_role_id
    left join teams t on t.id = r.team_id
   where i.id = p_rule
     and ((i.ministry_id is null and p.is_foundation) or (i.ministry_id is not null and not p.is_foundation and t.ministry_id = i.ministry_id))
   order by p.name
$$;

-- Add every active rule that applies to this pathway to one of its drafts. Each document goes into the rule's stage,
-- after the stage's last lesson (before mentor and serving steps); a pathway without that stage takes it in its first
-- stage with lessons. Returns how many were added.
create or replace function include_in_draft(p_version uuid) returns int
language plpgsql security invoker set search_path = public as $$
declare
  v record; def jsonb; rule record; added int := 0; idx int; acts jsonb; last_lesson int; k text;
begin
  select pv.*, p.is_foundation, t.ministry_id into v
    from pathway_versions pv join pathways p on p.id = pv.pathway_id
    left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id
   where pv.id = p_version;
  if v.id is null then raise exception 'pathway version not found'; end if;
  if v.status <> 'draft' then raise exception 'only a draft can be changed; start a new version'; end if;
  if not v.is_foundation and v.ministry_id is null then return 0; end if;
  def := v.definition;

  for rule in
    select i.record_id, i.stage_key, k2.title from pathway_includes i join knowledge_records k2 on k2.id = i.record_id
     where i.church_id = v.church_id and i.removed_at is null and k2.archived_at is null
       and i.ministry_id is not distinct from (case when v.is_foundation then null else v.ministry_id end)
     order by i.added_at
  loop
    continue when definition_teaches(def, rule.record_id);
    select (o - 1)::int into idx from jsonb_array_elements(coalesce(def -> 'stages', '[]')) with ordinality x(st, o)
     where st ->> 'key' = rule.stage_key limit 1;
    if idx is null then
      select (o - 1)::int into idx from jsonb_array_elements(coalesce(def -> 'stages', '[]')) with ordinality x(st, o)
       where exists (select 1 from jsonb_array_elements(coalesce(st -> 'activities', '[]')) a where coalesce(a ->> 'kind', 'lesson') = 'lesson')
       order by o limit 1;
    end if;
    idx := coalesce(idx, 0);
    if jsonb_array_length(coalesce(def -> 'stages', '[]')) = 0 then
      def := jsonb_set(def, '{stages}', jsonb_build_array(jsonb_build_object('key', rule.stage_key, 'name', initcap(replace(rule.stage_key, '_', ' ')), 'activities', '[]'::jsonb)));
    end if;
    k := 'inc_' || substr(md5(rule.record_id::text), 1, 10);
    acts := coalesce(def -> 'stages' -> idx -> 'activities', '[]');
    select coalesce(max(o), 0)::int into last_lesson from jsonb_array_elements(acts) with ordinality x(a, o) where coalesce(a ->> 'kind', 'lesson') = 'lesson';
    select coalesce(jsonb_agg(e order by ord), '[]') into acts from (
      select a as e, o::numeric as ord from jsonb_array_elements(acts) with ordinality x(a, o)
      union all select jsonb_build_object('key', k, 'kind', 'lesson', 'title', rule.title, 'record', rule.record_id), last_lesson + 0.5
    ) s;
    def := jsonb_set(def, array['stages', idx::text, 'activities'], acts);
    added := added + 1;
  end loop;

  if added > 0 then perform save_pathway_draft(p_version, def); end if;
  return added;
end $$;

-- Apply one rule to every pathway it reaches, now. A pathway with an open draft gets it in the draft (the builder
-- publishes it with their other changes); otherwise a new version is published. People already on a pathway stay on
-- their version until a builder moves everyone.
create or replace function apply_pathway_include(p_rule uuid)
returns table (pathway_id uuid, pathway text, outcome text, version int)
language plpgsql security invoker set search_path = public as $$
declare p record; latest record; d uuid; had_draft boolean;
begin
  for p in select * from include_rule_pathways(p_rule) loop
    select * into latest from pathway_versions where pathway_versions.pathway_id = p.id order by pathway_versions.version desc limit 1;
    pathway_id := p.id; pathway := p.name;
    if latest.id is null then continue; end if;
    if definition_teaches(latest.definition, (select record_id from pathway_includes where id = p_rule)) then
      outcome := 'already'; version := latest.version; return next; continue;
    end if;
    had_draft := latest.status = 'draft';
    d := pathway_draft(p.id);
    perform include_in_draft(d);
    if had_draft then outcome := 'draft';
    else perform publish_pathway_version(d); outcome := 'published';
    end if;
    select pathway_versions.version into version from pathway_versions where id = d;
    return next;
  end loop;
end $$;
grant execute on function definition_teaches(jsonb, uuid), include_rule_pathways(uuid), include_in_draft(uuid), apply_pathway_include(uuid) to authenticated;

-- ── Approve all (MF-D-30) ───────────────────────────────────────────────────
-- Does a revision still have a [bracketed blank] the church was meant to fill in? Only text is checked, not lists.
create or replace function has_blanks(body jsonb) returns boolean
language sql immutable as $$
  select exists (select 1 from jsonb_path_query(body, 'strict $.** ? (@.type() == "string")') s where s #>> '{}' ~ '\[[^\[\]]+\]')
$$;

-- Every revision waiting for the signed-in person's approval in a church, decided one by one through the same
-- workflow and named-approver checks as the Approve button: each approval carries their name and the time.
-- Safeguarding and emergency documents, and documents with blanks still in them, are left for individual review
-- unless the approver says to include them. With p_dry_run nothing changes: the list says what would happen.
create or replace function approve_all(p_church uuid, p_sensitive boolean default false, p_with_blanks boolean default false, p_dry_run boolean default false)
returns table (record_id uuid, title text, category text, ministry text, outcome text)
language plpgsql security invoker set search_path = public as $$
declare r record;
begin
  for r in
    select rv.id, k.id as rec, k.title, k.category, mi.name as ministry, has_blanks(rv.body) as blanks
      from knowledge_revisions rv join knowledge_records k on k.id = rv.record_id left join ministries mi on mi.id = k.ministry_id
     where rv.church_id = p_church and rv.status = 'in_review' and k.archived_at is null
       and is_named_approver(k.church_id, k.category, k.ministry_id)
     order by k.category, k.title
  loop
    record_id := r.rec; title := r.title; category := r.category; ministry := r.ministry;
    if r.category in ('safeguarding', 'emergency') and not p_sensitive then outcome := 'needs_own_review';
    elsif r.blanks and not p_with_blanks then outcome := 'has_blanks';
    elsif p_dry_run then outcome := 'would_approve';
    else
      begin
        update knowledge_revisions set status = 'approved', approved_by = my_person_id(p_church), decision_note = 'Approved with Approve all' where id = r.id;
        outcome := 'approved';
      exception when others then outcome := 'refused';
      end;
    end if;
    return next;
  end loop;
end $$;
grant execute on function has_blanks(jsonb), approve_all(uuid, boolean, boolean, boolean) to authenticated;
