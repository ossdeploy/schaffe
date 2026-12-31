/**
 * Full OIDC flow against an in-test OpenID Provider (Keycloak-shaped): login → IdP authorize → callback
 * (state + nonce + PKCE S256) → session → /api/me, groups → schaffe_hr, RP-initiated logout, bearer access tokens.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cookieHeader, cookiesFrom, CSRF, hasLiveEnv, testApp } from '../helpers/app.js';
import { createKnex } from '../../src/lib/sessions.js';
import { startFakeOidc, type FakeOidc, type FakeUser } from '../helpers/fake-oidc.js';

const HR_USER: FakeUser = { sub: 'kc-hr-1', email: 'HR.Admin@blackforest-sensors.example', name: 'Lena Hoffmann', groups: ['/schaffe-hr', 'other'] };
const OWNER: FakeUser = { sub: 'kc-owner', email: 'owner@admin-test.example', name: 'Owner', groups: ['tenant_owner'] };
const GRANTS = '/api/admin/role-grants';
const STRANGER: FakeUser = { sub: 'kc-x-2', email: 'stranger@elsewhere.example', name: 'Stranger', groups: [] };

describe.skipIf(!hasLiveEnv)('OIDC login (fake IdP + live stack)', () => {
  let idp: FakeOidc;
  let app: FastifyInstance;

  beforeAll(async () => {
    idp = await startFakeOidc();
    app = await testApp({
      AUTH_MODE: 'oidc',
      OIDC_ISSUER: idp.issuer,
      OIDC_CLIENT_ID: idp.clientId,
      OIDC_CLIENT_SECRET: idp.clientSecret,
      OIDC_DISPLAY_NAME: 'OSS Deploy',
      PUBLIC_BASE_URL: 'http://localhost:6744',
    });
  });
  afterAll(async () => {
    await app?.close();
    await idp?.close();
  });

  /** Runs login → authorize → callback and returns the callback response + session cookie. */
  async function loginAs(user: FakeUser, returnTo = '/people') {
    idp.setUser(user);
    const login = await app.inject({ method: 'GET', url: `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}` });
    expect(login.statusCode).toBe(302);
    const authorizeUrl = new URL(login.headers.location as string);
    const txCookie = cookiesFrom(login);
    expect(txCookie.schaffe_oidc).toBeDefined();
    expect(String(login.headers['set-cookie'])).toMatch(/schaffe_oidc=.*Path=\/api\/auth\/callback.*HttpOnly/);

    const authorize = await fetch(authorizeUrl, { redirect: 'manual' });
    expect(authorize.status).toBe(302);
    const callbackUrl = new URL(authorize.headers.get('location')!);
    expect(callbackUrl.origin + callbackUrl.pathname).toBe('http://localhost:6744/api/auth/callback');

    const callback = await app.inject({
      method: 'GET',
      url: `${callbackUrl.pathname}${callbackUrl.search}`,
      headers: { cookie: cookieHeader(txCookie) },
    });
    return { authorizeUrl, callback, cookie: cookieHeader({ schaffe_session: cookiesFrom(callback).schaffe_session ?? '' }) };
  }

  it('GET /api/auth/config shows the SSO button label', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/config' });
    expect(res.json()).toEqual({ mode: 'oidc', displayName: 'OSS Deploy', loginUrl: '/api/auth/login' });
  });

  it('authorization request: code flow + PKCE S256 + state + nonce + configured scopes', async () => {
    const login = await app.inject({ method: 'GET', url: '/api/auth/login' });
    const url = new URL(login.headers.location as string);
    expect(url.origin + url.pathname).toBe(`${idp.issuer}/protocol/openid-connect/auth`);
    const p = url.searchParams;
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe('schaffe');
    expect(p.get('redirect_uri')).toBe('http://localhost:6744/api/auth/callback');
    expect(p.get('scope')).toBe('openid profile email');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('state')).toBeTruthy();
    expect(p.get('nonce')).toBeTruthy();
  });

  it('login → callback → /api/me with HR group → schaffe_hr, person matched by lower(email)', async () => {
    const { callback, cookie } = await loginAs(HR_USER, '/people/abc?tab=history');
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('http://localhost:6744/people/abc?tab=history');
    // PKCE: the token request carried the verifier
    expect(idp.tokenRequests.at(-1)?.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      sub: 'kc-hr-1',
      email: 'hr.admin@blackforest-sensors.example',
      name: 'Lena Hoffmann',
      role: 'schaffe_hr',
      groups: ['/schaffe-hr', 'other'],
      authMethod: 'session',
    });
    expect(me.json().personId).toMatch(/^[0-9a-f-]{36}$/);

    // the minted PostgREST JWT carries the role → writable view accepts HR (dry run via Prefer: tx=rollback is not
    // enabled, so just read something that needs a valid token)
    const rest = await app.inject({ method: 'GET', url: '/api/rest/people?limit=1&select=id', headers: { cookie } });
    expect(rest.statusCode).toBe(200);

    // RP-initiated logout with id_token_hint + post_logout_redirect_uri
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie, ...CSRF } });
    expect(out.statusCode).toBe(200);
    const end = new URL(out.json().redirectUrl);
    expect(end.origin + end.pathname).toBe(`${idp.issuer}/protocol/openid-connect/logout`);
    expect(end.searchParams.get('post_logout_redirect_uri')).toBe('http://localhost:6744/login');
    expect(end.searchParams.get('client_id')).toBe('schaffe');
    expect(end.searchParams.get('id_token_hint')?.split('.')).toHaveLength(3);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
  });

  it('user without person row and without groups → schaffe_employee, personId null', async () => {
    const { callback, cookie } = await loginAs(STRANGER, 'https://evil.example/');
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('http://localhost:6744/');
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.json()).toMatchObject({ sub: 'kc-x-2', personId: null, role: 'schaffe_employee', email: 'stranger@elsewhere.example' });
  });

  it('unverified e-mail is not linked to the person with that address', async () => {
    const { cookie } = await loginAs({ ...HR_USER, sub: 'kc-fake', groups: [], emailVerified: false });
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.json()).toMatchObject({ sub: 'kc-fake', personId: null, email: null, role: 'schaffe_employee' });
  });

  it('admin: HR by default, takes the role from themselves and back, grants others a role, loses it all with the admin right', async () => {
    const db = createKnex(process.env.DATABASE_URL!);
    const people = async (cookie: string) => (await app.inject({ method: 'GET', url: '/api/rest/people?limit=1&select=id', headers: { cookie } })).statusCode;
    const role = async (cookie: string) => (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json().role;
    const grant = (cookie: string, email: string, payload: unknown = { role: 'schaffe_hr' }) =>
      app.inject({ method: 'PUT', url: `${GRANTS}/${encodeURIComponent(email)}`, headers: { cookie, ...CSRF }, payload: payload as object });
    try {
      const { cookie: owner } = await loginAs(OWNER);
      const { cookie: member } = await loginAs({ ...STRANGER, groups: ['tenant_member'] });
      expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: owner } })).json()).toMatchObject({ role: 'schaffe_hr', isAdmin: true });
      expect(await people(owner)).toBe(200);
      expect(await people(member)).toBe(200);

      // only admins, only grantable roles, only with the CSRF header
      expect((await grant(member, STRANGER.email)).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: GRANTS, headers: { cookie: member } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: GRANTS })).statusCode).toBe(401);
      expect((await grant(owner, OWNER.email, { role: 'schaffe_admin' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'PUT', url: `${GRANTS}/${OWNER.email}`, headers: { cookie: owner }, payload: { role: 'schaffe_hr' } })).statusCode).toBe(403);

      expect((await grant(owner, OWNER.email, { role: 'schaffe_employee' })).statusCode).toBe(204);
      expect(await role(owner)).toBe('schaffe_employee');
      expect((await grant(owner, OWNER.email.toUpperCase())).statusCode).toBe(204);
      expect(await role(owner)).toBe('schaffe_hr');
      expect(await people(owner)).toBe(200);
      const { cookie: formerOwner } = await loginAs({ ...OWNER, groups: ['tenant_member'] });
      expect(await role(formerOwner)).toBe('schaffe_employee');

      // running sessions follow at once, in both directions
      expect((await grant(owner, STRANGER.email)).statusCode).toBe(204);
      expect(await role(member)).toBe('schaffe_hr');
      const list = await app.inject({ method: 'GET', url: GRANTS, headers: { cookie: owner } });
      expect(list.json()).toContainEqual(expect.objectContaining({ email: STRANGER.email, role: 'schaffe_hr', grantedBy: OWNER.email }));
      const revoke = () => app.inject({ method: 'DELETE', url: `${GRANTS}/${STRANGER.email}`, headers: { cookie: owner, ...CSRF } });
      expect((await revoke()).statusCode).toBe(204);
      expect(await role(member)).toBe('schaffe_employee');
      expect((await revoke()).statusCode).toBe(404);

      const log = await db('audit.change_log').where({ table_name: 'role_grants', actor_sub: 'oidc:kc-owner', actor_email: OWNER.email });
      expect(log.map((r: { operation: string }) => r.operation)).toEqual(expect.arrayContaining(['INSERT', 'DELETE']));
    } finally {
      await db('app_private.role_grants').whereIn('email', [OWNER.email, STRANGER.email]).delete();
      await db.destroy();
    }
  });

  it('OIDC_GROUPS_ALLOWED keeps other users out, also with a bearer token', async () => {
    const env = app.schaffe.env;
    env.OIDC_GROUPS_ALLOWED = 'staff';
    try {
      const { callback } = await loginAs(STRANGER);
      expect(callback.headers.location).toBe('http://localhost:6744/login?error=not_allowed');
      const token = await idp.accessToken(STRANGER);
      expect((await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
      expect((await loginAs(OWNER)).callback.headers.location).toBe('http://localhost:6744/people');
    } finally {
      env.OIDC_GROUPS_ALLOWED = undefined;
    }
  });

  it('callback without the transaction cookie / with a forged state fails safely', async () => {
    idp.setUser(HR_USER);
    const login = await app.inject({ method: 'GET', url: '/api/auth/login' });
    const authorize = await fetch(new URL(login.headers.location as string), { redirect: 'manual' });
    const cb = new URL(authorize.headers.get('location')!);

    const noCookie = await app.inject({ method: 'GET', url: `${cb.pathname}${cb.search}` });
    expect(noCookie.statusCode).toBe(302);
    expect(noCookie.headers.location).toBe('http://localhost:6744/login?error=login_expired');
    expect(cookiesFrom(noCookie).schaffe_session).toBeUndefined();

    const forged = new URL(cb);
    forged.searchParams.set('state', 'attacker-state');
    const wrongState = await app.inject({
      method: 'GET',
      url: `${forged.pathname}${forged.search}`,
      headers: { cookie: cookieHeader(cookiesFrom(login)) },
    });
    expect(wrongState.headers.location).toBe('http://localhost:6744/login?error=login_failed');
    expect(cookiesFrom(wrongState).schaffe_session).toBeUndefined();

    // tampered transaction cookie (signature broken)
    const tampered = await app.inject({
      method: 'GET',
      url: `${cb.pathname}${cb.search}`,
      headers: { cookie: `schaffe_oidc=${cookiesFrom(login).schaffe_oidc!.replace(/.$/, 'x')}` },
    });
    expect(tampered.headers.location).toBe('http://localhost:6744/login?error=login_expired');

    const idpError = await app.inject({
      method: 'GET',
      url: '/api/auth/callback?error=access_denied&state=x',
      headers: { cookie: cookieHeader(cookiesFrom(login)) },
    });
    expect(idpError.headers.location).toBe('http://localhost:6744/login?error=idp_error');
  });

  it('mock-login is disabled in oidc mode', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'hr.admin@blackforest-sensors.example' } });
    expect(res.statusCode).toBe(404);
  });

  it('API clients: Bearer OIDC access token validated against the issuer JWKS', async () => {
    const token = await idp.accessToken(HR_USER);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ sub: 'kc-hr-1', role: 'schaffe_hr', authMethod: 'oidc_bearer' });
    expect(me.json().personId).toMatch(/^[0-9a-f-]{36}$/);

    const rest = await app.inject({
      method: 'GET',
      url: '/api/rest/org_units?limit=3&select=id,code',
      headers: { authorization: `Bearer ${token}`, prefer: 'count=exact' },
    });
    expect([200, 206]).toContain(rest.statusCode);
    expect(rest.headers['content-range']).toMatch(/^0-2\/\d+$/);

    const wrongAud = await idp.accessToken(HR_USER, { azp: 'other-client', aud: 'account' });
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${wrongAud}` } })).statusCode).toBe(401);
    const expired = await idp.accessToken(HR_USER, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${expired}` } })).statusCode).toBe(401);
    // a PostgREST-style HS256 token is not accepted in oidc mode
    const { signPostgrestJwt } = await import('../../src/lib/jwt.js');
    const hs = signPostgrestJwt(process.env.PGRST_JWT_SECRET!, { role: 'schaffe_hr', sub: 'x' });
    expect((await app.inject({ method: 'GET', url: '/api/rest/people?limit=1', headers: { authorization: `Bearer ${hs}` } })).statusCode).toBe(401);
  });
});
