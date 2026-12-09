import 'server-only';
import pg from 'pg';
import type { Session } from './session';

// The pool is private to this module. The only way to query is withUser(), which runs every statement
// as role "authenticated" with the signed-in user's claims, so row-level security applies to everything.
// There is deliberately no exported raw query function: a privileged path can't be reached by accident.
const globalForPool = globalThis as unknown as { __mfPool?: pg.Pool };
// Hosted databases are reached over TLS with the provider's CA verified (DATABASE_CA_CERT, PEM; public, not a
// secret). Local Postgres has no TLS. There is no "skip verification" mode.
// A hosted database without the CA is refused outright (fail closed), never reached in plain text.
const dbHost = (() => { try { return new URL(process.env.DATABASE_URL?.trim() ?? '').hostname; } catch { return ''; } })();
const tlsMissing = !!dbHost && !['localhost', '127.0.0.1', '::1'].includes(dbHost) && !process.env.DATABASE_CA_CERT?.trim();
function ssl(): pg.PoolConfig['ssl'] {
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim();
  return ca ? { ca, rejectUnauthorized: true } : undefined;
}
const pool = globalForPool.__mfPool ?? new pg.Pool({
  connectionString: process.env.DATABASE_URL?.trim().replace(/[?&]sslmode=[^&]*/, ''),
  ssl: ssl(),
  max: process.env.VERCEL ? 3 : 10,       // serverless instances each hold a small pool behind Supabase's pooler
  idleTimeoutMillis: 10_000,
});
if (process.env.NODE_ENV !== 'production') globalForPool.__mfPool = pool;
// An idle connection dropped by the server (restart, failover, idle timeout) must not take the process down.
// The pool discards the client; the next query opens a fresh one.
if (!pool.listenerCount('error')) pool.on('error', (e) => console.error('database pool: idle client error:', e.message));

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

export class DbError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

// Turns database rule violations into plain sentences the UI can show.
function plain(e: unknown): DbError {
  const err = e as { message?: string; code?: string };
  const msg = err.message ?? 'Something went wrong';
  if (err.code === '42501' && /row-level security/.test(msg)) return new DbError('You don’t have permission to do that.', err.code);
  if (err.code === '23505') return new DbError('That already exists.', err.code);
  if (err.code === '23503') return new DbError('That refers to something that doesn’t exist or isn’t yours.', err.code);
  return new DbError(msg, err.code);
}

// The app's login must be able to act only as a signed-in person (0024, MF-D-35): never a superuser, never a role
// that bypasses row-level security, never the owner of tables. Checked once per process. A production deployment
// refuses to run on anything else; other environments log it until the login is switched to mf_app.
let loginChecked: Promise<string | null> | null = null;
async function privilegedLogin(client: pg.PoolClient): Promise<string | null> {
  const { rows: [r] } = await client.query(`select session_user as login, r.rolsuper, r.rolbypassrls,
      exists (select 1 from pg_class c where c.relowner = r.oid and c.relkind = 'r') as owns
    from pg_roles r where r.rolname = session_user`);
  return r && (r.rolsuper || r.rolbypassrls || r.owns) ? `the database login "${r.login}" is privileged (superuser, bypasses row-level security, or owns tables); use mf_app` : null;
}

export async function withUser<T>(session: Session, fn: (q: Query) => Promise<T>): Promise<T> {
  if (tlsMissing) throw new DbError('DATABASE_CA_CERT is required for a hosted database. TLS is verified, never skipped.');
  const client = await pool.connect();
  loginChecked ??= privilegedLogin(client).then((problem) => {
    if (problem && process.env.MF_ENVIRONMENT !== 'production') console.warn(`security: ${problem}`);
    return problem;
  }, () => null);
  const problem = await loginChecked;
  if (problem && process.env.MF_ENVIRONMENT === 'production') { client.release(); throw new DbError(`Refusing to run: ${problem}.`); }
  try {
    await client.query('begin');
    await client.query('set local role authenticated');
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: session.userId, role: 'authenticated', aal: session.aal }),
    ]);
    // One connection per transaction runs one statement at a time; queue calls so Promise.all is safe.
    let chain: Promise<unknown> = Promise.resolve();
    const q: Query = (sql, params = []) => {
      const run = chain.then(() => client.query(sql, params));
      chain = run.catch(() => {});
      return run.then((r) => r.rows);
    };
    const result = await fn(q);
    await client.query('commit');
    return result;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw plain(e);
  } finally {
    client.release();
  }
}
