import 'server-only';
import { withUser } from './db';
import type { Session } from './session';

// Everything the implementation center shows (MF-018), read as the signed-in admin.
export async function setupData(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const [church] = await q<{ name: string; status: string; branding: Record<string, string>; mission: { mission?: string } }>(
      `select name, status, branding, mission from churches where id = $1`, [churchId]);
    const checklist = await q<{ pos: number; item: string; done: boolean; detail: string }>(`select * from launch_checklist($1) order by pos`, [churchId]);
    const campuses = await q<{ id: string; name: string }>(`select id, name from campuses where church_id = $1 and archived_at is null order by name`, [churchId]);
    const ministries = await q<{ id: string; name: string; safeguarding: boolean }>(`select id, name, safeguarding from ministries where church_id = $1 and archived_at is null order by name`, [churchId]);
    const teams = await q<{ id: string; name: string; ministry_id: string; campus: string | null; direct: boolean }>(
      `select t.id, t.name, t.ministry_id, c.name as campus, t.direct from teams t left join campuses c on c.id = t.campus_id where t.church_id = $1 and t.archived_at is null order by t.name`, [churchId]);
    const roles = await q<{ id: string; name: string; team_id: string }>(`select id, name, team_id from serving_roles where church_id = $1 and archived_at is null order by name`, [churchId]);
    const people = await q<{ id: string; name: string; email: string | null; linked: boolean; roles: { id: string; role: string; ministry: string | null }[] }>(
      `select p.id, replace(p.display_name, ' (fictional)', '') as name, p.email, p.user_id is not null as linked,
              coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'ministry', mi.name) order by m.role)
                          from church_memberships m left join ministries mi on mi.id = m.ministry_id
                         where m.person_id = p.id and m.revoked_at is null), '[]') as roles
         from people p where p.church_id = $1 and p.archived_at is null order by p.display_name`, [churchId]);
    const [{ admin }] = await q<{ admin: boolean }>(`select has_role($1, array['church_admin']) as admin`, [churchId]);
    return { church, checklist, campuses, ministries, teams, roles, people, admin };
  });
}
