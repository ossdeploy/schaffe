/** Company deadlines: who sees which, and that only HR sets them. Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown>;
/** no demo data in this year */
const PERIOD = 2050;

describe.skipIf(!hasLiveEnv)('deadlines (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const mine = async (user: string) =>
    ((await rest(user, 'GET', `rpc/my_deadlines?period=eq.${PERIOD}`)).json() as Row[]).map((d) => `${d.about} ${d.due_on}`);
  /** one step per level; the day tells the level */
  const set = (rows: object[]) => rest('hr.admin', 'POST', 'deadlines', rows);

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'manager', 'employee', 'ceo']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
    }
    await rest('hr.admin', 'DELETE', `deadlines?period=eq.${PERIOD}`);
    const res = await set([0, 1, 2, 3, 4].map((level) => ({ period: PERIOD, level, step: 'performance_self', due_on: `${PERIOD}-01-1${level}` })));
    expect(res.statusCode).toBe(201);
  });
  afterAll(async () => {
    await rest('hr.admin', 'DELETE', `deadlines?period=eq.${PERIOD}`);
    await app?.close();
  });

  it('each person gets the dates of their level, a manager also those of the reports', async () => {
    expect(await mine('ceo')).toEqual([`me ${PERIOD}-01-10`, `reports ${PERIOD}-01-11`]);
    expect(await mine('manager')).toEqual([`me ${PERIOD}-01-12`, `reports ${PERIOD}-01-13`]);
    expect(await mine('employee')).toEqual([`me ${PERIOD}-01-13`]);
  });

  it('other levels stay hidden, except from HR', async () => {
    const seen = async (user: string) => ((await rest(user, 'GET', `deadlines?period=eq.${PERIOD}&order=level`)).json() as Row[]).map((d) => d.level);
    expect(await seen('employee')).toEqual([3]);
    expect(await seen('manager')).toEqual([2, 3]);
    expect(await seen('hr.admin')).toEqual([0, 1, 2, 3, 4]);
  });

  it('only HR writes and sees the settings', async () => {
    for (const user of ['employee', 'manager', 'ceo']) {
      expect((await rest(user, 'POST', 'deadlines', { period: PERIOD, level: 3, step: 'goals_set', due_on: `${PERIOD}-02-01` })).statusCode).toBe(403);
      expect((await rest(user, 'PATCH', `deadlines?period=eq.${PERIOD}`, { due_on: `${PERIOD}-02-01` })).statusCode).toBe(403);
      expect((await rest(user, 'DELETE', `deadlines?period=eq.${PERIOD}`)).statusCode).toBe(403);
      expect((await rest(user, 'GET', 'deadline_settings')).statusCode).toBe(403);
      expect((await rest(user, 'GET', 'rpc/hierarchy_levels')).statusCode).toBe(403);
    }
    const levels = (await rest('hr.admin', 'GET', 'rpc/hierarchy_levels')).json() as { level: number; people: number }[];
    expect(levels.map((l) => l.level)).toEqual(levels.map((_, i) => i));
    expect(levels[0]!.people).toBeGreaterThan(0);
  });

  it('a deadline with a title of its own: HR writes it, everyone reads it', async () => {
    const row = { title: 'Test inventory', description: 'Count everything', starts_on: null, due_on: `${PERIOD}-06-30` };
    const path = `custom_deadlines?due_on=gte.${PERIOD}-01-01`;
    const seen = async (user: string) => (await rest(user, 'GET', `${path}&select=title,description,starts_on,due_on`)).json();
    try {
      expect((await rest('employee', 'POST', 'custom_deadlines', row)).statusCode).toBe(403);
      expect((await rest('hr.admin', 'POST', 'custom_deadlines', { ...row, title: ' ' })).statusCode).toBe(400);
      expect((await rest('hr.admin', 'POST', 'custom_deadlines', { ...row, starts_on: `${PERIOD}-07-01` })).statusCode).toBe(400);
      expect((await rest('hr.admin', 'POST', 'custom_deadlines', row)).statusCode).toBe(201);
      for (const user of ['employee', 'manager', 'ceo', 'hr.admin']) expect(await seen(user)).toEqual([row]);
      expect((await rest('manager', 'PATCH', path, { title: 'x' })).statusCode).toBe(403);
      expect((await rest('employee', 'DELETE', path)).statusCode).toBe(403);
      expect((await rest('hr.admin', 'PATCH', path, { description: null })).statusCode).toBeLessThan(300);
      expect(await seen('employee')).toEqual([{ ...row, description: null }]);
    } finally {
      await rest('hr.admin', 'DELETE', path);
    }
    expect(await seen('hr.admin')).toEqual([]);
  });

  it('refuses an end before the start, and nothing else about the order', async () => {
    const row = { period: PERIOD, level: 1, step: 'performance_manager' };
    expect((await set([{ ...row, starts_on: `${PERIOD}-03-02`, due_on: `${PERIOD}-03-01` }])).statusCode).toBe(400);
    // before the self-evaluation, and before the level above
    expect((await set([{ ...row, starts_on: `${PERIOD}-01-01`, due_on: `${PERIOD}-01-01` }])).statusCode).toBe(201);
  });
});
