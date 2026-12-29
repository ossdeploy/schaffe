/** Open positions: who sees and changes what (RLS), and the public career page. Live stack, see helpers/app.ts. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };
const PUBLIC_FIELDS = ['contact_email', 'country_code', 'department', 'description', 'id', 'job_url', 'location', 'opened_on', 'start_date', 'title', 'worker_type'];

describe.skipIf(!hasLiveEnv)('open positions (live stack)', () => {
  let app: FastifyInstance;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schaffe-spa-'));
  const cookies: Record<string, string> = {};
  const created = new Set<string>();
  let careersBefore: boolean;
  let teamId: string;
  let otherUnitId: string;

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const rows = async (user: string, path: string) => (await rest(user, 'GET', path)).json() as Row[];
  const setFeature = async (user: string, key: string, enabled: boolean) => (await rest(user, 'PATCH', `features?key=eq.${key}`, { enabled })).statusCode;
  /** no cookie, no token */
  const outside = (url: string, accept = 'application/json') => app.inject({ method: 'GET', url, headers: { accept } });
  const onCareerPage = async (id: string) => ((await outside('/api/careers')).json() as { jobs: Row[] }).jobs.find((j) => j.id === id);
  const add = async (user: string, body: object) => {
    const res = await rest(user, 'POST', 'positions', body);
    const row = res.statusCode === 201 ? (res.json() as Row[])[0]! : null;
    if (row) created.add(row.id);
    return { status: res.statusCode, row };
  };

  beforeAll(async () => {
    fs.writeFileSync(path.join(dir, 'index.html'), '<title>Schaffe</title><meta name="robots" content="noindex, nofollow" />');
    app = await testApp({ FRONTEND_DIR: dir });
    for (const user of ['hr.admin', 'manager', 'employee']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
    }
    teamId = (await rows('hr.admin', 'org_units?code=eq.ENG-SW&select=id'))[0]!.id;
    otherUnitId = (await rows('hr.admin', 'org_units?code=eq.FIN&select=id'))[0]!.id;
    careersBefore = (await rows('hr.admin', 'features?key=eq.careers'))[0]!.enabled as boolean;
    await setFeature('hr.admin', 'careers', true);
  });
  afterAll(async () => {
    for (const id of created) await rest('hr.admin', 'DELETE', `positions?id=eq.${id}`);
    await setFeature('hr.admin', 'careers', careersBefore);
    await app?.close();
    fs.rmSync(dir, { recursive: true });
  });

  it('HR switches features; the career page needs both open positions and the career page', async () => {
    expect((await rows('employee', 'features')).length).toBe(7);
    expect(await setFeature('employee', 'careers', false)).toBe(403);
    const { jobs } = (await outside('/api/careers')).json() as { jobs: Row[] };
    expect(jobs.length).toBeGreaterThan(0);
    for (const key of ['careers', 'positions']) {
      try {
        expect(await setFeature('hr.admin', key, false)).toBe(200);
        expect((await outside('/api/careers')).statusCode, key).toBe(404);
        expect((await outside(`/api/careers/${jobs[0]!.id}`)).statusCode, key).toBe(404);
        expect((await outside('/careers', 'text/html')).body, key).toContain('noindex');
      } finally {
        expect(await setFeature('hr.admin', key, true)).toBe(200);
      }
    }
    // search engines may read the career page, and nothing else
    expect((await outside('/careers', 'text/html')).body).toBe('<title>Schaffe</title>');
    for (const url of ['/people', '/careersx', '/login']) expect((await outside(url, 'text/html')).body, url).toContain('noindex');
  });

  it('a lead proposes drafts for their own unit only; employees cannot, and do not see them', async () => {
    const { status, row } = await add('manager', { title: 'Test draft', org_unit_id: teamId });
    expect(status).toBe(201);
    expect(row).toMatchObject({ status: 'draft', external: false, ads: [], can_edit: true, opened_on: null });
    expect((await add('manager', { title: 'x', org_unit_id: otherUnitId })).status).toBe(403);
    expect((await add('manager', { title: 'x', org_unit_id: teamId, status: 'open' })).status).toBe(403);
    expect((await add('employee', { title: 'x', org_unit_id: teamId })).status).toBe(403);

    expect(await rows('employee', `positions?id=eq.${row!.id}`)).toEqual([]);
    expect(await rows('employee', `change_log?row_id=eq.${row!.id}`)).toEqual([]);
    expect(await rows('hr.admin', `change_log?row_id=eq.${row!.id}`)).toHaveLength(1);
    // opening, announcing and publishing is up to HR
    const complete = { description: 'd', location: 'Freiburg', contact_email: 'jobs@blackforest-sensors.example' };
    for (const body of [{ status: 'open' }, { ...complete, external: true }, { ads: [{ board: 'LinkedIn', url: null }] }]) {
      expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, body)).statusCode).toBe(403);
    }
    expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, { title: 'Test draft 2' })).json()).toHaveLength(1);
  });

  it('HR notes the ads: any board, link optional, https only', async () => {
    const { row } = await add('hr.admin', { title: 'Test ads', org_unit_id: teamId });
    const patch = (ads: unknown) => rest('hr.admin', 'PATCH', `positions?id=eq.${row!.id}`, { ads } as object);
    const ads = [{ board: 'LinkedIn', url: 'https://jobs.blackforest-sensors.example/1' }, { board: 'University of Freiburg', url: null }];
    expect((await patch(ads)).json()[0].ads).toEqual(ads);
    for (const bad of [
      [{ board: 'x', url: 'javascript:alert(1)' }], [{ board: 'x', url: 'http://x.example' }], [{ board: ' ', url: null }], [{ board: 'x' }], [{ url: null }],
      [{ board: 'x', url: null, more: 1 }], [{ board: 'x', url: null }, { board: 'X ', url: null }], ['x'], {}, 'x', null,
    ]) {
      expect((await patch(bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it('an external position is on the career page while it is open, with nothing internal', async () => {
    const { row } = await add('manager', { title: 'Test career', org_unit_id: teamId });
    const patch = (body: object) => rest('hr.admin', 'PATCH', `positions?id=eq.${row!.id}`, body);
    const one = async () => (await outside(`/api/careers/${row!.id}`)).statusCode;
    const complete = { external: true, description: 'Tasks', location: 'Freiburg' };
    expect((await patch({ status: 'open' })).statusCode).toBe(200);
    expect(await onCareerPage(row!.id)).toBeUndefined(); // internal
    expect(await one()).toBe(404);
    expect((await patch(complete)).statusCode).toBe(400); // no way to apply
    expect((await patch({ ...complete, description: ' ', contact_email: 'jobs@blackforest-sensors.example' })).statusCode).toBe(400);
    expect((await patch({ ...complete, contact_email: 'jobs@blackforest-sensors.example' })).statusCode).toBe(200);

    const listed = await onCareerPage(row!.id);
    expect(Object.keys(listed!).sort()).toEqual(PUBLIC_FIELDS);
    const res = await outside(`/api/careers/${row!.id}`);
    expect(res.json().job).toEqual(listed);
    expect(res.body).not.toContain(teamId);
    expect(res.body).not.toContain(row!.hiring_manager_id ?? 'hiring_manager');

    // visible to every colleague, but no longer the lead's to change
    expect((await rows('employee', `positions?id=eq.${row!.id}`))[0]).toMatchObject({ can_edit: false });
    expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, { title: 'x' })).json()).toEqual([]);

    for (const status of ['on_hold', 'filled', 'cancelled', 'draft']) {
      expect((await patch({ status })).statusCode).toBe(200);
      expect(await onCareerPage(row!.id), status).toBeUndefined();
      expect(await one(), status).toBe(404);
    }
    for (const id of ['00000000-0000-4000-8000-000000000000', 'nope', "'"]) expect((await outside(`/api/careers/${encodeURIComponent(id)}`)).statusCode).toBe(404);
  });

  it('everything else still needs a sign-in', async () => {
    for (const url of ['/api/rest/positions', '/api/rest/features', '/api/rest/people', '/api/me']) expect((await outside(url)).statusCode, url).toBeGreaterThanOrEqual(401);
    expect((await outside('/api/jobs/feed/linkedin.xml')).statusCode).toBe(404);
  });
});
