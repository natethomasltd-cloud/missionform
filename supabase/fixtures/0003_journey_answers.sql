-- MF-016: the fictional volunteers already on pathways said yes before invitations existed. Record that, once,
-- on databases loaded before 0012 (the local seed already has it).
insert into enrollment_responses (church_id, enrollment_id, response, responded_by)
select e.church_id, e.id, 'accepted', e.person_id from enrollments e
 join pathway_versions v on v.id = e.pathway_version_id join pathways p on p.id = v.pathway_id
 where not p.is_foundation and not exists (select 1 from enrollment_responses r where r.enrollment_id = e.id);
