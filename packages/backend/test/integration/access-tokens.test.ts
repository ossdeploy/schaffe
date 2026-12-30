import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createKnex } from '../../src/lib/sessions.js';
import { cookieHeader, cookiesFrom, CSRF, hasLiveEnv, testApp } from '../helpers/app.js';
import { startFakeOidc, type FakeOidc, type FakeUser } from '../helpers/fake-oidc.js';

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const EMPLOYEE = 'employee@blackforest-sensors.example';
const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

describe.skipIf(!hasLiveEnv)('access tokens (live stack)', () => {
  const db = hasLiveEnv ? createKnex(process.env.DATABASE_URL!) : (null as never);
  let app: FastifyInstance;
  let cookie: string;
  const signIn = async (email: string) => cookieHeader(cookiesFrom(await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email } })));
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const create = (payload: object = { name: 'test' }) => app.inject({ method: 'POST', url: '/api/access-tokens', headers: { cookie, ...CSRF }, payload });
  const status = async (token: string, url = '/api/rest/people?limit=1&select=id') => (await app.inject({ method: 'GET', url, headers: bearer(token) })).statusCode;
  const exchange = (form: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/api/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(form).toString() });
  const decide = (code: string, allow: boolean) => app.inject({ method: 'POST', url: `/api/oauth/requests/${code}`, headers: { cookie, ...CSRF }, payload: { allow } });

  beforeAll(async () => {
    app = await testApp();
    cookie = await signIn(EMPLOYEE);
  });
  afterAll(async () => {
    await db?.raw(`delete from app_private.access_tokens where sub like 'mock:%' or sub like 'kc-pat%'`);
    await app?.close();
    await db?.destroy();
  });

  it('acts as its owner, is stored as a hash, and ends when it is revoked', async () => {
    const res = await create();
    expect(res.statusCode, res.body).toBe(201);
    const { token, id } = res.json();
    expect(token).toMatch(/^schaffe_[\w-]{43}$/);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: bearer(token) })).json()).toMatchObject({ email: EMPLOYEE, role: 'schaffe_employee', authMethod: 'access_token' });
    expect(await status(token)).toBe(200);
    // rights stay those of an employee
    expect((await app.inject({ method: 'POST', url: '/api/rest/rpc/add_person', headers: bearer(token), payload: { person: {} } })).statusCode).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await db('app_private.access_tokens').where({ id }))).not.toContain(token);

    const list = await app.inject({ method: 'GET', url: '/api/access-tokens', headers: { cookie } });
    expect(list.json().find((t: { id: string }) => t.id === id)).toMatchObject({ name: 'test', kind: 'personal' });
    expect(list.body).not.toContain(token);
    // somebody else can neither see nor revoke it
    const other = await signIn('manager@blackforest-sensors.example');
    expect((await app.inject({ method: 'GET', url: '/api/access-tokens', headers: { cookie: other } })).body).not.toContain(id);
    expect((await app.inject({ method: 'DELETE', url: `/api/access-tokens/${id}`, headers: { cookie: other, ...CSRF } })).statusCode).toBe(404);

    expect((await app.inject({ method: 'DELETE', url: `/api/access-tokens/${id}`, headers: { cookie, ...CSRF } })).statusCode).toBe(204);
    expect(await status(token)).toBe(401);
  });

  it('cannot manage tokens, except end itself', async () => {
    const { token } = (await create()).json();
    expect((await app.inject({ method: 'POST', url: '/api/access-tokens', headers: bearer(token), payload: { name: 'more' } })).statusCode).toBe(403);
    expect(await status(token, '/api/access-tokens')).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/api/access-tokens/current', headers: bearer(token) })).statusCode).toBe(204);
    expect(await status(token)).toBe(401);
  });

  it('expires, and ends with the employment', async () => {
    const { token, id } = (await create()).json();
    const row = db('app_private.access_tokens').where({ id });
    await row.clone().update({ expires_at: db.raw(`now() - interval '1 second'`) });
    expect(await status(token)).toBe(401);
    const [left] = await db('schaffe.people').whereRaw('end_date < current_date').limit(1);
    await row.clone().update({ expires_at: db.raw(`now() + interval '1 day'`), person_id: left.id });
    expect(await status(token)).toBe(401);
    expect((await create({ name: 'x', days: 366 })).statusCode).toBe(400);
  });

  it('command line: pending until allowed in the browser, then one token once', async () => {
    const start = (await app.inject({ method: 'POST', url: '/api/oauth/device', payload: { client_name: 'CLI on test' } })).json();
    expect(start.verification_uri_complete).toBe(`http://localhost:6744/connect?code=${start.user_code}`);
    const poll = () => exchange({ grant_type: DEVICE_GRANT, device_code: start.device_code });
    expect((await poll()).json()).toEqual({ error: 'authorization_pending' });
    expect((await app.inject({ method: 'GET', url: `/api/oauth/requests/${start.user_code}` })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `/api/oauth/requests/${start.user_code}`, headers: { cookie } })).json()).toEqual({ kind: 'cli', name: 'CLI on test', goesTo: null });
    expect((await decide(start.user_code, true)).json()).toEqual({ redirectUrl: null });
    expect((await decide(start.user_code, true)).statusCode).toBe(404);
    // the code on the screen is not the secret
    expect((await exchange({ grant_type: DEVICE_GRANT, device_code: start.user_code })).json()).toEqual({ error: 'expired_token' });
    const [a, b] = await Promise.all([poll(), poll()]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 400]);
    expect(await status((a.statusCode === 200 ? a : b).json().access_token)).toBe(200);
  });

  it('command line: denied', async () => {
    const start = (await app.inject({ method: 'POST', url: '/api/oauth/device', payload: {} })).json();
    await decide(start.user_code, false);
    expect((await exchange({ grant_type: DEVICE_GRANT, device_code: start.device_code })).json()).toEqual({ error: 'access_denied' });
  });

  it('AI assistant: finds the sign-in from /mcp, registers, and gets a token for /mcp only', async () => {
    const challenge = String((await app.inject({ method: 'POST', url: '/mcp', headers: MCP, payload: {} })).headers['www-authenticate']);
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)![1]!;
    const metadata = (await app.inject({ method: 'GET', url: new URL(metadataUrl).pathname })).json();
    expect(metadata.resource).toBe('http://localhost:6744/mcp');
    const server = (await app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server' })).json();
    expect(server.issuer).toBe(metadata.authorization_servers[0]);

    expect((await app.inject({ method: 'POST', url: '/api/oauth/register', payload: { redirect_uris: ['javascript:alert(1)'] } })).statusCode).toBe(400);
    const redirect_uri = 'http://localhost:3118/callback';
    const { client_id } = (await app.inject({ method: 'POST', url: '/api/oauth/register', payload: { client_name: 'Claude', redirect_uris: [redirect_uri], scope: 'x' } })).json();

    const verifier = crypto.randomBytes(32).toString('base64url');
    const query = { client_id, redirect_uri, response_type: 'code', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 's1', resource: metadata.resource };
    const authorize = (over: object = {}) => app.inject({ method: 'GET', url: `/api/oauth/authorize?${new URLSearchParams({ ...query, ...over })}` });
    expect((await authorize({ redirect_uri: 'https://evil.com/cb' })).statusCode).toBe(400);
    expect((await authorize({ code_challenge_method: 'plain' })).headers.location).toContain('error=invalid_request');
    expect((await authorize({ resource: 'https://other.com/mcp' })).headers.location).toContain('error=invalid_target');

    const allowed = async () => {
      const page = new URL((await authorize()).headers.location as string);
      expect(page.pathname).toBe('/connect');
      const back = new URL((await decide(page.searchParams.get('code')!, true)).json().redirectUrl);
      expect(back.origin + back.pathname).toBe(redirect_uri);
      expect(back.searchParams.get('state')).toBe('s1');
      return { grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id, redirect_uri, code_verifier: verifier };
    };
    const form = await allowed();
    for (const wrong of [{ code_verifier: 'x' }, { client_id: 'x' }, { redirect_uri: 'http://localhost:1/x' }]) expect((await exchange({ ...form, ...wrong })).json(), JSON.stringify(wrong)).toEqual({ error: 'invalid_grant' });
    const token = (await exchange(form)).json().access_token;
    expect((await exchange(form)).statusCode).toBe(400);

    expect(await status(token)).toBe(401);
    expect(await status(token, '/api/me')).toBe(401);
    if (!app.schaffe.mcpMounted) return;
    const tools = await app.inject({ method: 'POST', url: '/mcp', headers: { ...MCP, ...bearer(token) }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
    expect(tools.statusCode, tools.body).toBe(200);
  });

  it('follows the groups of the identity provider with the next sign-in, and ends with the permission to sign in', async () => {
    const idp: FakeOidc = await startFakeOidc();
    const sso = await testApp({ AUTH_MODE: 'oidc', OIDC_ISSUER: idp.issuer, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.clientSecret, OIDC_GROUPS_ALLOWED: 'staff' });
    const login = async (groups: string[]) => {
      const user: FakeUser = { sub: 'kc-pat', email: 'pat@admin-test.example', name: 'Pat', groups };
      idp.setUser(user);
      const start = await sso.inject({ method: 'GET', url: '/api/auth/login' });
      const back = new URL((await fetch(start.headers.location as string, { redirect: 'manual' })).headers.get('location')!);
      return cookieHeader({ schaffe_session: cookiesFrom(await sso.inject({ method: 'GET', url: back.pathname + back.search, headers: { cookie: cookieHeader(cookiesFrom(start)) } })).schaffe_session ?? '' });
    };
    try {
      const { token } = (await sso.inject({ method: 'POST', url: '/api/access-tokens', headers: { cookie: await login(['schaffe-hr']), ...CSRF }, payload: { name: 'x' } })).json();
      const me = () => sso.inject({ method: 'GET', url: '/api/me', headers: bearer(token) });
      expect((await me()).json().role).toBe('schaffe_hr');
      await login(['staff']);
      expect((await me()).json().role).toBe('schaffe_employee');
      // a token of the other sign-in mode does not count
      expect(await status(token, '/api/me')).toBe(401);
      await login(['gone']);
      expect((await me()).statusCode).toBe(401);
    } finally {
      await sso.close();
      await idp.close();
    }
  });
});
