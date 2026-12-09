import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { Church } from '@/lib/church';
import { signOut } from '@/app/actions';
import { brand, brandStyle } from '@/lib/brand';
import { Suspense } from 'react';
import { ListLimit } from './list-limit';

// The prototype's shell (reference/riverbend): MissionForm bar, church name with perspective tabs, one working
// view, and the discreet "Built with MissionForm" footer. The church's colours come from its configuration.

export const MissionFormMark = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size * 0.81} viewBox="0 0 123.56 100" aria-hidden="true">
    <path fill="#F5F4F0" d="M28.9 7.8L12.3 21.5L0.3 77.8L1.3 86.4L11.7 92.2L40.1 92.2L43.8 74.4L19.9 74.4L19 73.3L29 26.7L30.3 25.6L54.2 25.6L58 7.8ZM93.9 92.2L111.3 78.5L123.2 22.2L122.5 14.2L111.9 7.8L83.5 7.8L79.7 25.6L103.7 25.6L104.5 26.7L94.6 73.3L93.3 74.4L69.3 74.4L65.6 92.2Z" />
    <path fill="#FF5C28" d="M81.3 0L60 100L42.3 100L63.5 0Z" />
  </svg>
);

export function MissionFormBar({ note, signedIn = false }: { note?: string; signedIn?: boolean }) {
  return (
    <div className="rb" role="region" aria-label="MissionForm">
      <span className="mf"><MissionFormMark />MissionForm</span>
      {note && <span className="note">{note}</span>}
      <span className="sp" />
      {signedIn && <form action={signOut}><button type="submit">Sign out</button></form>}
    </div>
  );
}

// The church's colour (or MissionForm orange where no church is set), made AA-safe in src/lib/brand.ts.
export function churchStyle(c: Church): CSSProperties {
  return brandStyle(brand(c.branding.primary ?? c.branding.accent));
}

export type Perspective = { key: string; label: string };

// The prototype's perspectives, shown only to people who hold that role here.
export function perspectivesFor(roles: string[]): Perspective[] {
  const has = (...r: string[]) => r.some((x) => roles.includes(x));
  return [
    { key: 'journey', label: 'The journey' },
    { key: 'volunteer', label: 'Volunteer' },
    ...(has('mentor', 'ministry_leader', 'staff', 'church_admin') ? [{ key: 'mentor', label: 'Mentor' }] : []),
    ...(has('ministry_leader', 'staff', 'church_admin') ? [{ key: 'leader', label: 'Ministry leader' }] : []),
    ...(has('church_admin') ? [{ key: 'admin', label: 'Administrator' }] : []),
  ];
}



// MF-DES-001 frame (MF-D-22): charcoal sidebar with the church's mark and name, perspectives as navigation, the
// church's accent on what matters, and "Built with MissionForm" small at the bottom.
export function ChurchShell({ church, churches, perspectives, active, devNote, children }: {
  church: Church; churches: Church[]; perspectives: Perspective[]; active: string; devNote?: string; children: ReactNode;
}) {
  const name = church.branding.displayName ?? church.name;
  return (
    <div data-church={church.slug} style={churchStyle(church)} className="frame">
      <aside className="side-nav" aria-label={name}>
        <div className="sn-who">
          <div className="church-mark" aria-hidden="true">{church.logo ? <img src={church.logo} alt="" /> : name.replace(/[^A-Za-z]/g, '').slice(0, 1)}</div>
          <span><b>{name}</b>{devNote && <span>{devNote}</span>}</span>
        </div>
        <nav aria-label="Perspective">
          {perspectives.map((p) => (
            <Link key={p.key} href={`/?church=${church.slug}&view=${p.key}`} aria-current={p.key === active ? 'page' : undefined}>{p.label}</Link>
          ))}
        </nav>
        <div className="foot">
          {churches.filter((c) => c.id !== church.id).map((c) => (
            <Link key={c.id} href={`/?church=${c.slug}`}>Switch to {c.branding.displayName ?? c.name}</Link>
          ))}
          <form action={signOut}><button type="submit">Sign out</button></form>
          <span className="sn-mf"><MissionFormMark size={16} />MissionForm</span>
        </div>
      </aside>
      <div className="frame-main">
        <main>{children}</main>
        <Suspense fallback={null}><ListLimit /></Suspense>
        <footer className="frame-foot">{name} Playbook · Built with MissionForm</footer>
      </div>
    </div>
  );
}
