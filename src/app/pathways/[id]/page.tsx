export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { studio, type Activity } from '@/lib/pathways';
import { ChurchShell, perspectivesFor } from '@/components/shell';
import { JourneyHome } from '@/components/journey';
import { addStep, duplicatePathway, moveEveryone, renamePathway, moveStep, publishFromStudio, removeStep, setPathwayArchived, startDraft, updateStep } from '../actions';

// What each kind of step is, in the church's words, and who marks it done (the engine decides; this only explains).
const KIND: Record<string, [string, string]> = {
  lesson: ['Lesson', 'the volunteer'], reflect: ['Reflection', 'the volunteer'], welcome: ['Welcome', 'the volunteer'],
  refresh: ['Refresher', 'the volunteer'], lead: ['Interested in leading', 'the volunteer'], custom: ['Other step', 'the volunteer'],
  first: ['First time serving', 'the volunteer'], mentor: ['With their mentor', 'their mentor or a leader'],
  shadow: ['Shadow a Sunday', 'their mentor or a leader'], convo: ['Conversation with a leader', 'a leader'],
};
// The first seeded pathways used a minimal shape without titles; the engine names those steps from their keys, and so does the studio.
const titleOf = (a: Activity) => a.title?.trim() || a.key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const kindOf = (k: string) => KIND[k] ?? [k.replace(/_/g, ' '), 'the volunteer'];

