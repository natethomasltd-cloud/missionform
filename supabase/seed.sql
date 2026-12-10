-- DEVELOPMENT AND TEST ONLY. Two fictional churches and fictional people. Never load into a pilot or production database.
-- IDs are fixed so tests can refer to them (tests/db/helpers.js).

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'dana@riverbend.test'),
  ('00000000-0000-4000-8000-000000000002', 'ben@riverbend.test'),
  ('00000000-0000-4000-8000-000000000003', 'maria@riverbend.test'),
  ('00000000-0000-4000-8000-000000000004', 'jordan@riverbend.test'),
  ('00000000-0000-4000-8000-000000000005', 'elena@cedarhill.test'),
  ('00000000-0000-4000-8000-000000000006', 'sam@both.test');

insert into churches (id, slug, name, status, is_demo, branding, mission) values
  ('10000000-0000-4000-8000-000000000001', 'riverbend', 'Riverbend Church (fictional)', 'live', true,
   '{"displayName":"Riverbend","primary":"#1F6F78","primaryDark":"#5FB3BC","accent":"#E7B24A"}',
   '{"mission":"Help every person take their next step with Jesus.","values":["Everyone belongs","Excellence is a form of hospitality"]}'),
  ('10000000-0000-4000-8000-000000000002', 'cedar-hill', 'Cedar Hill Church (fictional)', 'implementing', true,
   '{"displayName":"Cedar Hill","primary":"#5B4B8A","primaryDark":"#A99BD6","accent":"#D9822B"}', '{}');

insert into campuses (id, church_id, name) values
  ('11000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'North Campus'),
  ('11000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Main Campus');

insert into ministries (id, church_id, name, safeguarding) values
  ('12000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'First Impressions', false),
  ('12000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Next Gen', true),
  ('12000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'Worship', false);

insert into teams (id, church_id, ministry_id, campus_id, name) values
  ('13000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'Greeters'),
  ('13000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '12000000-0000-4000-8000-000000000003', '11000000-0000-4000-8000-000000000002', 'Band');

insert into serving_roles (id, church_id, team_id, name) values
  ('14000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'Greeter'),
  ('14000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '13000000-0000-4000-8000-000000000002', 'Vocalist');

insert into people (id, church_id, user_id, display_name, email) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Dana Reyes (fictional)', 'dana@riverbend.test'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'Ben Okafor (fictional)', 'ben@riverbend.test'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'Maria Lopez (fictional)', 'maria@riverbend.test'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'Jordan Hale (fictional)', 'jordan@riverbend.test'),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000005', 'Elena Park (fictional)', 'elena@cedarhill.test'),
  ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'Sam Ito (fictional)', 'sam@both.test'),
  ('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000006', 'Sam Ito (fictional)', 'sam@both.test');

insert into church_memberships (church_id, person_id, role, ministry_id) values
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'church_admin', null),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'ministry_leader', '12000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003', 'mentor', '12000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004', 'volunteer', null),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', 'church_admin', null),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000006', 'volunteer', null),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007', 'volunteer', null);

insert into knowledge_records (id, church_id, ministry_id, owner_person_id, category, title, review_every, next_review_on) values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002', 'culture', 'How we welcome first-time guests', '1 year', '2027-09-01'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', null,
   '20000000-0000-4000-8000-000000000005', 'emergency', 'Medical emergency during a service', '6 months', '2027-03-01');

insert into knowledge_revisions (church_id, record_id, revision, body, origin, status, approved_by, approved_at, effective_on) values
  ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 1,
   '{"summary":"Greet at the curb, walk guests to where they are going, introduce them to one person by name."}',
   'starter', 'approved', '20000000-0000-4000-8000-000000000001', now(), '2026-09-01'),
  ('10000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 1,
   '{"summary":"Draft for review."}', 'starter', 'draft', null, null, null);


insert into pathways (id, church_id, serving_role_id, name) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '14000000-0000-4000-8000-000000000001', 'Greeter');
insert into pathway_versions (id, church_id, pathway_id, version, definition, knowledge_refs, status, published_at) values
  ('51000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 1,
   '{"stages":[{"key":"belong","name":"Belong","activities":[{"key":"welcome","kind":"lesson","knowledge":"30000000-0000-4000-8000-000000000001"}]}]}',
   '{30000000-0000-4000-8000-000000000001}', 'published', now());

