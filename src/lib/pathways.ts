import 'server-only';
import { withUser } from './db';
import type { Session } from './session';

export type Step = { source: 'foundation' | 'pathway'; source_enrollment: string; stage_key: string; stage_name: string; activity_key: string;
  kind: string; title: string; record_id: string | null; recorder: 'self' | 'mentor' | 'leader'; state: 'done' | 'available' | 'locked'; done_at: string | null };
export type PathwayVersion = { id: string; pathway_id: string; pathway: string; role: string | null; ministry: string | null; is_foundation: boolean; version: number; status: string;
  stages: { name: string; steps: number }[]; enrolled: number };
export type Enrollment = { id: string; person: string; pathway: string; version: number; mentor: string | null; stage: string | null; next: string | null; started: string };

// All of this runs as the signed-in person; row-level security and the engine's functions decide what they see.
export async function pathwaysAdmin(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const versions = await q<PathwayVersion>(
      `select v.id, p.id as pathway_id, p.name as pathway, r.name as role, mi.name as ministry, p.is_foundation, v.version, v.status,
              (select coalesce(jsonb_agg(jsonb_build_object('name', st->>'name', 'steps', jsonb_array_length(coalesce(st->'activities','[]'))) order by o), '[]')
                 from jsonb_array_elements(v.definition->'stages') with ordinality as x(st, o)) as stages,
              (select count(*)::int from enrollments e where e.pathway_version_id = v.id) as enrolled
         from pathway_versions v join pathways p on p.id = v.pathway_id
         left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id left join ministries mi on mi.id = t.ministry_id
        where v.church_id = $1 and p.archived_at is null
        order by p.is_foundation desc, p.name, v.version desc`, [churchId]);
    const adopted = await q<{ version_id: string; family: string; title: string; ministry_id: string | null }>(
      `select a.template_version_id as version_id, t.family, t.title, a.ministry_id from template_adoptions a
         join template_versions v on v.id = a.template_version_id join templates t on t.id = v.template_id where a.church_id = $1`, [churchId]);
    const roles = await q<{ id: string; name: string; ministry_id: string; ministry: string }>(
      `select r.id, r.name, t.ministry_id, mi.name as ministry from serving_roles r join teams t on t.id = r.team_id join ministries mi on mi.id = t.ministry_id
        where r.church_id = $1 and r.archived_at is null order by mi.name, r.name`, [churchId]);
    const [{ can }] = await q<{ can: boolean }>(`select has_role($1, array['church_admin','staff']) as can`, [churchId]);
    return { versions, adopted, roles, canBuild: can };
  });
}

export async function leaderView(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const enrollments = await q<Enrollment>(
      `select e.id, replace(pp.display_name, ' (fictional)', '') as person, p.name as pathway, v.version,
              replace(m.display_name, ' (fictional)', '') as mentor, e.started_at::date::text as started,
              (select stage_name from pathway_progress(e.id) g where g.state <> 'done' order by g.stage_pos, g.pos limit 1) as stage,
              (select title from pathway_progress(e.id) g where g.state = 'available' order by g.stage_pos, g.pos limit 1) as next
         from enrollments e join pathway_versions v on v.id = e.pathway_version_id join pathways p on p.id = v.pathway_id
         join people pp on pp.id = e.person_id left join people m on m.id = e.mentor_person_id
        where e.church_id = $1 and not p.is_foundation
        order by p.name, pp.display_name`, [churchId]);
    const published = await q<{ id: string; label: string }>(
      `select v.id, p.name || ' · version ' || v.version as label from pathway_versions v join pathways p on p.id = v.pathway_id
        where v.church_id = $1 and v.status = 'published' and not p.is_foundation
          and has_ministry_role($1, pathway_version_ministry(v.id), array['church_admin','staff','ministry_leader'])
          and v.version = (select max(v2.version) from pathway_versions v2 where v2.pathway_id = v.pathway_id and v2.status = 'published')
        order by p.name`, [churchId]);
    const people = await q<{ id: string; name: string }>(
      `select id, replace(display_name, ' (fictional)', '') as name from people where church_id = $1 and archived_at is null order by display_name`, [churchId]);
    return { enrollments, published, people };
  });
}

export async function myJourney(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const mine = await q<{ id: string; pathway: string }>(
      `select e.id, p.name as pathway from enrollments e join pathway_versions v on v.id = e.pathway_version_id join pathways p on p.id = v.pathway_id
        where e.church_id = $1 and e.person_id = my_person_id($1) and not p.is_foundation order by e.started_at`, [churchId]);
    const journeys = [];
    for (const e of mine) journeys.push({ ...e, steps: await q<Step>(`select * from pathway_progress($1)`, [e.id]) });
    return journeys;
  });
}

// ── Pathway studio (MF-015) ─────────────────────────────────────────────────
export type Activity = { key: string; kind: string; title: string; record?: string; requires?: string[]; [k: string]: unknown };
export type Definition = { foundations?: string[]; stages: { key: string; name: string; description?: string; activities: Activity[] }[] };
export type StudioVersion = { id: string; version: number; status: string; published_at: string | null; on_it: number };

export async function studio(session: Session, churchId: string, pathwayId: string) {
  return withUser(session, async (q) => {
    const [pw] = await q<{ id: string; name: string; is_foundation: boolean; archived: boolean; role: string | null; ministry: string | null; ministry_id: string | null }>(
      `select p.id, p.name, p.is_foundation, p.archived_at is not null as archived, r.name as role, mi.name as ministry, t.ministry_id
         from pathways p left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id left join ministries mi on mi.id = t.ministry_id
        where p.id = $1 and p.church_id = $2`, [pathwayId, churchId]);
    if (!pw) return null;
    const versions = await q<StudioVersion>(
      `select v.id, v.version, v.status, v.published_at::date::text as published_at,
              (select count(*)::int from enrollments e where e.church_id = v.church_id and enrollment_version(e.id) = v.id) as on_it
         from pathway_versions v where v.pathway_id = $1 order by v.version desc`, [pathwayId]);
    const draft = versions.find((v) => v.status === 'draft') ?? null;
    const shown = draft ?? versions.find((v) => v.status === 'published') ?? versions[0];
    const [{ definition }] = await q<{ definition: Definition }>(`select definition from pathway_versions where id = $1`, [shown.id]);
    const preview = await q<Step>(
      `select source, 'preview' as source_enrollment, stage_key, stage_name, activity_key, kind, title, record_id, recorder, state, null as done_at
         from pathway_preview($1)`, [shown.id]);
    const records = await q<{ id: string; title: string; approved: boolean }>(
      `select k.id, k.title, exists (select 1 from current_knowledge c where c.record_id = k.id) as approved from knowledge_records k
        where k.church_id = $1 and k.archived_at is null and (k.ministry_id is null or k.ministry_id is not distinct from $2) order by k.title`, [churchId, pw.ministry_id]);
    const roles = await q<{ id: string; name: string; ministry: string }>(
      `select r.id, r.name, mi.name as ministry from serving_roles r join teams t on t.id = r.team_id join ministries mi on mi.id = t.ministry_id
        where r.church_id = $1 and r.archived_at is null
          and not exists (select 1 from pathways p where p.serving_role_id = r.id and p.archived_at is null) order by mi.name, r.name`, [churchId]);
    const [{ can }] = await q<{ can: boolean }>(`select has_role($1, array['church_admin','staff']) as can`, [churchId]);
    return { pathway: pw, versions, draft, shown, definition, preview, records, roles, canBuild: can };
  });
}
