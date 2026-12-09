import type { ReactNode } from 'react';

// MF-DES-001 building blocks (styles in src/app/ui.css). Use these for every new screen and section.

export function PageHead({ eyebrow, title, lede, actions }: { eyebrow?: ReactNode; title: ReactNode; lede?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

export function Section({ id, title, meta, intro, children, className = '' }: {
  id?: string; title: ReactNode; meta?: ReactNode; intro?: ReactNode; children?: ReactNode; className?: string;
}) {
  const hid = id ? `${id}-h` : undefined;
  return (
    <section id={id} className={`card sec ${className}`.trim()} aria-labelledby={hid}>
      <div className="sec-head"><h3 id={hid}>{title}</h3>{meta && <span className="meta">{meta}</span>}</div>
      {intro && <p className="sec-intro">{intro}</p>}
      {children}
    </section>
  );
}
