-- MissionForm 0016 — knowledge-to-training links and impact (MF-022).
-- Before anyone approves a change to a document, they see every lesson and pathway that teaches it and how many
-- people are on those pathways now. After approval, the people serving can be told, and anyone who finished the
-- lesson before the change sees it's been updated.

-- Every pathway version that teaches a record, the step that teaches it, and how many people follow that version now.
-- Runs as the caller: only pathways and enrollments they can see are counted.
create or replace function knowledge_impact(p_record uuid)
returns table (pathway_id uuid, pathway text, is_foundation boolean, ministry_id uuid, ministry text, version_id uuid, version int,
               status text, step_key text, step_title text, people_on_it int)
language sql stable set search_path = public as $$
  select p.id, p.name, p.is_foundation, pathway_version_ministry(v.id), mi.name, v.id, v.version, v.status, a.activity_key, a.title,
         (select count(*)::int from enrollments e where e.church_id = v.church_id and enrollment_version(e.id) = v.id
            and (p.is_foundation or enrollment_answer(e.id) is distinct from 'declined'))
    from pathway_versions v join pathways p on p.id = v.pathway_id
    cross join lateral pathway_activities(v.definition) a
    left join ministries mi on mi.id = pathway_version_ministry(v.id)
   where p_record = any (v.knowledge_refs) and a.record_id = p_record and p.archived_at is null and v.status in ('draft', 'published')
   order by p.is_foundation desc, p.name, v.version desc
$$;
grant execute on function knowledge_impact(uuid) to authenticated;

-- A procedure update can say which document changed, so leaders and volunteers can open it.
alter table procedure_updates add column record_id uuid;
alter table procedure_updates add constraint procedure_updates_record foreign key (church_id, record_id) references knowledge_records (church_id, id);
