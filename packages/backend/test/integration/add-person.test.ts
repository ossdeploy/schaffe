/** HR adds people; workplaces and job titles. Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };

describe.skipIf(!hasLiveEnv)('people, workplaces, job titles (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const created: string[] = [];
  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, ...(path.includes('on_conflict') && { prefer: 'resolution=merge-duplicates' }) }, payload });
  const rows = async (path: string) => (await rest('hr.admin', 'GET', path)).json() as Row[];
  const person = { given_name: 'Test', family_name: 'Person', email: 'test.person@blackforest-sensors.example', employee_number: 'TST-1', start_date: '2026-01-01', location: 'Remote', country_code: 'DE' };

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'employee']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
    }
  });
  afterAll(async () => {
    for (const id of created) await rest('hr.admin', 'DELETE', `people?id=eq.${id}`);
    await app?.close();
  });

  it('adds a person with unit and manager, all or nothing', async () => {
    const [web] = await rows('org_units?code=eq.ENG-SW&select=id');
    const [manager] = await rows('people?email=eq.manager@blackforest-sensors.example&select=id');
    const body = { person, org_unit_id: web!.id, manager_id: manager!.id };
    expect((await rest('employee', 'POST', 'rpc/add_person', body)).statusCode).toBe(403);
    expect((await rest('hr.admin', 'POST', 'rpc/add_person', { ...body, manager_id: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(409);
    expect(await rows('people?employee_number=eq.TST-1')).toEqual([]);

    const res = await rest('hr.admin', 'POST', 'rpc/add_person', body);
    expect(res.statusCode).toBe(200);
    created.push(res.json() as string);
    expect(await rows(`people?id=eq.${created[0]}`)).toMatchObject([
      { display_name: 'Test Person', worker_type: 'employee', location: 'Remote', primary_org_unit_id: web!.id, manager_id: manager!.id, status: 'active' },
    ]);
    const twice = await rest('hr.admin', 'POST', 'rpc/add_person', body);
    expect(twice.statusCode).toBe(409);
    expect((twice.json() as { message: string }).message).toMatch(/people_(email|employee_number)_key/);
  });

  it('HR writes the job description of a person, everyone reads it', async () => {
    // the demo data describes the job of others
    const [p] = await rows('people?email=eq.hr.admin@blackforest-sensors.example&select=id');
    const path = `person_attributes?person_id=eq.${p!.id}&attribute_key=eq.job_description`;
    const body = { person_id: p!.id, attribute_key: 'job_description', value: '## Tasks', valid_from: '2026-01-01' };
    expect((await rest('employee', 'POST', 'person_attributes', body)).statusCode).toBe(403);
    try {
      expect((await rest('hr.admin', 'POST', 'person_attributes', body)).statusCode).toBe(201);
      const [saved] = await rows(path);
      expect((await rest('hr.admin', 'PATCH', `person_attributes?id=eq.${saved!.id}`, { value: '- Leads' })).statusCode).toBeLessThan(300);
      expect((await rest('employee', 'GET', `${path}&is_current=is.true&select=value`)).json()).toEqual([{ value: '- Leads' }]);
    } finally {
      expect((await rest('hr.admin', 'DELETE', path)).statusCode).toBeLessThan(300);
    }
    expect(await rows(path)).toEqual([]);
  });

  it('HR sets the career levels, everyone reads them', async () => {
    const levels = async () => ((await rest('employee', 'GET', 'career_levels?order=sort_order')).json() as { name: string }[]).map((l) => l.name);
    const set = async (user: string, names: string[]) => (await rest(user, 'POST', 'rpc/set_career_levels', { names })).statusCode;
    const before = await levels();
    expect(before).toContain('');
    expect(await set('employee', before)).toBe(403);
    expect(await set('hr.admin', ['Senior'])).toBe(400); // the plain title is missing
    expect(await levels()).toEqual(before);
    try {
      expect(await set('hr.admin', ['Senior', '', 'Test level'])).toBeLessThan(300);
      expect(await levels()).toEqual(['Senior', '', 'Test level']);
    } finally {
      await set('hr.admin', before);
    }
    expect(await levels()).toEqual(before);
  });

  it('a deleted workplace leaves its people alone, and a second one of the same name is refused', async () => {
    const name = 'Freiburg';
    const path = `workplaces?name=eq.${name}`;
    const [workplace] = await rows(path);
    const there = async () => (await rows(`people?location=eq.${name}&select=id&order=id`)).map((p) => p.id);
    const before = await there();
    expect(before.length).toBeGreaterThan(0);
    expect((await rest('hr.admin', 'POST', 'workplaces', { name })).statusCode).toBe(409);
    try {
      expect((await rest('employee', 'DELETE', path)).statusCode).toBe(403);
      expect((await rest('hr.admin', 'DELETE', path)).statusCode).toBeLessThan(300);
      expect(await rows(path)).toEqual([]);
      expect(await there()).toEqual(before);
    } finally {
      await rest('hr.admin', 'POST', 'workplaces', workplace!);
    }
  });

  it.each([
    ['workplaces', { name: 'Test office', latitude: 52.52, longitude: 13.405, legal_entity: null, address: null, tags: [] }, { latitude: null, longitude: null, legal_entity: 'Test GmbH', address: 'Teststr. 1', tags: ['Production plant'] }],
    ['job_titles', { name: 'Test title', description: 'Tests things' }, { description: 'Tests more' }],
  ])('HR writes %s, everyone reads', async (table, row, change) => {
    const save = (user: string, body: object) => rest(user, 'POST', `${table}?on_conflict=name`, body);
    const path = `${table}?name=eq.${encodeURIComponent(row.name)}`;
    expect((await save('employee', row)).statusCode).toBe(403);
    try {
      expect((await save('hr.admin', row)).statusCode).toBe(201);
      expect((await save('hr.admin', { ...row, ...change })).statusCode).toBeLessThan(300);
      expect((await rest('employee', 'GET', path)).json()).toEqual([{ ...row, ...change }]);
    } finally {
      await rest('hr.admin', 'DELETE', path);
    }
    expect(await rows(path)).toEqual([]);
  });
});
