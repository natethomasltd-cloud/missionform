import 'server-only';
import { withUser } from './db';
import type { Session } from './session';

// Every query runs as the signed-in person: row-level security decides which records and revisions come back,
// and the database's workflow trigger decides which status changes are allowed. Nothing here re-checks roles.

export type LibraryRow = {
  id: string; title: string; category: string; ministry: string | null; owner: string | null;
  archived: boolean; next_review_on: string | null;
  live_revision: number | null; live_on: string | null; open_status: 'draft' | 'in_review' | null;
};

export type Revision = {
  id: string; revision: number; status: string; origin: string; body: { text?: string; summary?: string };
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
              (select r.status from knowledge_revisions r where r.record_id = k.id and r.status in ('draft', 'in_review') limit 1) as open_status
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
    const [rec] = await q<LibraryRow & { ministry_id: string | null; review_every: string | null; can_edit: boolean }>(
      `select k.id, k.title, k.category, k.ministry_id, mi.name as ministry, replace(p.display_name, ' (fictional)', '') as owner,
              k.archived_at is not null as archived, k.next_review_on::text, k.review_every::text,
              has_ministry_role(k.church_id, k.ministry_id, array['church_admin','staff','ministry_leader']) as can_edit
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
    return { rec, revisions, liveRevisionId: live?.revision_id ?? null, myPersonId: me?.id ?? null };
  });
}