export default async function PathwayStudio({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ church?: string; err?: string; ok?: string; preview?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const churches = await myChurches(session);
  const church = churches.find((c) => c.slug === sp.church) ?? churches[0];
  if (!church) redirect('/');
  const data = await studio(session, church.id, id);
  if (!data) notFound();
  const { pathway, versions, draft, shown, definition, preview, records, roles, canBuild } = data;
  const { me } = await churchHome(session, church.id);
  const perspectives = perspectivesFor(me?.roles ?? []);
  const editing = canBuild && !!draft && !pathway.archived;
  const latestPublished = versions.find((v) => v.status === 'published');
  const olderWithPeople = versions.filter((v) => v.status === 'published' && v.id !== latestPublished?.id && v.on_it > 0);
  const self = `/pathways/${id}?church=${church.slug}`;
  const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
  const ids = <>{hidden('church', church.slug)}{hidden('pathway', id)}</>;
  const recordTitle = (rid?: string) => records.find((r) => r.id === rid);

  const KindSelect = ({ value, label }: { value?: string; label: string }) => (
    <select name="kind" aria-label={label} defaultValue={value ?? 'lesson'} style={{ flex: '1 1 150px', width: 'auto' }}>
      {Object.entries(KIND).map(([k, [w]]) => <option key={k} value={k}>{w}</option>)}
    </select>
  );
  const RecordSelect = ({ value, label }: { value?: string; label: string }) => (
    <select name="record" aria-label={label} defaultValue={value ?? ''} style={{ flex: '1 1 200px', width: 'auto' }}>
      <option value="">No document</option>
      {records.map((r) => <option key={r.id} value={r.id}>{r.title}{r.approved ? '' : ' (not approved yet)'}</option>)}
    </select>
  );

  const Step = ({ a, first, last }: { a: Activity; first: boolean; last: boolean }) => {
    const [word, who] = kindOf(a.kind ?? 'lesson'); const title = titleOf(a); const doc = recordTitle(a.record);
    return (
      <li style={{ display: 'grid', gap: 'var(--mf-space-2)', padding: 'var(--mf-space-3) 0', borderTop: '1px solid var(--mf-line)' }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'start' }}>
          <div style={{ minWidth: 0 }}>
            <b>{title}</b>
            <p className="tiny muted">{word} · marked done by {who}{doc ? <> · <Link href={`/knowledge/${doc.id}?church=${church.slug}`}>{doc.title}</Link>{!doc.approved && <span className="tag t-warn" style={{ marginLeft: 6 }}>Not approved yet</span>}</> : ''}</p>
          </div>
          {editing && (
            <div className="row" style={{ gap: 4 }}>
              <form action={moveStep}>{ids}{hidden('key', a.key)}{hidden('dir', 'up')}
                <button className="btn sm" type="submit" aria-label={`Move ${title} earlier`} disabled={first}>↑</button></form>
              <form action={moveStep}>{ids}{hidden('key', a.key)}{hidden('dir', 'down')}
                <button className="btn sm" type="submit" aria-label={`Move ${title} later`} disabled={last}>↓</button></form>
              <form action={removeStep}>{ids}{hidden('key', a.key)}
                <button className="btn sm" type="submit" aria-label={`Remove ${title}`}>Remove</button></form>
            </div>
          )}
        </div>
        {editing && (
          <details>
            <summary className="tiny">Edit this step</summary>
            <form action={updateStep} className="row" style={{ marginTop: 'var(--mf-space-2)', alignItems: 'end' }}>
              {ids}{hidden('key', a.key)}
              <input type="text" name="title" defaultValue={title} aria-label="Step title" required style={{ flex: '2 1 220px' }} />
              <KindSelect value={a.kind} label="Kind of step" />
              <RecordSelect value={a.record} label="Document it teaches" />
              <button className="btn sm" type="submit">Save step</button>
            </form>
          </details>
        )}
      </li>
    );
  };

  const all = definition.stages.flatMap((s) => s.activities.map((a) => a.key));
  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectives} active="admin"
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <div style={{ display: 'grid', gap: 'var(--mf-space-5)', maxWidth: 980 }}>
        <Link className="small" href={`/?church=${church.slug}&view=admin#pathways`}>← Pathways</Link>
        <header style={{ display: 'grid', gap: 'var(--mf-space-2)' }}>
          <p className="eyebrow">{pathway.is_foundation ? 'Church-wide foundations' : `${pathway.role} · ${pathway.ministry}`}</p>
          <h2 className="h">{pathway.name}</h2>
          <details className="small">
            <summary className="muted" style={{ cursor: 'pointer' }}>Rename</summary>
            <form action={renamePathway} className="row" style={{ marginTop: 'var(--mf-space-2)' }}>
              <input type="hidden" name="church" value={church.slug} /><input type="hidden" name="pathway" value={pathway.id} />
              <input type="text" name="name" defaultValue={pathway.name} aria-label="Pathway name" required maxLength={80} style={{ flex: '1 1 260px', width: 'auto' }} />
              <button className="btn sm" type="submit">Save name</button>
            </form>
          </details>
          <div className="row">
            {pathway.archived && <span className="tag t-n">Archived · nobody new can join</span>}
            {draft ? <span className="tag t-warn">Editing draft · version {draft.version}</span> : <span className="tag t-good">Published · version {shown.version}</span>}
            {latestPublished && <span className="small muted">{latestPublished.on_it} {latestPublished.on_it === 1 ? 'person is' : 'people are'} on version {latestPublished.version}</span>}
          </div>
        </header>
        {sp.err && <p className="notice danger" role="alert">{sp.err}</p>}
        {sp.ok && <p className="notice" role="status" style={{ background: 'var(--mf-success-bg)', color: 'var(--mf-success)' }}>{sp.ok}</p>}

        {canBuild && !pathway.archived && (
          <section className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
            {draft ? (
              <>
                <p className="small">Changes go into version {draft.version}. People on the pathway don’t see anything until you publish, and then only people who start after that get it. You can move everyone across afterwards.</p>
                <form action={publishFromStudio} className="row">{ids}{hidden('version', draft.id)}
                  <button className="btn pri" type="submit">Publish version {draft.version}</button>
                  <Link className="btn" href={`${self}&preview=1#preview`}>Preview as a volunteer</Link>
                </form>
              </>
            ) : (
              <form action={startDraft} className="row">{ids}
                <button className="btn pri" type="submit">Edit this pathway</button>
                <Link className="btn" href={`${self}&preview=1#preview`}>Preview as a volunteer</Link>
                <span className="small muted">Editing starts a new draft version; people already on it keep theirs.</span>
              </form>
            )}
          </section>
        )}

        {olderWithPeople.length > 0 && latestPublished && canBuild && (
          <section className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)', borderColor: 'var(--mf-caution)' }}>
            <h3>People on an earlier version</h3>
            {olderWithPeople.map((v) => (
              <form key={v.id} action={moveEveryone} className="row" style={{ justifyContent: 'space-between' }}>
                {ids}{hidden('from', v.id)}{hidden('to', latestPublished.id)}
                <span className="small">{v.on_it} {v.on_it === 1 ? 'person is' : 'people are'} on version {v.version}. Moving them keeps everything they’ve done; steps that are new to them appear in their journey.</span>
                <button className="btn sm" type="submit">Move {v.on_it === 1 ? 'them' : `all ${v.on_it}`} to version {latestPublished.version}</button>
              </form>
            ))}
          </section>
        )}

        <section id="steps" className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-4)' }} aria-label="Stages and steps">
          {definition.stages.map((st, si) => (
            <div key={st.key}>
              <p className="eyebrow">{st.name}</p>
              {st.description && <p className="tiny muted">{st.description}</p>}
              {st.activities.length ? (
                <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {st.activities.map((a, ai) => <Step key={a.key} a={a} first={si === 0 && ai === 0} last={a.key === all.at(-1)} />)}
                </ol>
              ) : <p className="tiny muted" style={{ padding: 'var(--mf-space-2) 0' }}>No steps in this stage{pathway.is_foundation ? '' : '. The church-wide foundations may cover it'}.</p>}
              {editing && (
                <form action={addStep} className="row" style={{ marginTop: 'var(--mf-space-2)', alignItems: 'end' }}>
                  {ids}{hidden('stage', st.key)}
                  <input type="text" name="title" placeholder={`Add a step to ${st.name}`} aria-label={`New step in ${st.name}`} required style={{ flex: '2 1 220px' }} />
                  <KindSelect label={`Kind of new step in ${st.name}`} />
                  <RecordSelect label={`Document for new step in ${st.name}`} />
                  <button className="btn sm" type="submit">Add</button>
                </form>
              )}
            </div>
          ))}
        </section>

        {sp.preview && (
          <section id="preview" style={{ display: 'grid', gap: 'var(--mf-space-3)' }} aria-label="Preview">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3>What a volunteer sees on their first day</h3>
              <Link className="small" href={self}>Close preview</Link>
            </div>
            <p className="tiny muted">This is the volunteer screen itself, showing version {shown.version}, for a made-up volunteer called Alex. Their church-wide foundations come first; everything else opens as they go.</p>
            <JourneyHome churchSlug={church.slug} churchName={church.branding.displayName ?? church.name} me="Alex" preview
              j={{ id: 'preview', pathway: pathway.name, ministry: pathway.ministry, role: pathway.role, answer: 'accepted', mentor: null, leader: null, ready: false, shadow: null, steps: preview }} />
          </section>
        )}

        <section className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
          <h3>Versions</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {versions.map((v) => (
              <li key={v.id} className="row" style={{ justifyContent: 'space-between', padding: 'var(--mf-space-2) 0', borderTop: '1px solid var(--mf-line)' }}>
                <span>Version {v.version}{v.published_at ? <span className="tiny muted"> · published {v.published_at}</span> : ''}</span>
                <span className="row" style={{ gap: 6 }}>
                  <span className={`tag ${v.status === 'published' ? 't-good' : v.status === 'draft' ? 't-warn' : 't-n'}`}>{v.status === 'published' ? 'Published' : v.status === 'draft' ? 'Draft' : 'Archived'}</span>
                  {v.on_it > 0 && <span className="tag t-n">{v.on_it} on it</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {canBuild && (
          <section className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-4)' }}>
            {!pathway.is_foundation && roles.length > 0 && !pathway.archived && (
              <form action={duplicatePathway} className="row" style={{ alignItems: 'end' }}>
                {ids}
                <div style={{ flex: '1 1 220px' }}><label htmlFor="role">Copy this pathway for another role</label>
                  <select id="role" name="role" required defaultValue=""><option value="" disabled>Choose a role</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.ministry})</option>)}</select></div>
                <div style={{ flex: '1 1 200px' }}><label htmlFor="name">Name</label><input type="text" id="name" name="name" placeholder={`${pathway.name} (copy)`} /></div>
                <button className="btn" type="submit">Copy as a draft</button>
              </form>
            )}
            <form action={setPathwayArchived} className="row">
              {ids}{hidden('archive', pathway.archived ? '0' : '1')}
              <button className="btn" type="submit">{pathway.archived ? 'Restore this pathway' : 'Archive this pathway'}</button>
              <span className="small muted">{pathway.archived ? 'Leaders will be able to add people again.' : 'Nobody new can join. People already on it keep their journey and history.'}</span>
            </form>
          </section>
        )}
      </div>
    </ChurchShell>
  );
}
