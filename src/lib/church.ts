import 'server-only';
import { z } from 'zod';
import { withUser } from './db';
import type { Session } from './session';

// Branding is configuration: each church's colours come from its own row, never from code.
const Branding = z.object({
  displayName: z.string().max(60).optional(),
  primary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  primaryDark: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).catch({});

export type Church = { id: string; slug: string; name: string; status: string; branding: z.infer<typeof Branding>; logo: string | null };   // logo: its URL, versioned so a new upload is never served from cache
export type Ministry = { id: string; name: string; safeguarding: boolean; teams: number };

// Everything here runs as the signed-in person, so row-level security decides what comes back.
export async function myChurches(session: Session): Promise<Church[]> {
  const rows = await withUser(session, (q) =>
    q<Omit<Church, 'branding'> & { branding: unknown }>(`select c.id, c.slug, c.name, c.status, c.branding,
       (select '/logo/' || c.slug || '?v=' || (extract(epoch from l.at) * 1000)::bigint from church_logos l where l.church_id = c.id) as logo from churches c order by c.name`));
  return rows.map((r) => ({ ...r, branding: Branding.parse(r.branding) }));
}

export async function churchHome(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const [me] = await q<{ display_name: string; roles: string[] }>(
      `select p.display_name, array_agg(distinct m.role order by m.role) as roles
         from people p join church_memberships m on m.person_id = p.id and m.revoked_at is null
        where p.church_id = $1 and p.id = my_person_id($1) group by p.display_name`, [churchId]);
    const ministries = await q<Ministry>(
      `select mi.id, mi.name, mi.safeguarding, count(t.id)::int as teams
         from ministries mi left join teams t on t.ministry_id = mi.id and t.archived_at is null and not t.direct
        where mi.church_id = $1 and mi.archived_at is null group by mi.id order by mi.name`, [churchId]);
    // Only what is approved and already in effect: the same view volunteers read from.
    const knowledge = await q<{ id: string; title: string; category: string; revision: number }>(
      `select k.id, k.title, k.category, c.revision from current_knowledge c
         join knowledge_records k on k.id = c.record_id
        where c.church_id = $1 order by k.title`, [churchId]);
    const [{ needs }] = await q<{ needs: boolean }>('select needs_second_factor() as needs');
    return { me, ministries, knowledge, needsSecondFactor: needs };
  });
}
