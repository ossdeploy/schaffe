/** api.directory_as_of: the directory at an instant, rebuilt from the change log. Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown>;

describe.skipIf(!hasLiveEnv)('directory at a point in time (live stack)', () => {
  let app: FastifyInstance;
  let hr: string;
  let employee: string;
  let employeeId: string;

  const login = async (email: string) => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email } });
    return { cookie: cookieHeader(cookiesFrom(res)), id: res.json().me.personId as string };
  };
  const rest = (cookie: string, path: string, method: 'GET' | 'PATCH' = 'GET', payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie, prefer: 'return=representation' }, payload });
  const asOf = async (at: string, filter: string) => {
    const res = await rest(hr, `rpc/directory_as_of?as_of=${encodeURIComponent(at)}&${filter}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as Row[];
  };
  /** an instant between two requests (the change log uses the database clock) */
  const instant = async () => {
    await new Promise((r) => setTimeout(r, 20));
    const { rows } = (await app.schaffe.db.raw(`select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`)) as { rows: { at: string }[] };
    await new Promise((r) => setTimeout(r, 20));
    return rows[0]!.at;
  };

  beforeAll(async () => {
    app = await testApp();
    hr = (await login('hr.admin@blackforest-sensors.example')).cookie;
    ({ cookie: employee, id: employeeId } = await login('employee@blackforest-sensors.example'));
  });
  afterAll(async () => {
    await app?.close();
  });

  it('shows the state recorded at the instant, not later changes', async () => {
    const title = async (at: string) => (await asOf(at, `person_id=eq.${employeeId}&is_primary=is.true`))[0]!.job_title;
    const original = ((await rest(hr, `people?id=eq.${employeeId}`)).json() as Row[])[0]!.job_title;
    const before = await instant();
    await rest(hr, `people?id=eq.${employeeId}`, 'PATCH', { job_title: 'Point-in-time test' });
    try {
      const after = await instant();
      expect(await title(before)).toBe(original);
      expect(await title(after)).toBe('Point-in-time test');
    } finally {
      await rest(hr, `people?id=eq.${employeeId}`, 'PATCH', { job_title: original as string });
    }
  });

  it('team moves: the demo employee was in another team two years ago', async () => {
    const day = new Date(Date.now() - 2 * 365 * 86_400_000).toISOString();
    const [past] = await asOf(day, `person_id=eq.${employeeId}&is_primary=is.true`);
    const [now] = await asOf(await instant(), `person_id=eq.${employeeId}&is_primary=is.true`);
    expect(past).toMatchObject({ org_unit_code: 'ENG-ROB', division_code: 'ENG' });
    expect(now).toMatchObject({ org_unit_code: 'ENG-SW', division_code: 'ENG', manager_name: 'Jonas Becker' });
  });

  it('rejects the future and is HR only', async () => {
    expect((await rest(hr, 'rpc/directory_as_of?as_of=2999-01-01T00:00:00Z')).statusCode).toBe(400);
    expect((await rest(employee, 'rpc/directory_as_of?as_of=2026-01-01T00:00:00Z')).statusCode).toBe(403);
  });
});