insert into enrollments (id, church_id, person_id, pathway_version_id, mentor_person_id) values
  ('60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004',
   '51000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003');

-- Cedar Hill rows in every remaining tenant table, so isolation tests have something to fail on.
insert into pathways (id, church_id, serving_role_id, name) values
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '14000000-0000-4000-8000-000000000002', 'Vocalist');
insert into pathway_versions (id, church_id, pathway_id, version, definition, status, published_at) values
  ('51000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 1,
   '{"stages":[{"key":"belong","name":"Belong","activities":[{"key":"listen","kind":"experience"}]}]}', 'published', now());
insert into enrollments (id, church_id, person_id, pathway_version_id) values
  ('60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007',
   '51000000-0000-4000-8000-000000000002');
insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', 'listen', 'completed', '20000000-0000-4000-8000-000000000007'),
  ('10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', 'welcome', 'completed', '20000000-0000-4000-8000-000000000004');
-- Cedar Hill published a second Vocalist version and its admin moved everyone onto it (MF-015).
insert into pathway_versions (id, church_id, pathway_id, version, definition, status, published_at) values
  ('51000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 2,
   '{"stages":[{"key":"belong","name":"Belong","activities":[{"key":"listen","kind":"experience"},{"key":"rehearse","kind":"mentor","title":"Rehearse with the team"}]}]}', 'published', now());
insert into enrollment_moves (church_id, enrollment_id, from_version_id, to_version_id, moved_by) values
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000002',
   '51000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000005');
-- Jordan said yes to the Greeter invitation and wrote a reflection; a Cedar Hill volunteer did the same (MF-016).
insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values
  ('10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', 'accepted', '20000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', 'accepted', '20000000-0000-4000-8000-000000000007');
insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values
  ('10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', 'welcome', 'My first Sunday someone remembered my name the next week.', '20000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', 'listen', 'I want to learn the harmony parts.', '20000000-0000-4000-8000-000000000007');
