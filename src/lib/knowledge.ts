import 'server-only';
import { withUser } from './db';
import type { Session } from './session';

// Every query runs as the signed-in person: row-level security decides which records and revisions come back,
// and the database's workflow trigger decides which status changes are allowed. Nothing here re-checks roles.

export type LibraryRow = {
  id: string; title: string; category: string; ministry: string | null; owner: string | null;
  archived: boolean; next_review_on: string | null;
  live_revision: number | null; live_on: string | null; open_status: 'draft' | 'in_review' | null;
  starter: boolean;   // came from a MissionForm starter template
};

export type Lesson = {
  kind: 'lesson'; why?: string; heart?: string; how?: string[]; practice?: string; reflect?: string;
  scenario?: { question: string; options: { text: string; best: boolean; note: string }[] };
};
export type Body = { text?: string; summary?: string } | Lesson;
export const isLesson = (b: Body): b is Lesson => (b as Lesson)?.kind === 'lesson';

export type Revision = {
  id: string; revision: number; status: string; origin: string; body: Body;
  effective_on: string | null; created_at: string;
  submitted_by_name: string | null; submitted_at: string | null;
  approved_by_name: string | null; approved_at: string | null;
  rejected_by_name: string | null; rejected_at: string | null; decision_note: string | null;
};

export const CATEGORY_WORDS: Record<string, string> = {
  belief: 'Belief', culture: 'Culture', operational: 'Operations', safeguarding: 'Safeguarding', emergency: 'Emergency', reference: 'Reference',
};

export async function library(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const rows = await q<LibraryRow>(
      `select k.id, k.title, k.category, mi.name as ministry, replace(p.display_name, ' (fictional)', '') as owner,
              k.archived_at is not null as archived, k.next_review_on::text,
              live.revision as live_revision, live.effective_on::text as live_on,
              (select r.status from knowledge_revisions r where r.record_id = k.id and r.status in ('draft', 'in_review') limit 1) as open_status,
              k.source_key is not null as starter
         from knowledge_records k
         left join ministries mi on mi.id = k.ministry_id
         left join people p on p.id = k.owner_person_id
         left join current_knowledge live on live.record_id = k.id
        where k.church_id = $1
        order by k.archived_at is not null, k.title`, [churchId]);
    const [{ can_edit }] = await q<{ can_edit: boolean }>(
      `select has_role($1, array['church_admin','staff','ministry_leader'])
           or exists (select 1 from ministries m where m.church_id = $1 and has_ministry_role($1, m.id, array['church_admin','staff','ministry_leader'])) as can_edit`, [churchId]);
    const [{ church_wide }] = await q<{ church_wide: boolean }>(`select has_role($1, array['church_admin','staff']) as church_wide`, [churchId]);
    const ministries = await q<{ id: string; name: string }>(
      `select id, name from ministries m where church_id = $1 and archived_at is null
          and has_ministry_role($1, m.id, array['church_admin','staff','ministry_leader']) order by name`, [churchId]);
    return { rows, canEdit: can_edit, ministries, churchWide: church_wide };
  });
}

export async function record(session: Session, churchId: string, recordId: string) {
  return withUser(session, async (q) => {
    const [rec] = await q<LibraryRow & { ministry_id: string | null; review_every: string | null; can_edit: boolean; can_approve: boolean; approvers: string[] }>(
      `select k.id, k.title, k.category, k.ministry_id, mi.name as ministry, replace(p.display_name, ' (fictional)', '') as owner,
              k.archived_at is not null as archived, k.next_review_on::text, k.review_every::text, k.source_key is not null as starter,
              has_ministry_role(k.church_id, k.ministry_id, array['church_admin','staff','ministry_leader']) as can_edit,
              is_named_approver(k.church_id, k.category, k.ministry_id) as can_approve,
              (select coalesce(array_agg(replace(p2.display_name, ' (fictional)', '') order by p2.display_name), '{}')
                 from knowledge_approvers a join people p2 on p2.id = a.person_id
                where a.church_id = k.church_id and a.category = k.category and a.revoked_at is null
                  and (a.ministry_id is null or a.ministry_id = k.ministry_id)) as approvers
         from knowledge_records k
         left join ministries mi on mi.id = k.ministry_id
         left join people p on p.id = k.owner_person_id
        where k.church_id = $1 and k.id = $2`, [churchId, recordId]);
    if (!rec) return null;
    const name = (col: string) => `(select replace(display_name, ' (fictional)', '') from people where id = r.${col})`;
    const revisions = await q<Revision>(
      `select r.id, r.revision, r.status, r.origin, r.body, r.effective_on::text, r.created_at::text,
              ${name('submitted_by')} as submitted_by_name, r.submitted_at::text,
              ${name('approved_by')} as approved_by_name, r.approved_at::text,
              ${name('rejected_by')} as rejected_by_name, r.rejected_at::text, r.decision_note
         from knowledge_revisions r where r.record_id = $1 order by r.revision desc`, [recordId]);
    const [live] = await q<{ revision_id: string }>(`select revision_id from current_knowledge where record_id = $1`, [recordId]);
    const [me] = await q<{ id: string }>(`select my_person_id($1) as id`, [churchId]);
    // MF-022: every pathway step that teaches this, and how many people are on it now.
    const impact = await q<ImpactRow>(`select * from knowledge_impact($1)`, [recordId]);
    const ministries = await q<{ id: string; name: string }>(
      `select id, name from ministries where church_id = $1 and archived_at is null
          and has_ministry_role($1, id, array['church_admin','staff','ministry_leader']) order by name`, [churchId]);
    return { rec, revisions, liveRevisionId: live?.revision_id ?? null, myPersonId: me?.id ?? null, impact, ministries };
  });
}

