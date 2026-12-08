import type { Lesson } from '@/lib/knowledge';

// A lesson in the prototype's seven-part structure (reference/riverbend, sLesson), for reviewers and editors.
// The volunteer's own lesson screen, with the scenario to tap through and the reflection box, is MF-016.
export function LessonView({ l }: { l: Lesson }) {
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      {l.why && <div className="lsec"><h4>Why this matters</h4><p className="small">{l.why}</p></div>}
      {l.heart && <div className="lsec"><h4>The heart behind it</h4><p className="small">{l.heart}</p></div>}
      {!!l.how?.length && <div className="lsec"><h4>How we do it here</h4><ol className="small" style={{ margin: 0, paddingLeft: 20 }}>{l.how.map((h, i) => <li key={i} style={{ marginBottom: 6 }}>{h}</li>)}</ol></div>}
      {l.practice && <div className="lsec"><h4>What this looks like</h4><p className="small">{l.practice}</p></div>}
      {l.scenario && (
        <div className="lsec"><h4>A real situation</h4>
          <p className="small"><b>{l.scenario.question}</b></p>
          <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 20 }}>
            {l.scenario.options.map((o, i) => <li key={i} style={{ marginBottom: 8 }}>{o.text}{o.best && <span className="tag t-good" style={{ marginLeft: 8, height: 22 }}>How we do it</span>}<div className="tiny muted">{o.note}</div></li>)}
          </ul>
          <p className="tiny muted" style={{ marginTop: 8 }}>This is practice, not a test. Nothing is scored.</p>
        </div>
      )}
      {l.reflect && <div className="lsec"><h4>Reflect</h4><p className="small">{l.reflect}</p></div>}
    </div>
  );
}

const area = { minHeight: 90 };
export function LessonFields({ l }: { l: Lesson }) {
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <input type="hidden" name="kind" value="lesson" />
      <div><label htmlFor="why">Why this matters</label><textarea id="why" name="why" defaultValue={l.why ?? ''} style={area} /></div>
      <div><label htmlFor="heart">The heart behind it</label><textarea id="heart" name="heart" defaultValue={l.heart ?? ''} style={area} /></div>
      <div><label htmlFor="how">How we do it here <span className="muted" style={{ fontWeight: 500 }}>(one step per line)</span></label><textarea id="how" name="how" defaultValue={(l.how ?? []).join('\n')} style={{ minHeight: 120 }} /></div>
      <div><label htmlFor="practice">What this looks like</label><textarea id="practice" name="practice" defaultValue={l.practice ?? ''} style={area} /></div>
      <div><label htmlFor="reflect">Reflect</label><textarea id="reflect" name="reflect" defaultValue={l.reflect ?? ''} style={{ minHeight: 60 }} /></div>
      {l.scenario && <p className="tiny muted">The “real situation” carries over unchanged. Editing it comes with the pathway studio (MF-015).</p>}
    </div>
  );
}
