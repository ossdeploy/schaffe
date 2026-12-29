/** Open positions: who sees and changes what (RLS), and the public job board feeds. Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };

describe.skipIf(!hasLiveEnv)('open positions (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const created = new Set<string>();
  let teamId: string;
  let otherUnitId: string;

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const rows = async (user: string, path: string) => (await rest(user, 'GET', path)).json() as Row[];
  const feed = (path: string) => app.inject({ method: 'GET', url: `/api/jobs/feed/${path}` });
  const add = async (user: string, body: object) => {
    const res = await rest(user, 'POST', 'positions', body);
    const row = res.statusCode === 201 ? (res.json() as Row[])[0]! : null;
    if (row) created.add(row.id);
    return { status: res.statusCode, row };
  };

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'manager', 'employee']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
    }
    teamId = (await rows('hr.admin', 'org_units?code=eq.ENG-SW&select=id'))[0]!.id;
    otherUnitId = (await rows('hr.admin', 'org_units?code=eq.FIN&select=id'))[0]!.id;
  });
  afterAll(async () => {
    for (const id of created) await rest('hr.admin', 'DELETE', `positions?id=eq.${id}`);
    await app?.close();
  });

  it('HR switches features; without open positions the feeds are empty', async () => {
    const set = async (user: string, enabled: boolean) => (await rest(user, 'PATCH', 'features?key=eq.positions', { enabled })).statusCode;
    expect((await rows('employee', 'features')).length).toBe(6);
    expect(await set('employee', false)).toBe(403);
    expect((await feed('linkedin.xml')).body).toContain('<job>');
    try {
      expect(await set('hr.admin', false)).toBe(200);
      expect(await rows('employee', 'features?key=eq.positions')).toEqual([{ key: 'positions', enabled: false }]);
      expect((await feed('linkedin.xml')).body).not.toContain('<job>');
    } finally {
      expect(await set('hr.admin', true)).toBe(200);
    }
  });

  it('a lead proposes drafts for their own unit only; employees cannot, and do not see them', async () => {
    const { status, row } = await add('manager', { title: 'Test draft', org_unit_id: teamId });
    expect(status).toBe(201);
    expect(row).toMatchObject({ status: 'draft', can_edit: true, opened_on: null });
    expect((await add('manager', { title: 'x', org_unit_id: otherUnitId })).status).toBe(403);
    expect((await add('manager', { title: 'x', org_unit_id: teamId, status: 'open' })).status).toBe(403);
    expect((await add('employee', { title: 'x', org_unit_id: teamId })).status).toBe(403);

    expect(await rows('employee', `positions?id=eq.${row!.id}`)).toEqual([]);
    expect(await rows('employee', `change_log?row_id=eq.${row!.id}`)).toEqual([]);
    expect(await rows('hr.admin', `change_log?row_id=eq.${row!.id}`)).toHaveLength(1);
    // opening is up to HR
    expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, { status: 'open' })).statusCode).toBe(403);
    expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, { title: 'Test draft 2' })).json()).toHaveLength(1);
  });

  it('HR opens and publishes; the feed lists the position until it is filled', async () => {
    const { row } = await add('manager', { title: 'Test <publish>', org_unit_id: teamId });
    const patch = (body: object) => rest('hr.admin', 'PATCH', `positions?id=eq.${row!.id}`, body);
    expect((await patch({ boards: ['linkedin'] })).statusCode).toBe(400); // incomplete
    expect((await patch({ job_url: 'javascript:alert(1)' })).statusCode).toBe(400);
    const complete = { boards: ['linkedin'], description: 'd'.repeat(100), job_url: 'https://www.example.com/1', contact_email: 'jobs@example.com', location: 'Berlin', country_code: 'DE' };
    expect((await patch(complete)).statusCode).toBe(200);
    expect((await feed('linkedin.xml')).body).not.toContain(row!.id); // still a draft

    const opened = (await patch({ status: 'open' })).json()[0];
    expect(opened.opened_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const res = await feed('linkedin.xml?companyId=42');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');
    expect(res.body).toContain(`<partnerJobId>${row!.id}</partnerJobId>`);
    expect(res.body).toContain('<title>Test &lt;publish&gt;</title>');
    expect(res.body).toContain('<companyId>42</companyId>');
    expect((await feed('indeed.xml')).body).not.toContain(row!.id);

    // visible to everyone, but no longer the lead's to change
    expect((await rows('employee', `positions?id=eq.${row!.id}`))[0]).toMatchObject({ can_edit: false });
    expect((await rest('manager', 'PATCH', `positions?id=eq.${row!.id}`, { title: 'x' })).json()).toEqual([]);

    expect((await patch({ status: 'filled' })).statusCode).toBe(200);
    expect((await feed('linkedin.xml')).body).not.toContain(row!.id);
    expect(await rows('employee', `positions?id=eq.${row!.id}`)).toEqual([]);
  });

  it('rejects unknown boards and malformed company ids', async () => {
    expect((await feed('nope.xml')).statusCode).toBe(400);
    expect((await feed('linkedin.xml?companyId=%3Cx%3E')).statusCode).toBe(400);
  });
});
