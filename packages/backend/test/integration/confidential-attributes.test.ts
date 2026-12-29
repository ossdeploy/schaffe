/** Who sees absences, retirement and planned changes (RLS, masked views, change log). Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };

// employee → manager → … → ceo; hr.admin → … → ceo, so employee and manager are only colleagues of hr.admin
describe.skipIf(!hasLiveEnv)('confidential and planned changes (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const created: string[] = [];

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const rows = async (user: string, path: string) => (await rest(user, 'GET', path)).json() as Row[];
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const add = async (person: string, attribute_key: string, value: unknown, valid_from: string, valid_to: string | null) => {
    const res = await rest('hr.admin', 'POST', 'person_attributes', { person_id: ids[person], attribute_key, value, valid_from, valid_to });
    expect(res.statusCode, res.body).toBe(201);
    const row = (res.json() as Row[])[0]!;
    created.push(row.id);
    expect(row).toMatchObject({ attribute_key, value, valid_from, valid_to });
    return row.id;
  };
  /** users that see the attribute row, and those that see it in the change log */
  const seenBy = async (id: string) => {
    const seen: string[] = [];
    for (const user of ['hr.admin', 'ceo', 'manager', 'employee']) {
      const [row, log] = [await rows(user, `person_attributes?id=eq.${id}`), await rows(user, `change_log?row_id=eq.${id}`)];
      expect(log.length, `change log for ${user}`).toBe(row.length);
      if (row.length) seen.push(user);
    }
    return seen;
  };

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'manager', 'employee', 'ceo']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
      ids[user] = res.json().me.personId;
    }
  });
  afterAll(async () => {
    for (const id of created) await rest('hr.admin', 'DELETE', `person_attributes?id=eq.${id}`);
    await app?.close();
  });

  it('past leave: HR, all line managers above and the person, not colleagues', async () => {
    expect(await seenBy(await add('employee', 'parental_leave', true, '1990-01-01', '1990-01-31'))).toEqual(['hr.admin', 'ceo', 'manager', 'employee']);
    expect(await seenBy(await add('hr.admin', 'parental_leave', true, '1990-01-01', '1990-01-31'))).toEqual(['hr.admin', 'ceo']);
  });

  it('planned leave and retirement: also the person, not colleagues', async () => {
    expect(await seenBy(await add('employee', 'parental_leave', true, day(3000), day(3030)))).toEqual(['hr.admin', 'ceo', 'manager', 'employee']);
    expect(await seenBy(await add('hr.admin', 'parental_leave', true, day(3000), day(3030)))).toEqual(['hr.admin', 'ceo']);
    expect(await seenBy(await add('employee', 'work_model', 'office', '1990-01-01', '1990-01-31'))).toEqual(['hr.admin', 'ceo', 'manager', 'employee']);
    expect(await seenBy(await add('hr.admin', 'retirement_date', day(4000), '1990-01-01', '1990-01-31'))).toEqual(['hr.admin', 'ceo']);
  });

  it.each(['parental_leave', 'out_of_office'])('colleagues only learn that somebody is out of office: %s', async (key) => {
    const path = `people?id=eq.${ids['hr.admin']}`;
    expect((await rows('employee', path))[0]!.out_of_office).toBe(false);
    const id = await add('hr.admin', key, true, day(-3), day(3));
    try {
      const person = (await rows('employee', path))[0]!;
      expect(person).toMatchObject({ out_of_office: true, status: 'active' });
      expect(await seenBy(id)).toEqual(['hr.admin', 'ceo']);
    } finally {
      await rest('hr.admin', 'DELETE', `person_attributes?id=eq.${id}`);
    }
  });

  it('the leaving reason of former colleagues stays private', async () => {
    const former = 'people?status=eq.left&end_reason=not.is.null&limit=1';
    expect(await rows('hr.admin', former)).toHaveLength(1);
    expect(await rows('employee', former)).toEqual([]);
    expect(await rows('employee', 'change_log?table_name=eq.people&new_data->>end_reason=not.is.null&limit=1')).toEqual([]);
  });

  it('the end of a running record does not give the next change away', async () => {
    // demo data: both have a planned change of the employment level
    const query = (user: string) => `person_attributes?person_id=eq.${ids[user]}&attribute_key=eq.employment_level&is_current=is.true`;
    for (const user of ['employee', 'manager', 'ceo', 'hr.admin']) expect((await rows(user, query('employee')))[0]!.valid_to).toBeTruthy();
    for (const user of ['employee', 'manager']) expect((await rows(user, query('hr.admin')))[0]).toMatchObject({ value: 75, valid_to: null });
    const future = (user: string) => `person_attributes?person_id=eq.${ids[user]}&valid_from=gt.${day(0)}`;
    expect((await rows('employee', future('employee'))).length).toBeGreaterThan(0);
    expect(await rows('employee', future('hr.admin'))).toEqual([]);
  });

  it('a planned last day: written by HR, seen by HR and above, gone from status and change log for others', async () => {
    const path = `people?id=eq.${ids['hr.admin']}`;
    const res = await rest('hr.admin', 'PATCH', path, { end_date: day(30), end_reason: 'Test' });
    try {
      expect(res.statusCode, res.body).toBe(200);
      expect((res.json() as Row[])[0]).toMatchObject({ end_date: day(30), status: 'leaving' });
      const log = `change_log?table_name=eq.people&row_id=eq.${ids['hr.admin']}&new_data->>end_date=eq.${day(30)}`;
      expect((await rows('ceo', path))[0]).toMatchObject({ end_date: day(30), end_reason: 'Test', status: 'leaving' });
      expect((await rows('ceo', log)).length).toBeGreaterThan(0);
      expect((await rows('manager', path))[0]).toMatchObject({ end_date: null, end_reason: null, status: 'active' });
      expect(await rows('manager', log)).toEqual([]);
    } finally {
      const back = await rest('hr.admin', 'PATCH', path, { end_date: null, end_reason: null });
      expect((back.json() as Row[])[0]).toMatchObject({ end_date: null, status: 'active' });
    }
  });

  it('new colleagues keep their unit and manager', async () => {
    const [joiner] = await rows('employee', 'people?status=eq.preboarding&limit=1');
    expect(joiner!.primary_org_unit_id).toBeTruthy();
    expect(joiner!.manager_id).toBeTruthy();
  });
});
