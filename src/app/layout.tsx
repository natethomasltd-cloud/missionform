import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'MissionForm', description: 'Ministry Knowledge and Ministry Playbook' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
