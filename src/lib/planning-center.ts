import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { withUser } from './db';
import type { Session } from './session';
import { sealTokens } from './token-vault';

// Planning Center OAuth (authorization code with PKCE), as documented at
// api.planningcenteronline.com/docs/overview/authentication (checked 2026-12-09).
// One OAuth application for every church; its client ID and secret come only from the environment.
const BASE = 'https://api.planningcenteronline.com';
// openid: the organization's ID and name come back from /oauth/userinfo, so the connection is keyed to the
// right organization. people: workflows and cards live in the People API (MF-D-36). Reading Services teams
// and schedules (MF-021) needs `services`; a church connected before it reconnects once.
export const PCO_SCOPES = ['openid', 'people', 'services'] as const;
const USER_AGENT = 'MissionForm (Planning Center integration)';

export const PCO_STATE_COOKIE = 'mf_pco_oauth';
export const PCO_STATE_MAX_AGE = 10 * 60; // seconds
export type PcoState = { state: string; verifier: string; churchId: string; slug: string; userId: string; iat: number };

function client() {
  const id = process.env.PCO_CLIENT_ID?.trim();
  const secret = process.env.PCO_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new Error('Planning Center isn’t set up on this server yet (PCO_CLIENT_ID and PCO_CLIENT_SECRET).');
  return { id, secret };
}

// The callback lives at /api/auth/pco/callback on whichever origin the request came in on. Planning Center
// accepts it only if that exact address is registered on the OAuth application.
export const redirectUri = (origin: string) => `${origin}/api/auth/pco/callback`;

export function newState(churchId: string, slug: string, userId: string): PcoState {
  return { state: randomBytes(24).toString('base64url'), verifier: randomBytes(48).toString('base64url'), churchId, slug, userId, iat: Date.now() };
}

export function authorizeUrl(origin: string, s: PcoState): string {
  const u = new URL(`${BASE}/oauth/authorize`);
  u.searchParams.set('client_id', client().id);
  u.searchParams.set('redirect_uri', redirectUri(origin));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', PCO_SCOPES.join(' '));
  u.searchParams.set('state', s.state);
  u.searchParams.set('code_challenge', createHash('sha256').update(s.verifier).digest('base64url'));
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('prompt', 'select_account');
  return u.toString();
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number; created_at: number; scope?: string; token_type?: string };
type UserInfo = { sub: string; organization_id: number | string; organization_name?: string };

async function pco<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...init.headers }, cache: 'no-store' });
  if (!res.ok) {
    // Status only: Planning Center's error bodies can echo the request, and nothing secret goes to the logs.
    console.error(`planning center: ${init.method ?? 'GET'} ${path} returned ${res.status}`);
    throw new Error(res.status === 401 || res.status === 400
      ? 'Planning Center didn’t accept the sign-in. Try connecting again.'
      : `Planning Center couldn’t complete the connection (status ${res.status}). Try again in a few minutes.`);
  }
  return (await res.json()) as T;
}

// Exchanges the code for tokens, finds the organization, encrypts the tokens and stores the connection
// as the signed-in admin. The database checks the person is a church admin with a second factor.
export async function completeConnection(session: Session, origin: string, code: string, s: PcoState) {
  const { id, secret } = client();
  const tokens = await pco<TokenResponse>('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: id, client_secret: secret,
      redirect_uri: redirectUri(origin), code_verifier: s.verifier }),
  });
  if (!tokens.access_token || !tokens.refresh_token) throw new Error('Planning Center didn’t return a complete connection. Try connecting again.');
  const me = await pco<UserInfo>('/oauth/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!me.organization_id) throw new Error('Planning Center didn’t say which organization this is. Try connecting again.');

  const issued = (tokens.created_at ? tokens.created_at * 1000 : Date.now());
  const { ciphertext, keyVersion } = sealTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token, created_at: tokens.created_at, expires_in: tokens.expires_in });
  const scopes = (tokens.scope ?? PCO_SCOPES.join(' ')).split(/\s+/).filter(Boolean);
  await withUser(session, (q) => q(`select connect_planning_center($1, $2, $3, $4, $5, $6, $7, $8)`, [
    s.churchId, String(me.organization_id), me.organization_name ?? null, scopes,
    new Date(issued + (tokens.expires_in ?? 7200) * 1000), new Date(issued + 90 * 24 * 60 * 60 * 1000),
    ciphertext, keyVersion,
  ]));
  return { orgName: me.organization_name ?? 'Planning Center' };
}

export type PcoConnection = { external_org_name: string | null; status: string; connected_at: string } | null;
export async function planningCenterConnection(session: Session, churchId: string): Promise<PcoConnection> {
  const [c] = await withUser(session, (q) => q<NonNullable<PcoConnection>>(
    `select external_org_name, status, connected_at from integration_connections where church_id = $1 and provider = 'planning_center'`, [churchId]));
  return c ?? null;
}

export async function isChurchAdmin(session: Session, churchId: string): Promise<boolean> {
  const [r] = await withUser(session, (q) => q<{ ok: boolean }>(`select has_role($1, array['church_admin']) as ok`, [churchId]));
  return !!r?.ok;
}
