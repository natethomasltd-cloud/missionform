import 'server-only';
import { withUser } from './db';
import type { Session } from './session';
import type { Step } from './pathways';
import { whereIAm } from './journey';

// Mentor and leader views (MF-017). Everything runs as the signed-in person: what each sees is what row-level
// security and the church's note settings allow. Stage and "next" are worked out from finished steps, never stored.

const clean = (n: string | null) => (n ? n.replace(' (fictional)', '') : '');
const firstName = (n: string | null) => clean(n).split(' ')[0];
const day = (ts: string) => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export type Note = { id: string; kind: string; body: string; suggests: boolean; by: string; on: string };
export type Safeguard = { item: string; status: string; source: string | null; by: string | null; on: string | null };
export type Person = {
  enrollment: string; person_id: string; name: string; first: string; role: string | null; ministry: string | null; ministry_id: string | null;
  mentor: string | null; mentor_id: string | null; answer: string | null; answered_on: string | null;
  stage: string; stageIndex: number; stageCount: number; next: string | null; done: number; total: number;
  ready: string | null; readyNote: string | null; readyBy: string | null;
  needsSafeguarding: boolean; safeguarding: Safeguard[]; reflections: { step: string; body: string; on: string }[]; notes: Note[];
  interestedInLeading: boolean; reachedRoleLessons: boolean;
  shadow: { sunday: string; status: string } | null;
};

async function people(q: <T>(sql: string, p?: unknown[]) => Promise<T[]>, churchId: string, where: string, params: unknown[]): Promise<Person[]> {
  const rows = await q<{ enrollment: string; person_id: string; name: string; role: string | null; ministry: string | null; ministry_id: string | null;
    mentor: string | null; mentor_id: string | null; answer: string | null; answered_on: string | null; ready: string | null; ready_note: string | null; ready_by: string | null; needs: boolean; shadow: { sunday: string; status: string } | null }>(
    `select e.id as enrollment, e.person_id, pp.display_name as name, r.name as role, mi.name as ministry, mi.id as ministry_id,
            m.display_name as mentor, e.mentor_person_id as mentor_id, enrollment_answer(e.id) as answer,
            (select er.at::text from enrollment_responses er where er.enrollment_id = e.id order by er.at desc limit 1) as answered_on,
            rc.decision as ready, rc.note as ready_note, rb.display_name as ready_by, enrollment_needs_safeguarding(e.id) as needs,
            (select jsonb_build_object('sunday', sp.sunday::text, 'status', sp.status) from shadow_plans sp where sp.enrollment_id = e.id order by sp.at desc, sp.id desc limit 1) as shadow
       from enrollments e join pathway_versions v on v.id = e.pathway_version_id join pathways p on p.id = v.pathway_id
       join people pp on pp.id = e.person_id left join people m on m.id = e.mentor_person_id
       left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id left join ministries mi on mi.id = t.ministry_id
       left join lateral (select * from readiness_confirmations x where x.enrollment_id = e.id order by x.at desc, x.id desc limit 1) rc on true
       left join people rb on rb.id = rc.confirmed_by
      where e.church_id = $1 and not p.is_foundation and ${where}
      order by mi.name, pp.display_name`, [churchId, ...params]);
  const out: Person[] = [];
  for (const r of rows) {
    const steps = await q<Step>(`select * from pathway_progress($1)`, [r.enrollment]);
    const w = whereIAm(steps);
    const notes = await q<{ id: string; kind: string; body: string; suggests_conversation: boolean; by: string; at: string }>(
      `select n.id, n.kind, n.body, n.suggests_conversation, p.display_name as by, n.at::text as at from journey_notes n join people p on p.id = n.written_by
        where n.enrollment_id = $1 order by n.at desc`, [r.enrollment]);
    const reflections = await q<{ step: string; body: string; at: string }>(
      `select distinct on (x.activity_key) x.activity_key as step, x.body, x.at::text as at from reflections x
        where x.enrollment_id = any (array(select g.source_enrollment from pathway_progress($1) g group by g.source_enrollment)) order by x.activity_key, x.at desc`, [r.enrollment]);
    const sg = r.needs ? await q<{ item: string; status: string; source: string | null; by: string | null; at: string | null }>(
      `select s.item, s.status, s.source, p.display_name as by, s.at::text as at from safeguarding_status($1, $2) s left join people p on p.id = s.recorded_by`, [churchId, r.person_id]) : [];
    const stepTitle = (k: string) => steps.find((s) => s.activity_key === k)?.title ?? k;
    out.push({
      enrollment: r.enrollment, person_id: r.person_id, name: clean(r.name), first: firstName(r.name), role: r.role, ministry: r.ministry, ministry_id: r.ministry_id,
      mentor: r.mentor ? clean(r.mentor) : null, mentor_id: r.mentor_id, answer: r.answer, answered_on: r.answered_on ? day(r.answered_on) : null,
      stage: w.current >= 0 ? w.stages[w.current].name : 'Serving', stageIndex: w.current >= 0 ? w.current : w.stages.length, stageCount: w.stages.length,
      next: w.next?.title ?? null, done: w.done, total: w.total,
      ready: r.ready, readyNote: r.ready_note, readyBy: r.ready_by ? firstName(r.ready_by) : null,
      needsSafeguarding: r.needs, safeguarding: sg.map((s) => ({ item: s.item, status: s.status, source: s.source, by: s.by ? clean(s.by) : null, on: s.at ? day(s.at) : null })),
      reflections: reflections.map((x) => ({ step: stepTitle(x.step), body: x.body, on: day(x.at) })),
      notes: notes.map((n) => ({ id: n.id, kind: n.kind, body: n.body, suggests: n.suggests_conversation, by: firstName(n.by), on: day(n.at) })),
      interestedInLeading: steps.some((s) => s.kind === 'lead' && s.state === 'done'),
      shadow: r.shadow,
      reachedRoleLessons: steps.some((s) => s.source === 'pathway' && s.state !== 'locked') && steps.filter((s) => s.source === 'foundation').every((s) => s.state === 'done'),
    });
  }
  return out;
}

