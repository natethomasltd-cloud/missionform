import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { Church } from '@/lib/church';
import { signOut } from '@/app/actions';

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

export function churchStyle(c: Church): CSSProperties {
  const { primary, primaryDark, accent } = c.branding;
  return {
    ...(primary ? { '--church': `light-dark(${primary}, ${primaryDark ?? primary})` } : {}),
    ...(accent ? { '--church-accent': accent } : {}),
  } as CSSProperties;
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



export function ChurchShell({ church, churches, perspectives, active, devNote, children }: {
  church: Church; churches: Church[]; perspectives: Perspective[]; active: string; devNote?: string; children: ReactNode;
}) {
  const name = church.branding.displayName ?? church.name;
  return (
    <div data-church={church.slug} style={churchStyle(church)}>
      <MissionFormBar note={devNote} signedIn />
      <nav className="tabs" aria-label="Perspective">
        <span className="church">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="13" fill="var(--church)" /></svg>
          {name}
        </span>
        <div style={{ display: 'flex', gap: 4 }} id="tabs">
          {perspectives.map((p) => (
            <Link key={p.key} href={`/?church=${church.slug}&view=${p.key}`} aria-current={p.key === active ? 'page' : undefined}>{p.label}</Link>
          ))}
        </div>
        {churches.length > 1 && (
          <div className="row" style={{ marginLeft: 'auto', paddingBottom: 10 }} aria-label="Your churches">
            {churches.filter((c) => c.id !== church.id).map((c) => (
              <Link key={c.id} className="btn sm" href={`/?church=${c.slug}`}>Switch to {c.branding.displayName ?? c.name}</Link>
            ))}
          </div>
        )}
      </nav>
      <main>{children}</main>
      <footer style={{ textAlign: 'center', padding: '0 16px 32px' }} className="tiny muted">{name} Playbook · Built with MissionForm</footer>
    </div>
  );
}
