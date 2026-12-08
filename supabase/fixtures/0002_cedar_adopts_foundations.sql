-- DEVELOPMENT AND TEST ONLY. Cedar Hill (fictional) adopts the church-wide foundations, through adopt_template() and
-- as its admin, exactly as a real church would. On hosted development databases the fictional admin has no login,
-- so a throwaway id stands in for the length of this transaction and is removed again.
begin;
update people set user_id = '00000000-0000-4000-8000-0000000000f5'
 where id = '20000000-0000-4000-8000-000000000005' and user_id is null;
select set_config('request.jwt.claims', json_build_object('sub',
  (select user_id from people where id = '20000000-0000-4000-8000-000000000005'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select adopt_template((select v.id from template_versions v join templates t on t.id = v.template_id
                        where t.church_id is null and t.family = 'church_wide' and v.version = 1),
                      '10000000-0000-4000-8000-000000000002');
reset role;
update people set user_id = null where user_id = '00000000-0000-4000-8000-0000000000f5';
commit;
