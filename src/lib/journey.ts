import 'server-only';
import { withUser } from './db';
import type { Session } from './session';
import type { Body } from './knowledge';
import type { Step } from './pathways';

// The volunteer's journey (MF-016). Everything runs as the signed-in person; row-level security and the engine
// decide what they see. Progress is worked out from what's done each time it's drawn, never stored (MF-D-07).

export type Journey = {
  id: string; pathway: string; ministry: string | null; role: string | null; answer: string | null;
  mentor: string | null; leader: string | null; ready: boolean; steps: Step[];
  shadow: { sunday: string; status: string } | null;   // latest shadow-Sunday request or answer
  // 0032: a ministry that works with children asks for a background check, when the church has set a link.
  gate: { state: 'needed' | 'submitted' | 'in_progress' | 'in_review' | 'cleared'; label: string; url: string; note: string | null } | null;
};
const first = (n: string | null) => (n ? n.replace(' (fictional)', '').split(' ')[0] : null);

export async function myJourneys(session: Session, churchId: string): Promise<{ me: string; journeys: Journey[] }> {
  return withUser(session, async (q) => {
    const [me] = await q<{ name: string }>(`select display_name as name from people where id = my_person_id($1)`, [churchId]);
    const [link] = await q<{ label: string; url: string; note: string | null; state: 'needed' | 'submitted' | 'in_progress' | 'in_review' | 'cleared' }>(
      `select l.label, l.url, l.note, my_background_check($1) as state from church_links l
        where l.church_id = $1 and l.kind = 'background_check' and l.removed_at is null`, [churchId]);
    const rows = await q<Omit<Journey, 'steps' | 'gate'> & { gated: boolean }>(
      `select e.id, p.name as pathway, mi.name as ministry, r.name as role, enrollment_answer(e.id) as answer,
              m.display_name as mentor,
              (select pl.display_name from church_memberships cm join people pl on pl.id = cm.person_id
                where cm.church_id = e.church_id and cm.role = 'ministry_leader' and cm.ministry_id = t.ministry_id and cm.revoked_at is null
                order by cm.id limit 1) as leader,
              coalesce((select rc.decision = 'ready' from readiness_confirmations rc where rc.enrollment_id = e.id order by rc.at desc limit 1), false) as ready,
              (select jsonb_build_object('sunday', sp.sunday::text, 'status', sp.status) from shadow_plans sp where sp.enrollment_id = e.id order by sp.at desc, sp.id desc limit 1) as shadow,
              enrollment_background_gate(e.id) as gated
         from enrollments e join pathway_versions v on v.id = e.pathway_version_id join pathways p on p.id = v.pathway_id
         left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id left join ministries mi on mi.id = t.ministry_id
         left join people m on m.id = e.mentor_person_id
        where e.church_id = $1 and e.person_id = my_person_id($1) and not p.is_foundation
        order by e.started_at`, [churchId]);
    const journeys: Journey[] = [];
    for (const r of rows) {
      // MF-022: a lesson finished before its current approved words took effect is marked updated.
      const steps = await q<Step>(
        `select g.*, (g.state = 'done' and c.record_id is not null
                      and greatest(c.approved_at, c.effective_on::timestamptz) > g.done_at) as updated
           from pathway_progress($1) g left join current_knowledge c on c.record_id = g.record_id`, [r.id]);
      const { gated, ...rest } = r;
      journeys.push({ ...rest, mentor: first(r.mentor), leader: first(r.leader), steps, gate: gated && link ? link : null });
    }
    return { me: first(me?.name ?? null) ?? 'there', journeys };
  });
}

// One step of a journey, with its lesson (only if the church has approved it) and the person's latest reflection.
export async function journeyStep(session: Session, churchId: string, enrollmentId: string, key: string) {
  const { me, journeys } = await myJourneys(session, churchId);
  const j = journeys.find((x) => x.id === enrollmentId);
  if (!j) return null;
  const step = j.steps.find((s) => s.activity_key === key);
  if (!step) return null;
  return withUser(session, async (q) => {
    const [lesson] = step.record_id
      ? await q<{ title: string; body: Body }>(
        `select k.title, c.body from current_knowledge c join knowledge_records k on k.id = c.record_id where c.record_id = $1`, [step.record_id])
      : [];
    const [doc] = step.record_id ? await q<{ title: string }>(`select title from knowledge_records where id = $1`, [step.record_id]) : [];
    const [reflection] = await q<{ body: string }>(
      `select body from reflections where enrollment_id = $1 and activity_key = $2 order by at desc limit 1`, [step.source_enrollment, key]);
    return { me, journey: j, step, lesson: lesson ?? null, documentTitle: doc?.title ?? null, reflection: reflection?.body ?? '' };
  });
}

// The next step to do on a journey: the first open one they can do themselves, else the first open one at all.
export function nextStepFor(steps: Step[]) {
  return steps.find((s) => s.state === 'available' && s.recorder === 'self') ?? steps.find((s) => s.state === 'available') ?? null;
}

// Where someone is: the stage they're in, how many steps until their first Sunday, and what to do next.
export function whereIAm(steps: Step[]) {
  const stages: { key: string; name: string; steps: Step[] }[] = [];
  for (const s of steps) {
    const k = `${s.source}:${s.stage_key}`;
    const last = stages.at(-1);
    if (last && last.key === k) last.steps.push(s); else stages.push({ key: k, name: s.stage_name, steps: [s] });
  }
  const current = stages.findIndex((st) => st.steps.some((s) => s.state !== 'done'));
  const done = steps.filter((s) => s.state === 'done').length;
  const firstSunday = steps.findIndex((s) => s.kind === 'first');
  const untilFirst = firstSunday >= 0 ? steps.slice(0, firstSunday + 1).filter((s) => s.state !== 'done').length : null;
  const next = nextStepFor(steps);
  return { stages, current, done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0, untilFirst, next };
}
