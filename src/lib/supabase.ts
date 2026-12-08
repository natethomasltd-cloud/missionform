import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';

// Supabase Auth is the production identity provider (MF-D-09). Only the project URL and the publishable
// (anon) key reach the app; both are public by design. Data access never goes through Supabase's API:
// it runs through Postgres as the signed-in user (MF-D-04), so row-level security is the only boundary.

export const supabaseUrl = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const supabaseKey = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const supabaseConfigured = () => Boolean(supabaseUrl() && supabaseKey());

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(supabaseUrl(), supabaseKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // Server components can't set cookies; the proxy refreshes them on the next request.
        try { for (const { name, value, options } of list) store.set(name, value, options); } catch {}
      },
    },
  });
}