export async function mentorView(session: Session, churchId: string) {
  return withUser(session, async (q) => {
    const mine = await people(q, churchId, `e.mentor_person_id = my_person_id($1)`, []);
    return { mentees: mine };
  });
}

export type Scheduled = { starts_at: string; plan_title: string | null; person_id: string; person_name: string; role_name: string; ministry_name: string;
  schedule_status: 'confirmed' | 'unconfirmed' | 'declined'; readiness: 'ready' | 'not_yet' | 'on_pathway' | 'no_pathway'; decided_at: string | null; safeguarding_open: boolean };

export async function leaderDashboard(session: Session, churchId: string, ministry: string | null) {
  return withUser(session, async (q) => {
    const ministries = await q<{ id: string; name: string; leader: string | null; safeguarding: boolean }>(
      `select mi.id, mi.name, mi.safeguarding,
              (select p.display_name from church_memberships cm join people p on p.id = cm.person_id where cm.ministry_id = mi.id and cm.role = 'ministry_leader' and cm.revoked_at is null limit 1) as leader
         from ministries mi where mi.church_id = $1 and mi.archived_at is null
          and has_ministry_role($1, mi.id, array['church_admin','staff','ministry_leader']) order by mi.name`, [churchId]);
    const list = await people(q, churchId, `has_ministry_role($1, pathway_version_ministry(e.pathway_version_id), array['church_admin','staff','ministry_leader'])
      ${ministry ? `and t.ministry_id = $2` : ''}`, ministry ? [ministry] : []);
    const updates = await q<{ id: string; title: string; ministry: string; ministry_id: string; on: string; read: string[] }>(
      `select u.id, u.title, mi.name as ministry, u.ministry_id, u.at::text as on,
              coalesce(array(select p.display_name from update_acknowledgments a join people p on p.id = a.person_id where a.update_id = u.id order by p.display_name), '{}') as read
         from procedure_updates u join ministries mi on mi.id = u.ministry_id where u.church_id = $1 ${ministry ? 'and u.ministry_id = $2' : ''} order by u.at desc limit 20`,
      ministry ? [churchId, ministry] : [churchId]);
    const mentors = await q<{ id: string; name: string; ministry_id: string | null }>(
      `select distinct p.id, p.display_name as name, cm.ministry_id from church_memberships cm join people p on p.id = cm.person_id
        where cm.church_id = $1 and cm.revoked_at is null and cm.role in ('mentor', 'ministry_leader') order by p.display_name`, [churchId]);
    // Everyone in the church, with the ministries they're already connected to (a role there, or a pathway there),
    // so the invitation can list that ministry's people first.
    const everyone = await q<{ id: string; name: string; ministry_ids: string[] }>(
      `select p.id, p.display_name as name,
              coalesce(array(select distinct x from (
                select cm.ministry_id as x from church_memberships cm where cm.person_id = p.id and cm.revoked_at is null
                union select pathway_version_ministry(e.pathway_version_id) from enrollments e where e.person_id = p.id) s
               where x is not null), '{}') as ministry_ids
         from people p where p.church_id = $1 and p.archived_at is null order by p.display_name`, [churchId]);
    // How many people each mentor is walking with now, across ministries (0021), to spread the load.
    const load = new Map((await q<{ person_id: string; walking_with: number }>(`select * from mentor_load($1)`, [churchId])).map((r) => [r.person_id, r.walking_with]));
    const published = await q<{ id: string; label: string; ministry_id: string | null }>(
      `select v.id, p.name || ' · version ' || v.version as label, pathway_version_ministry(v.id) as ministry_id from pathway_versions v join pathways p on p.id = v.pathway_id
        where v.church_id = $1 and v.status = 'published' and not p.is_foundation and p.archived_at is null
          and has_ministry_role($1, pathway_version_ministry(v.id), array['church_admin','staff','ministry_leader'])
          and v.version = (select max(v2.version) from pathway_versions v2 where v2.pathway_id = v.pathway_id and v2.status = 'published')
        order by p.name`, [churchId]);
    // Who Planning Center has scheduled in the next four weeks, and where each is with that role (MF-032, 0030).
    const scheduled = await q<Scheduled>(`select starts_at::text, plan_title, person_id, person_name, role_name, ministry_name, schedule_status, readiness,
        decided_at::text, safeguarding_open from scheduled_readiness($1, $2, 28)`, [churchId, ministry]);
    // Only for the safeguarding lead (0034): background checks that need a person. Empty for anyone else.
    const checks = await q<{ person_id: string | null; name: string; status: string; status_at: string | null }>(
      `select person_id, name, status, status_at::text from background_checks_for_lead($1)`, [churchId]);
    return {
      backgroundChecks: checks.map((c) => ({ ...c, name: clean(c.name) })),
      scheduled: scheduled.map((r) => ({ ...r, person_name: clean(r.person_name) })),
      ministries: ministries.map((m) => ({ ...m, leader: m.leader ? firstName(m.leader) : null })),
      people: list, updates: updates.map((u) => ({ ...u, on: day(u.on), read: u.read.map(firstName) })),
      mentors: mentors.map((m) => ({ ...m, name: clean(m.name), load: load.get(m.id) ?? 0 })), everyone: everyone.map((p) => ({ ...p, name: clean(p.name) })), published,
    };
  });
}