-- Cedar Hill rows for the mentor and leader views (MF-017), so isolation tests have something to fail on.
insert into journey_notes (church_id, enrollment_id, kind, body, suggests_conversation, written_by) values
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', 'feedback', 'Strong on melody; keep working the harmony parts.', false, '20000000-0000-4000-8000-000000000005');
insert into safeguarding_records (church_id, person_id, item, status, source, recorded_by) values
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007', 'policy_signed', 'complete', 'leader', '20000000-0000-4000-8000-000000000005');
insert into procedure_updates (id, church_id, ministry_id, title, published_by) values
  ('80000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '12000000-0000-4000-8000-000000000003', 'Sound check now starts at 8:15', '20000000-0000-4000-8000-000000000005');
insert into update_acknowledgments (church_id, update_id, person_id) values
  ('10000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007');
insert into shadow_plans (id, church_id, enrollment_id, sunday, status, by_person) values
  ('81000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', '2026-12-13', 'requested', '20000000-0000-4000-8000-000000000007');
insert into planning_center_shadow_entries (church_id, shadow_plan_id, external_org_id, plan_external_id, plan_person_external_id, service_type_external_id) values
  ('10000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000001', 'fictional-org-cedar', 'fic-plan-1', 'fic-pp-9', 'fic-st-1');
-- Cedar Hill's logo (a 1x1 PNG), for the isolation tests (MF-018).
insert into church_logos (church_id, mime, bytes, uploaded_by) values
  ('10000000-0000-4000-8000-000000000002', 'image/png', decode('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f0005000201a0f8a1c70000000049454e44ae426082', 'hex'), '20000000-0000-4000-8000-000000000005');
insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', 'not_yet', 'One more rehearsal first'),
  ('10000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'not_yet', 'Shadow one more Sunday');

-- Fictional Planning Center organizations (no real org IDs).
insert into integration_connections (id, church_id, provider, external_org_id, external_org_name, scopes, connected_by) values
  ('70000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'planning_center', 'fictional-org-riverbend', 'Riverbend (fictional)', '{people,services}', '20000000-0000-4000-8000-000000000001'),
  ('70000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'planning_center', 'fictional-org-cedar', 'Cedar Hill (fictional)', '{people,services}', '20000000-0000-4000-8000-000000000005');
insert into external_ids (church_id, provider, external_org_id, external_type, external_id, local_table, local_id) values
  ('10000000-0000-4000-8000-000000000001', 'planning_center', 'fictional-org-riverbend', 'Person', 'fic-1001', 'people', '20000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000002', 'planning_center', 'fictional-org-cedar', 'Person', 'fic-2001', 'people', '20000000-0000-4000-8000-000000000007');
insert into sync_runs (church_id, finished_at, outcome, counts) values
  ('10000000-0000-4000-8000-000000000001', now(), 'ok', '{"people":1}'),
  ('10000000-0000-4000-8000-000000000002', now(), 'ok', '{"people":1}');
-- The Planning Center import's mirrors and who serves where (0026, MF-021). Cedar Hill has one of each so the
-- isolation tests have another church's row to aim at.
insert into planning_center_people (church_id, external_org_id, external_id, name, status, person_id) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-2001', 'Cedar person (fictional)', 'active', '20000000-0000-4000-8000-000000000007');
insert into planning_center_teams (church_id, external_org_id, external_id, name, positions, members, team_id) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-team-1', 'Band', '[{"id": "fic-pos-1", "name": "Vocalist"}]',
   '[{"person": "fic-2001", "position": "fic-pos-1"}]', '13000000-0000-4000-8000-000000000002');
insert into planning_center_positions (church_id, external_org_id, external_id, team_external_id, name, serving_role_id) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-pos-1', 'fic-team-1', 'Vocalist', '14000000-0000-4000-8000-000000000002');
insert into planning_center_schedule (church_id, external_org_id, external_id, plan_external_id, plan_starts_at, person_external_id, team_external_id, position_name, status) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-pp-1', 'fic-plan-1', now() + interval '3 days', 'fic-2001', 'fic-team-1', 'Vocalist', 'confirmed');
insert into planning_center_campuses (church_id, external_org_id, external_id, name) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-campus-1', 'Cedar Hill Main');
insert into planning_center_write_switches (church_id, kind, enabled, by_person) values
  ('10000000-0000-4000-8000-000000000002', 'workflow_cards', false, '20000000-0000-4000-8000-000000000005');
insert into planning_center_workflows (church_id, external_org_id, external_id, name) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-wf-1', 'New vocalists');
insert into planning_center_pathway_links (church_id, pathway_id, external_org_id, workflow_external_id) values
  ('10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-wf-1');
insert into planning_center_outbox (church_id, kind, idempotency_key, enrollment_id, payload, status) values
  ('10000000-0000-4000-8000-000000000002', 'create_card', 'card:seed', '60000000-0000-4000-8000-000000000002', '{}', 'dropped');
insert into planning_center_cards (church_id, enrollment_id, external_org_id, person_external_id, workflow_external_id, card_external_id) values
  ('10000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-2001', 'fic-wf-1', 'fic-card-1');
insert into church_links (church_id, kind, label, url, approved_by) values
  ('10000000-0000-4000-8000-000000000002', 'other', 'Cedar Hill volunteer handbook', 'https://example.com/cedar-handbook', '20000000-0000-4000-8000-000000000005');
insert into background_check_submissions (church_id, person_id) values
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007');
insert into safeguarding_leads (church_id, person_id, by_person) values
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005');
insert into planning_center_background_checks (church_id, external_org_id, person_external_id, person_id, status) values
  ('10000000-0000-4000-8000-000000000002', 'fictional-org-cedar', 'fic-2001', '20000000-0000-4000-8000-000000000007', 'awaiting_applicant');
insert into servings (id, church_id, person_id, serving_role_id) values
  ('80000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000007', '14000000-0000-4000-8000-000000000002');
insert into pathway_queue_decisions (church_id, serving_id, decision, decided_by) values
  ('10000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000001', 'not_now', '20000000-0000-4000-8000-000000000005');

-- Documents included in pathways automatically (0019): Riverbend's welcome lesson in every First Impressions
-- pathway; Cedar Hill's medical emergency plan in its church-wide foundations.
insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by) values
  ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '12000000-0000-4000-8000-000000000001', 'equip', '20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', null, 'understand', '20000000-0000-4000-8000-000000000005');
