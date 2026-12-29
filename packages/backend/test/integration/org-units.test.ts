/** Adding and removing org units (HR). Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };

describe.skipIf(!hasLiveEnv)('add and remove org units (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const created: string[] = [];

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]! }, payload });
  const rows = async (path: string) => (await rest('hr.admin', 'GET', path)).json() as Row[];
  const add = async (code: string, parent_id?: string, valid_from?: string) => {
    const res = await rest('hr.admin', 'POST', 'rpc/add_org_unit', { code, name: `Test ${code}`, kind: 'team', parent_id, valid_from });
    expect(res.statusCode).toBe(200);
    created.push(res.json() as string);
    return res.json() as string;
  };
  const remove = (unit_id: string, user = 'hr.admin', effective_on?: string) => rest(user, 'POST', 'rpc/remove_org_unit', { unit_id, effective_on });
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'employee']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
    }
  });
  afterAll(async () => {
    for (const id of created.reverse()) await rest('hr.admin', 'DELETE', `org_units?id=eq.${id}`);
    await app?.close();
  });

  it('only HR may', async () => {
    const [unit] = await rows('org_units?code=eq.ENG-SW&select=id');
    expect((await rest('employee', 'POST', 'rpc/add_org_unit', { code: 'TST-X', name: 'x', kind: 'team' })).statusCode).toBe(403);
    expect((await remove(unit!.id, 'employee')).statusCode).toBe(403);
  });

  it('adds below a parent, all or nothing', async () => {
    const [eng] = await rows('org_units?code=eq.ENG&select=id');
    const id = await add('TST-A', eng!.id);
    expect(await rows(`org_units?id=eq.${id}&select=primary_parent_id,valid_to`)).toEqual([{ primary_parent_id: eng!.id, valid_to: null }]);
    const bad = await rest('hr.admin', 'POST', 'rpc/add_org_unit', { code: 'TST-BAD', name: 'x', kind: 'team', parent_id: '00000000-0000-4000-8000-000000000000' });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    expect(await rows('org_units?code=eq.TST-BAD')).toEqual([]);
  });

  it('refuses units in use, ends units with history, deletes unused ones', async () => {
    const [web] = await rows('org_units?code=eq.ENG-SW&select=id');
    const [eng] = await rows('org_units?code=eq.ENG&select=id');
    expect((await remove(web!.id)).json()).toMatchObject({ message: expect.stringContaining('still has') });
    expect((await remove(eng!.id)).json()).toMatchObject({ message: expect.stringContaining('sub-units') });

    const parent = await add('TST-P', undefined, '2020-01-01');
    const child = await add('TST-C', parent, '2020-01-01');
    const [person] = await rows('people?email=eq.employee@blackforest-sensors.example&select=id');
    const past = { person_id: person!.id, org_unit_id: child, valid_from: '2020-01-01', valid_to: '2020-12-31' };
    expect((await rest('hr.admin', 'POST', 'memberships', past)).statusCode).toBe(201);
    expect((await remove(parent)).statusCode).toBe(400);
    expect((await remove(child)).json()).toBe(day(-1));
    expect((await rows(`memberships?org_unit_id=eq.${child}`)).length).toBe(1);
    expect((await remove(parent)).json()).toBe(day(-1)); // its ended sub-unit is history too

    const unused = await add('TST-U');
    expect((await remove(unused)).json()).toBeNull();
    expect(await rows(`org_units?id=eq.${unused}`)).toEqual([]);
  });

  it('plans ahead: only HR sees it, in the live view', async () => {
    const [eng] = await rows('org_units?code=eq.ENG&select=id');
    const id = await add('TST-F', eng!.id, day(10));
    expect((await remove(id, 'hr.admin', day(20))).json()).toBe(day(19));
    expect(await rows(`org_units?id=eq.${id}&select=valid_from,valid_to`)).toEqual([{ valid_from: day(10), valid_to: day(19) }]);
    expect((await rows(`rpc/org_units_as_of?on_date=${day(0)}`)).some((u) => u.id === id)).toBe(false);
    expect((await rest('hr.admin', 'GET', `rpc/org_units_as_of?on_date=${day(1)}`)).statusCode).toBe(400);

    const seen = async (path: string) => (await rest('employee', 'GET', path)).json();
    expect(await seen(`org_units?id=eq.${id}`)).toEqual([]);
    expect(await seen(`org_unit_edges?child_id=eq.${id}`)).toEqual([]);
    expect(await seen(`change_log?row_id=eq.${id}`)).toEqual([]);
    expect((await rest('employee', 'GET', `rpc/org_units_as_of?on_date=${day(0)}`)).statusCode).toBe(403);

    // the planned end of a running unit; HR can take it back
    const running = await add('TST-R');
    expect((await remove(running, 'hr.admin', day(5))).json()).toBe(day(4));
    expect(await seen(`org_units?id=eq.${running}&select=valid_to`)).toEqual([{ valid_to: null }]);
    expect((await rest('hr.admin', 'PATCH', `org_units?id=eq.${running}`, { valid_to: null })).statusCode).toBe(204);
    expect(await rows(`org_units?id=eq.${running}&select=valid_to`)).toEqual([{ valid_to: null }]);
  });

  it('keeps the purpose, which only HR edits', async () => {
    const id = await add('TST-M');
    const patch = (user: string) => rest(user, 'PATCH', `org_units?id=eq.${id}`, { purpose: 'Keeps the lights on' });
    expect((await patch('employee')).statusCode).toBe(403);
    expect((await patch('hr.admin')).statusCode).toBe(204);
    expect((await rest('employee', 'GET', `org_units?id=eq.${id}&select=purpose`)).json()).toEqual([{ purpose: 'Keeps the lights on' }]);
  });

  it('shows today like the live view, and fewer or other units in the past', async () => {
    const pick = (u: Row) => [u.id, u.name, u.primary_parent_id, u.member_count, u.total_headcount, u.lead_person_id];
    const live = await rows(`org_units?valid_from=lte.${day(0)}&or=(valid_to.is.null,valid_to.gte.${day(0)})&order=id`);
    const today = await rows(`rpc/org_units_as_of?on_date=${day(0)}&order=id`);
    expect(today.map(pick)).toEqual(live.map(pick));
    expect((await rows('rpc/org_units_as_of?on_date=1990-01-01')).length).toBe(0);
  });
});
