-- MissionForm 0020 — role pathways are named after their role. Until now a pathway built from a starter track took the
-- track's title, so one track built for eight roles made eight pathways called "Worship: Musician". New builds pass
-- the role's name; this renames role pathways that still carry a master template's title. The audit log keeps the
-- old names.
update pathways p set name = r.name
  from serving_roles r
 where r.id = p.serving_role_id and not p.is_foundation
   and p.name in (select title from templates where church_id is null);
