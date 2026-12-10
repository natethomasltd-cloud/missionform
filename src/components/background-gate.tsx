'use client';
import { useEffect, useRef } from 'react';

// 0032 (MF-D-43): before someone starts a pathway in a ministry that works with children, they fill out the
// background check. The words are the church's own, approved by a named admin. Opening the link is a plain new
// tab on their phone: MissionForm never sees inside the check, so the person says when they've filled it out.
export function BackgroundGate({ label, url, note, church, enrollment, action }: {
  label: string; url: string; note: string | null; church: string; enrollment: string; action: (form: FormData) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <>
      <div className="card pad stack-sm" role="status">
        <p className="m0"><b>Before you start: the background check</b></p>
        <p className="small muted m0">Your steps open once you’ve filled it out.</p>
        <button type="button" className="btn sm pri" onClick={() => ref.current?.showModal()}>Fill it out</button>
      </div>
      <dialog ref={ref} className="mf-dialog mf-dialog-narrow" aria-labelledby={`bg-${enrollment}`}>
        <div className="mf-dialog-head">
          <h2 id={`bg-${enrollment}`} className="m0">Before you get started</h2>
          <form method="dialog"><button className="btn sm" aria-label="Close">Close</button></form>
        </div>
        <div className="mf-dialog-body stack">
          <p className="m0">We need you to complete a background check.</p>
          {note && note.split(/\n{2,}/).map((para, i) => <p key={i} className="m0">{para}</p>)}
          <div className="stack-sm">
            <p className="small m0"><b>Fill out the background check to continue.</b></p>
            <a className="btn pri" href={url} target="_blank" rel="noopener noreferrer">Go to {label.toLowerCase().startsWith('background') ? 'background check' : label}</a>
            <p className="tiny muted m0">It opens in a new tab. Come back here when you’re done.</p>
          </div>
          <form action={action}>
            <input type="hidden" name="church" value={church} /><input type="hidden" name="enrollment" value={enrollment} />
            <button className="btn" type="submit">I’ve filled it out</button>
          </form>
        </div>
      </dialog>
    </>
  );
}
