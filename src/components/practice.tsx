'use client';
import { useState } from 'react';

// "A real situation" from the prototype's lesson (sLesson): pick an answer, read why. Practice, not a test:
// the choice lives only on this screen and is never sent anywhere or scored.
export function Practice({ question, options }: { question: string; options: { text: string; note?: string; best?: boolean }[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="lsec">
      <h4>A real situation</h4>
      <p><b>{question}</b></p>
      <div role="group" aria-label="Choose what you would do">
        {options.map((o, i) => (
          <button key={i} type="button" className={`opt${picked === i ? (o.best ? ' sel ok' : ' sel no') : ''}`} aria-pressed={picked === i} onClick={() => setPicked(i)}>
            {o.text}
            {picked === i && o.note && <span className="small" style={{ display: 'block', marginTop: 6 }}>{o.best ? 'How we do it here. ' : 'Worth another look. '}{o.note}</span>}
          </button>
        ))}
      </div>
      <p className="tiny muted" style={{ marginTop: 8 }}>This is practice, not a test. Nothing is scored or saved.</p>
    </div>
  );
}
