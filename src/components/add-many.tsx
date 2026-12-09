'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

// Several names in one save (teams, roles). Enter moves to a new line instead of saving, so a leader can type
// "Greeter ⏎ Door holder ⏎ Parking" and press Add once. Every line is a `name` field; blank lines are ignored.
export function AddMany({ action, keep, noun, plural, placeholder, label, children }: {
  action: (form: FormData) => void | Promise<void>; keep: string; noun: string; plural: string;
  placeholder: string; label: string; children?: ReactNode;
}) {
  const [rows, setRows] = useState(['']);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focusNext = useRef<number | null>(null);
  useEffect(() => { if (focusNext.current !== null) { refs.current[focusNext.current]?.focus(); focusNext.current = null; } }, [rows]);
  const filled = rows.filter((r) => r.trim()).length;
  const set = (i: number, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? v : r)));
  const addRow = (after: number) => { focusNext.current = after + 1; setRows((rs) => [...rs.slice(0, after + 1), '', ...rs.slice(after + 1)]); };
  const drop = (i: number) => { focusNext.current = Math.max(0, i - 1); setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [''])); };

  return (
    <form action={action} className="add-many" data-keep={keep}>
      {children}
      {rows.map((r, i) => (
        <div key={i} className="add-many-row">
          <input type="text" name="name" value={r} ref={(el) => { refs.current[i] = el; }}
            placeholder={i === 0 ? placeholder : `Another ${noun}`} aria-label={rows.length > 1 ? `${label}, line ${i + 1}` : label}
            enterKeyHint="next" required={i === 0 && filled === 0}
            onChange={(e) => set(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) { e.preventDefault(); if (r.trim()) addRow(i); }
              if (e.key === 'Backspace' && !r && rows.length > 1) { e.preventDefault(); drop(i); }
            }} />
          {rows.length > 1 && <button type="button" className="btn sm ghost" aria-label={`Remove line ${i + 1}`} onClick={() => drop(i)}>✕</button>}
        </div>
      ))}
      <div className="add-many-actions">
        <button type="button" className="btn sm ghost" onClick={() => addRow(rows.length - 1)}>+ Another {noun}</button>
        <button className="btn sm" type="submit">{filled > 1 ? `Add ${filled} ${plural}` : `Add ${noun}`}</button>
      </div>
    </form>
  );
}

// Keeps the page where it was after a save in this section. Before a form inside it submits, remember where that
// form (or, if it will disappear, the page) sat on screen; after the page comes back, put it there again and, for an
// add form, put the cursor back in it so the next one can be typed straight away.
const KEY = 'mf-keep-place';
export function KeepPlace({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const path = usePathname(); const params = useSearchParams();
  useEffect(() => {
    const el = box.current; if (!el) return;
    const remember = (e: Event) => {
      const form = e.target as HTMLFormElement;
      const keep = form.dataset.keep;
      try { sessionStorage.setItem(KEY, JSON.stringify({ keep, top: keep ? form.getBoundingClientRect().top : null, y: window.scrollY, at: Date.now() })); } catch { /* storage can be unavailable */ }
    };
    el.addEventListener('submit', remember, true);
    return () => el.removeEventListener('submit', remember, true);
  }, []);
  useEffect(() => {
    let saved: { keep?: string; top: number | null; y: number; at: number } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); sessionStorage.removeItem(KEY); } catch { return; }
    if (!saved || Date.now() - saved.at > 15000) return;
    const s = saved;
    const failed = params.has('err');   // an error shows at the top of the page: go there so it's seen
    const put = () => {
      if (failed) { window.scrollTo({ top: 0, behavior: 'instant' }); return; }
      const form = s.keep ? box.current?.querySelector<HTMLFormElement>(`form[data-keep="${CSS.escape(s.keep)}"]`) : null;
      if (form && s.top !== null) window.scrollTo({ top: window.scrollY + form.getBoundingClientRect().top - s.top, behavior: 'instant' });
      else window.scrollTo({ top: s.y, behavior: 'instant' });
      form?.querySelector<HTMLInputElement>('input[type=text]')?.focus({ preventScroll: true });
    };
    // After the router's own scroll handling for this navigation.
    requestAnimationFrame(() => requestAnimationFrame(put));
  }, [path, params]);
  return <div ref={box}>{children}</div>;
}
