// Runs SQL as a specific signed-in person, exactly as the app does: role "authenticated" with JWT claims,
// so row-level security and triggers apply. Every call runs in a transaction that is rolled back.
import pg from 'pg';

export const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://studio:studio@localhost:5432/missionform_test';

// Fictional people from supabase/seed.sql.
export const USERS = {
  dana: '00000000-0000-4000-8000-000000000001',   // Riverbend church admin
  ben: '00000000-0000-4000-8000-000000000002',    // Riverbend First Impressions leader
  maria: '00000000-0000-4000-8000-000000000003',  // Riverbend mentor
  jordan: '00000000-0000-4000-8000-000000000004', // Riverbend volunteer, enrolled, mentored by Maria
  elena: '00000000-0000-4000-8000-000000000005',  // Cedar Hill church admin
  sam: '00000000-0000-4000-8000-000000000006',    // volunteer at both churches, one login
};
export const CHURCH = { riverbend: '10000000-0000-4000-8000-000000000001', cedar: '10000000-0000-4000-8000-000000000002' };
export const PERSON = {
  dana: '20000000-0000-4000-8000-000000000001', ben: '20000000-0000-4000-8000-000000000002',
  maria: '20000000-0000-4000-8000-000000000003', jordan: '20000000-0000-4000-8000-000000000004',
  elena: '20000000-0000-4000-8000-000000000005',
};
export const ID = {
  riverbendFI: '12000000-0000-4000-8000-000000000001', cedarWorship: '12000000-0000-4000-8000-000000000003',
  riverbendCampus: '11000000-0000-4000-8000-000000000001',
  welcomeRecord: '30000000-0000-4000-8000-000000000001', cedarEmergency: '30000000-0000-4000-8000-000000000002',
  greeterV1: '51000000-0000-4000-8000-000000000001', jordanEnrollment: '60000000-0000-4000-8000-000000000001',
  greeterPathway: '50000000-0000-4000-8000-000000000001',
};

const pool = new pg.Pool({ connectionString: DB_URL, max: 4 });
export const end = () => pool.end();

// Sessions are second-factor verified (aal2) unless a test says otherwise.
export async function as(who, fn, { anon = false, aal = 'aal2' } = {}) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    if (anon) {
      await client.query('set local role anon');
    } else if (who !== 'owner') {
      await client.query('set local role authenticated');
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who] ?? who, role: 'authenticated', aal })]);
    }
    const q = async (sql, params = []) => (await client.query(sql, params)).rows;
    q.count = async (sql, params = []) => (await client.query(sql, params)).rowCount;
    q.try = async (sql, params = []) => {
      await client.query('savepoint s');
      try { const r = await client.query(sql, params); await client.query('release savepoint s'); return { ok: true, rows: r.rows, count: r.rowCount }; }
      catch (e) { await client.query('rollback to savepoint s'); return { ok: false, error: e.message, code: e.code }; }
    };
    return await fn(q);
  } finally {
    await client.query('rollback');
    client.release();
  }
}