// For the volunteer: notes they're allowed to read, and updates waiting for them.
export async function volunteerExtras(session: Session, churchId: string, enrollmentIds: string[]) {
  if (!enrollmentIds.length) return { notes: {} as Record<string, Note[]>, updates: [] as { id: string; title: string; ministry: string; on: string; record_id: string | null }[] };
  return withUser(session, async (q) => {
    const rows = await q<{ enrollment_id: string; id: string; kind: string; body: string; suggests_conversation: boolean; by: string; at: string }>(
      `select n.enrollment_id, n.id, n.kind, n.body, n.suggests_conversation, p.display_name as by, n.at::text as at
         from journey_notes n join people p on p.id = n.written_by where n.enrollment_id = any ($1) order by n.at desc`, [enrollmentIds]);
    const notes: Record<string, Note[]> = {};
    for (const r of rows) (notes[r.enrollment_id] ??= []).push({ id: r.id, kind: r.kind, body: r.body, suggests: r.suggests_conversation, by: firstName(r.by), on: day(r.at) });
    const updates = await q<{ id: string; title: string; ministry: string; on: string; record_id: string | null }>(
      `select u.id, u.title, mi.name as ministry, u.at::text as on, u.record_id from procedure_updates u join ministries mi on mi.id = u.ministry_id
        where u.church_id = $1 and serves_in(u.church_id, u.ministry_id)
          and not exists (select 1 from update_acknowledgments a where a.update_id = u.id and a.person_id = my_person_id($1)) order by u.at desc`, [churchId]);
    return { notes, updates: updates.map((u) => ({ ...u, on: day(u.on) })) };
  });
}
