/** Live stack (PostgREST with `pnpm mock:db` data) + mock login, via app.inject. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signPostgrestJwt } from '../../src/lib/jwt.js';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

describe.skipIf(!hasLiveEnv)('mock auth + PostgREST proxy (live stack)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testApp();
  });
  afterAll(async () => {
    await app?.close();
  });

  async function login(email: string): Promise<{ cookie: string; personId: string | null }> {
    const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email } });
    expect(res.statusCode, res.body).toBe(200);
    const cookie = cookieHeader(cookiesFrom(res));
    expect(cookie).toMatch(/^schaffe_session=/);
    return { cookie, personId: res.json().me.personId };
  }

  it('GET /api/auth/config lists the mock users', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/config' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mode).toBe('mock');
    expect(body.mockUsers.map((u: { email: string }) => u.email)).toContain('employee@blackforest-sensors.example');
  });

  it('employee: mock-login → /api/me → /api/rest/people with count=exact', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'Employee@Blackforest-Sensors.example' } });
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).not.toContain('Secure');
    const cookie = cookieHeader(cookiesFrom(res));

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      sub: 'mock:employee@blackforest-sensors.example',
      email: 'employee@blackforest-sensors.example',
      name: 'Mia Schulz',
      role: 'schaffe_employee',
      authMethod: 'session',
    });
    expect(me.json().personId).toMatch(/^[0-9a-f-]{36}$/);

    const people = await app.inject({
      method: 'GET',
      url: '/api/rest/people?limit=2&select=id,display_name,email',
      headers: { cookie, prefer: 'count=exact' },
    });
    expect([200, 206]).toContain(people.statusCode);
    expect(people.headers['content-range']).toMatch(/^0-1\/\d+$/);
    expect(people.headers['content-type']).toContain('application/json');
    expect(people.json()).toHaveLength(2);
    expect(people.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects unknown demo users and CSRF-less logins', async () => {
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'nobody@blackforest-sensors.example' } });
    expect(unknown.statusCode).toBe(400);
    const invalid = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'not-an-email' } });
    expect(invalid.statusCode).toBe(400);
    const noCsrf = await app.inject({ method: 'POST', url: '/api/auth/mock-login', payload: { email: 'employee@blackforest-sensors.example' } });
    expect(noCsrf.statusCode).toBe(403);
    const sameOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/mock-login',
      headers: { origin: 'http://localhost:6744' },
      payload: { email: 'employee@blackforest-sensors.example' },
    });
    expect(sameOrigin.statusCode).toBe(200);
    const crossOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/mock-login',
      headers: { origin: 'https://evil.example' },
      payload: { email: 'employee@blackforest-sensors.example' },
    });
    expect(crossOrigin.statusCode).toBe(403);
  });

  it('unauthenticated /api/rest and /api/me → 401', async () => {
    const rest = await app.inject({ method: 'GET', url: '/api/rest/people?limit=1' });
    expect(rest.statusCode).toBe(401);
    expect(rest.headers['www-authenticate']).toContain('Bearer');
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    // tampered cookie signature
    const tampered = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: 'schaffe_session=abc.def' } });
    expect(tampered.statusCode).toBe(401);
    // invalid bearer never falls back to the cookie
    const bad = await app.inject({ method: 'GET', url: '/api/rest/people?limit=1', headers: { authorization: 'Bearer nope' } });
    expect(bad.statusCode).toBe(401);
  });

  let employeePersonId: string;
  let originalTitle: string;

  it('employee PATCH → 403 passed through from PostgREST; CSRF header missing → 403', async () => {
    const { cookie, personId } = await login('employee@blackforest-sensors.example');
    employeePersonId = personId!;
    const current = await app.inject({ method: 'GET', url: `/api/rest/people?id=eq.${employeePersonId}&select=job_title`, headers: { cookie } });
    originalTitle = current.json()[0].job_title;

    const noCsrf = await app.inject({
      method: 'PATCH',
      url: `/api/rest/people?id=eq.${employeePersonId}`,
      headers: { cookie, 'content-type': 'application/json' },
      payload: { job_title: 'Hacker' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().message).toContain('CSRF');

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/rest/people?id=eq.${employeePersonId}`,
      headers: { cookie, ...CSRF, 'content-type': 'application/json' },
      payload: { job_title: 'Hacker' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: '42501' }); // PostgREST: insufficient_privilege
  });

  it('hr.admin PATCH succeeds and change_log records hr.admin as actor', async () => {
    const { cookie, personId: hrPersonId } = await login('hr.admin@blackforest-sensors.example');
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.json().role).toBe('schaffe_hr');
    const newTitle = `${originalTitle} (test ${Date.now()})`;
    try {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/rest/people?id=eq.${employeePersonId}`,
        headers: { cookie, ...CSRF, 'content-type': 'application/json', prefer: 'return=representation' },
        payload: { job_title: newTitle },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()[0].job_title).toBe(newTitle);

      const log = await app.inject({
        method: 'GET',
        url: `/api/rest/change_log?table_name=eq.people&row_id=eq.${employeePersonId}&operation=eq.UPDATE&order=id.desc&limit=1`,
        headers: { cookie },
      });
      expect(log.statusCode).toBe(200);
      const [entry] = log.json();
      expect(entry.actor_sub).toBe(hrPersonId);
      expect(entry.actor_email).toBe('hr.admin@blackforest-sensors.example');
      expect(entry.changed_fields).toContain('job_title');
      expect(entry.new_data.job_title).toBe(newTitle);
    } finally {
      const restore = await app.inject({
        method: 'PATCH',
        url: `/api/rest/people?id=eq.${employeePersonId}`,
        headers: { cookie, ...CSRF, 'content-type': 'application/json' },
        payload: { job_title: originalTitle },
      });
      expect(restore.statusCode).toBe(204);
    }
  });

  it('RPC POST with JSON body is streamed through (api.search)', async () => {
    const { cookie } = await login('employee@blackforest-sensors.example');
    const res = await app.inject({
      method: 'POST',
      url: '/api/rest/rpc/search',
      headers: { cookie, ...CSRF, 'content-type': 'application/json' },
      payload: { q: 'Mia Schulz', max_results: 3 },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()[0]).toMatchObject({ kind: 'person', title: 'Mia Schulz' });
  });

  it('logout deletes the session (cookie no longer works)', async () => {
    const { cookie } = await login('manager@blackforest-sensors.example');
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(200);
    const noCsrf = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(noCsrf.statusCode).toBe(403);
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie, ...CSRF } });
    expect(out.statusCode).toBe(200);
    expect(out.json()).toEqual({ redirectUrl: 'http://localhost:6744/login' });
    expect(String(out.headers['set-cookie'])).toMatch(/schaffe_session=;/);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/rest/people?limit=1', headers: { cookie } })).statusCode).toBe(401);
  });

  it('mock mode accepts a PostgREST JWT as bearer (dev convenience), no CSRF needed', async () => {
    const token = signPostgrestJwt(process.env.PGRST_JWT_SECRET!, { role: 'schaffe_service', sub: 'service:test' }, 60);
    const res = await app.inject({ method: 'GET', url: '/api/rest/org_units?limit=1&select=id,code', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.json()).toMatchObject({ sub: 'service:test', role: 'schaffe_service', personId: null, authMethod: 'postgrest_bearer' });
    const wrong = signPostgrestJwt('z'.repeat(48), { role: 'schaffe_hr', sub: 'x' }, 60);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${wrong}` } })).statusCode).toBe(401);
  });

  it('GET /api/auth/login in mock mode redirects to the SPA login page, sanitizing returnTo', async () => {
    const ok = await app.inject({ method: 'GET', url: '/api/auth/login?returnTo=%2Fpeople%3Fq%3Dx' });
    expect(ok.statusCode).toBe(302);
    expect(ok.headers.location).toBe('http://localhost:6744/login?returnTo=%2Fpeople%3Fq%3Dx');
    const evil = await app.inject({ method: 'GET', url: '/api/auth/login?returnTo=https://evil.example' });
    expect(evil.headers.location).toBe('http://localhost:6744/login?returnTo=%2F');
  });

  it('GET /api/health checks DB + PostgREST; OpenAPI is served', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ status: 'ok', checks: { database: { ok: true }, postgrest: { ok: true } } });
    const doc = await app.inject({ method: 'GET', url: '/api/docs/json' });
    expect(doc.statusCode).toBe(200);
    const spec = doc.json();
    for (const path of ['/api/auth/config', '/api/auth/login', '/api/auth/callback', '/api/auth/mock-login', '/api/auth/logout', '/api/me', '/api/health']) {
      expect(spec.paths[path], path).toBeDefined();
    }
    expect(spec.paths['/api/auth/mock-login'].post.responses['200'].content['application/json'].schema.example).toBeDefined();
    expect(Object.keys(spec.paths['/api/auth/mock-login'].post.responses)).toEqual(expect.arrayContaining(['200', '400', '403', '404']));
  });

  it('describes the data API at its public address, only to whoever is signed in', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/rest/' })).statusCode).toBe(401);
    const login = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'ceo@blackforest-sensors.example' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    // the header Swagger UI sends
    const res = await app.inject({ method: 'GET', url: '/api/rest/', headers: { cookie, accept: 'application/json,*/*' } });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    expect(spec).toMatchObject({ swagger: '2.0', host: 'localhost:6744', schemes: ['http'], basePath: '/api/rest' });
    for (const path of ['/people', '/bonus_goals', '/rpc/search']) expect(spec.paths[path], path).toBeDefined();
    expect(spec.paths['/rpc/add_person'], 'HR only').toBeUndefined();
    expect((await app.inject({ method: 'GET', url: '/api/docs/static/swagger-initializer.js' })).body).toContain('/api/rest/');
  });

  it('sets Secure on the session cookie when PUBLIC_BASE_URL is https', async () => {
    const httpsApp = await testApp({ PUBLIC_BASE_URL: 'https://schaffe.example.com' });
    try {
      const res = await httpsApp.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'ceo@blackforest-sensors.example' } });
      expect(String(res.headers['set-cookie'])).toContain('Secure');
      expect(res.headers['strict-transport-security']).toBeDefined();
    } finally {
      await httpsApp.close();
    }
  });
});