export type ImpactRow = { pathway_id: string; pathway: string; is_foundation: boolean; ministry_id: string | null; ministry: string | null;
  version_id: string; version: number; status: string; step_key: string; step_title: string; people_on_it: number };

export type ApproverRow = { id: string; category: string; person: string; ministry: string | null };

// Who approves what in this church (F-07), plus what an admin needs to name someone.
export async function approvers(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const rows = await q<ApproverRow>(
      `select a.id, a.category, replace(p.display_name, ' (fictional)', '') as person, mi.name as ministry
         from knowledge_approvers a join people p on p.id = a.person_id left join ministries mi on mi.id = a.ministry_id
        where a.church_id = $1 and a.revoked_at is null
        order by array_position(array['belief','safeguarding','emergency','operational','culture','reference'], a.category), mi.name nulls first, p.display_name`, [churchId]);
    const [{ is_admin }] = await q<{ is_admin: boolean }>(`select has_role($1, array['church_admin']) as is_admin`, [churchId]);
    const people = is_admin ? await q<{ id: string; name: string }>(
      `select id, replace(display_name, ' (fictional)', '') as name from people where church_id = $1 and archived_at is null and user_id is not null order by display_name`, [churchId]) : [];
    const ministries = is_admin ? await q<{ id: string; name: string }>(`select id, name from ministries where church_id = $1 and archived_at is null order by name`, [churchId]) : [];
    return { rows, isAdmin: is_admin, people, ministries };
  });
}

export type StarterTemplate = {
  version_id: string; family: string; title: string; description: string; version: number;
  documents: { key: string; title: string; category: string; scope: string }[];
  needs_ministry: boolean; adopted_at: string | null; adopted_ministry: string | null;
};

// MissionForm's master starter templates, and whether this church has adopted each one.
export async function starterTemplates(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const rows = await q<StarterTemplate>(
      `select v.id as version_id, t.family, t.title, t.description, v.version,
              (select coalesce(jsonb_agg(jsonb_build_object('key', d->>'key', 'title', d->>'title', 'category', d->>'category', 'scope', d->>'scope')), '[]')
                 from jsonb_array_elements(v.definition->'documents') d) as documents,
              exists (select 1 from jsonb_array_elements(v.definition->'documents') d where d->>'scope' = 'ministry') as needs_ministry,
              a.adopted_at::text, mi.name as adopted_ministry
         from templates t join template_versions v on v.template_id = t.id
         left join template_adoptions a on a.template_version_id = v.id and a.church_id = $1
         left join ministries mi on mi.id = a.ministry_id
        where t.church_id is null and v.published_at is not null
        order by array_position(array['church_wide','first_impressions','next_gen','worship','production','safety'], t.family), t.title, v.version`, [churchId]);
    const [{ can }] = await q<{ can: boolean }>(`select has_role($1, array['church_admin','staff']) as can`, [churchId]);
    const ministries = await q<{ id: string; name: string }>(`select id, name from ministries where church_id = $1 and archived_at is null order by name`, [churchId]);
    return { rows, canAdopt: can, ministries };
  });
}
