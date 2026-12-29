/** OKR keys and confidence; who sees, sets and acknowledges bonus goals (RLS). Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

type Row = Record<string, unknown> & { id: string };

describe.skipIf(!hasLiveEnv)('OKRs and bonus goals (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const created: Array<[user: string, path: string]> = [];
  let previousLimit: Row | undefined;

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const rows = async (user: string, path: string) => (await rest(user, 'GET', path)).json() as Row[];
  const add = async (user: string, table: 'okrs' | 'bonus_goals', body: object) => {
    const res = await rest(user, 'POST', table, body);
    const row = res.statusCode === 201 ? (res.json() as Row[])[0]! : null;
    if (row) created.push([user, `${table}?id=eq.${row.id}`]);
    return { status: res.statusCode, row: row! };
  };
  const goal = (more: object = {}) => ({ person_id: ids.employee, title: 'Test goal', period: 'year', period_start: '2020-01-01', weight: 100, ...more });
  const setLimit = (max_percent: number, min_percent = 0) =>
    app.inject({
      method: 'POST',
      url: '/api/rest/bonus_goal_limits?on_conflict=person_id',
      headers: { ...CSRF, cookie: cookies['hr.admin']!, prefer: 'resolution=merge-duplicates' },
      payload: { person_id: ids.employee, min_percent, max_percent },
    });

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'manager', 'employee', 'ceo']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
      ids[user] = (await rows(user, `people?email=eq.${user}@blackforest-sensors.example&select=id`))[0]!.id;
    }
    previousLimit = (await rows('hr.admin', `bonus_goal_limits?person_id=eq.${ids.employee}`))[0];
  });
  afterAll(async () => {
    for (const [user, path] of created) await rest(user, 'DELETE', path);
    if (previousLimit) await setLimit(previousLimit.max_percent as number, previousLimit.min_percent as number);
    else await rest('hr.admin', 'DELETE', `bonus_goal_limits?person_id=eq.${ids.employee}`);
    await app?.close();
  });

  it('OKRs get a key from the database, by period and unit of the owner', async () => {
    const okr = { title: 'Test OKR', period: 'quarter', period_start: '2020-04-01', owner_person_id: ids.employee, key: 'mine' };
    const a = (await add('employee', 'okrs', okr)).row;
    const b = (await add('employee', 'okrs', okr)).row;
    expect(a.key).toMatch(/^2020-Q2-ENG-SW-\d+$/);
    expect(Number(String(b.key).split('-').pop())).toBe(Number(String(a.key).split('-').pop()) + 1);
    const patch = async (body: object) => ((await rest('employee', 'PATCH', `okrs?id=eq.${a.id}`, body)).json() as Row[])[0]!;
    expect(await patch({ key: 'mine', confidence: 'off_track' })).toMatchObject({ key: a.key, confidence: 'off_track' });
    expect((await patch({ period: 'year', period_start: '2020-01-01' })).key).toMatch(/^2020-ENG-SW-\d+$/);
  });

  it('only the current line manager sets goals; only the person, the manager and HR see them', async () => {
    const { status, row } = await add('manager', 'bonus_goals', goal({ period_start: '2010-01-01' }));
    expect(status).toBe(201);
    expect(row).toMatchObject({ created_by: ids.manager, acknowledged_at: null, can_edit: true, achievement: null });
    for (const user of ['employee', 'hr.admin', 'ceo']) expect((await add(user, 'bonus_goals', goal({ period_start: '2010-01-01' }))).status).toBe(403);
    expect((await add('manager', 'bonus_goals', goal({ period_start: '2010-01-01', person_id: ids.manager }))).status).toBe(403);
    expect((await add('manager', 'bonus_goals', goal({ period_start: '2010-01-01', acknowledged_at: '2020-01-01' }))).status).toBe(403);

    for (const user of ['employee', 'hr.admin', 'manager']) {
      expect(await rows(user, `bonus_goals?id=eq.${row.id}`)).toHaveLength(1);
      expect(await rows(user, `change_log?row_id=eq.${row.id}`)).toHaveLength(1);
    }
    expect(await rows('ceo', `bonus_goals?id=eq.${row.id}`)).toEqual([]);
    expect(await rows('ceo', `change_log?row_id=eq.${row.id}`)).toEqual([]);
    expect((await rest('employee', 'PATCH', `bonus_goals?id=eq.${row.id}`, { weight: 100 })).json()).toEqual([]);
    expect((await rest('hr.admin', 'PATCH', `bonus_goals?id=eq.${row.id}`, { weight: 100 })).json()).toEqual([]);
  });

  /** `seen`: the goals as the employee read them */
  const ack = async (user: string, seen: Row[]) =>
    (await rest(user, 'POST', 'rpc/acknowledge_bonus_goals', { goals: seen.map((g) => ({ id: g.id, updated_at: g.updated_at })) })).statusCode;

  it('the employee acknowledges all goals of a period as read; a change of one removes it from all', async () => {
    const period_start = '2011-01-01';
    const a = (await add('manager', 'bonus_goals', goal({ period_start, weight: 60 }))).row;
    const b = (await add('manager', 'bonus_goals', goal({ period_start, weight: 40 }))).row;
    const other = (await add('manager', 'bonus_goals', goal({ period: 'quarter', period_start }))).row;
    const set = () => rows('employee', `bonus_goals?period=eq.year&period_start=eq.${period_start}&person_id=eq.${ids.employee}&order=weight.desc`);
    const acknowledged = async () => (await set()).map((g) => g.acknowledged_at != null);
    const patch = (body: object) => rest('manager', 'PATCH', `bonus_goals?id=eq.${b.id}`, body);

    expect((await patch({ acknowledged_at: '2020-01-01' })).statusCode).toBe(403);
    expect(await ack('manager', await set())).toBe(400);
    expect(await ack('employee', [])).toBe(400);
    expect(await ack('employee', [a])).toBe(400); // not all of them
    expect(await ack('employee', [...(await set()), other])).toBe(400); // another period
    const before = await set();
    await patch({ title: 'Test goal 2' });
    expect(await ack('employee', before)).toBe(400); // read before the change
    expect(await ack('employee', await set())).toBe(204);
    expect(await acknowledged()).toEqual([true, true]);
    await patch({ achievement: 80 }); // the result is not part of the agreement
    await patch({ title: 'Test goal 2' }); // nothing changed
    expect(await acknowledged()).toEqual([true, true]);
    await patch({ description: 'more' });
    expect(await acknowledged()).toEqual([false, false]);
  });

  it('weights must add up to 100 % before goals are acknowledged and rated', async () => {
    const period_start = '2009-01-01';
    const set = () => rows('employee', `bonus_goals?period_start=eq.${period_start}&person_id=eq.${ids.employee}`);
    const patch = async (id: string, body: object) => (await rest('manager', 'PATCH', `bonus_goals?id=eq.${id}`, body)).statusCode;
    const a = (await add('manager', 'bonus_goals', goal({ period_start, weight: 66.6 }))).row;
    expect(await ack('employee', await set())).toBe(400);
    expect(await patch(a.id, { achievement: 50 })).toBe(400);

    const b = (await add('manager', 'bonus_goals', goal({ period_start, weight: 33.4 }))).row;
    expect(await ack('employee', await set())).toBe(204);
    expect(await patch(a.id, { achievement: 50 })).toBe(200);

    // removing one goal breaks the agreement on all of them
    await rest('manager', 'DELETE', `bonus_goals?id=eq.${b.id}`);
    expect((await set()).map((g) => g.acknowledged_at)).toEqual([null]);
    expect(await ack('employee', await set())).toBe(400);
  });

  it('a shared goal is changed for everybody at once, but only by their line manager', async () => {
    const [other] = await rows('manager', `reporting_lines?manager_id=eq.${ids.manager}&line_type=eq.solid&valid_to=is.null&person_id=neq.${ids.employee}&select=person_id&limit=1`);
    const a = (await add('manager', 'bonus_goals', goal({ period_start: '2008-01-01' }))).row;
    const b = (await add('manager', 'bonus_goals', goal({ period_start: '2008-01-01', person_id: other!.person_id, shared_id: a.shared_id }))).row;
    expect(b.shared_id).toBe(a.shared_id);
    const patch = async (user: string) => (await rest(user, 'PATCH', `bonus_goals?id=in.(${a.id},${b.id})`, { title: 'Test goal for all' })).json() as Row[];
    expect(await patch('employee')).toEqual([]);
    expect((await patch('manager')).map((g) => g.title)).toEqual(['Test goal for all', 'Test goal for all']);
    expect(await rows('employee', `bonus_goals?shared_id=eq.${a.shared_id}`)).toHaveLength(1);
    // a version of its own remembers where it comes from
    const fork = { title: 'Test goal of one', shared_id: '00000000-0000-4000-8000-000000000001', forked_from: a.shared_id };
    expect((await rest('manager', 'PATCH', `bonus_goals?id=eq.${a.id}`, fork)).json()).toMatchObject([fork]);
    expect((await rows('manager', `bonus_goals?shared_id=eq.${a.shared_id}`)).map((g) => g.id)).toEqual([b.id]);
  });

  it('a reporting period belongs to the manager who opened it', async () => {
    const period = { period: 'quarter', period_start: '2007-04-01' };
    const path = 'goal_periods?period=eq.quarter&period_start=eq.2007-04-01';
    expect((await rest('manager', 'POST', 'goal_periods', { ...period, period_start: '2007-04-02' })).statusCode).toBe(400);
    expect((await rest('manager', 'POST', 'goal_periods', period)).statusCode).toBe(201);
    created.push(['manager', path]);
    expect(await rows('manager', path)).toMatchObject([{ ...period, period_end: '2007-06-30' }]);
    for (const user of ['employee', 'hr.admin']) {
      expect(await rows(user, path)).toEqual([]);
      await rest(user, 'DELETE', path);
    }
    expect(await rows('manager', path)).toHaveLength(1);
  });

  it('OKR entries of the change log follow the visibility of the OKR', async () => {
    const { row } = await add('employee', 'okrs', { title: 'Private', period: 'year', period_start: '2020-01-01', owner_person_id: ids.employee, visibility: 'private' });
    await rest('employee', 'POST', 'okr_key_results', { okr_id: row.id, title: 'KR', target_value: 5 });
    const log = `change_log?or=(row_id.eq.${row.id},new_data->>okr_id.eq.${row.id})&subject_person_id=eq.${ids.employee}`;
    expect((await rows('employee', log)).map((e) => e.table_name).sort()).toEqual(['okr_key_results', 'okrs']);
    expect(await rows('hr.admin', log)).toEqual([]);
  });

  it('achievement stays between the minimum and maximum of the employee, which HR sets', async () => {
    const { row } = await add('manager', 'bonus_goals', goal({ period_start: '2012-01-01' }));
    const achieve = async (achievement: number) => (await rest('manager', 'PATCH', `bonus_goals?id=eq.${row.id}`, { achievement })).statusCode;
    expect((await setLimit(100)).statusCode).toBeLessThan(300);
    expect(await achieve(101)).toBe(400);
    expect(await achieve(-1)).toBe(400);
    expect((await setLimit(200)).statusCode).toBeLessThan(300);
    expect(await achieve(200)).toBe(200);
    expect(await achieve(201)).toBe(400);
    expect((await setLimit(200, 50)).statusCode).toBeLessThan(300);
    expect(await achieve(49)).toBe(400);
    expect(await achieve(50)).toBe(200);
    expect((await rows('employee', `bonus_goals?id=eq.${row.id}`))[0]).toMatchObject({ min_percent: 50, max_percent: 200 });
    expect((await setLimit(100, 100)).statusCode).toBe(400);
    expect((await rest('manager', 'POST', 'bonus_goal_limits', { person_id: ids.employee, max_percent: 500 })).statusCode).toBe(403);
    expect(await rows('ceo', `bonus_goal_limits?person_id=eq.${ids.employee}`)).toEqual([]);
  });

  it('goals reference OKRs the manager can see', async () => {
    const priv = (await add('employee', 'okrs', { title: 'Private', period: 'year', period_start: '2020-01-01', owner_person_id: ids.employee, visibility: 'private' })).row;
    const open = (await add('employee', 'okrs', { title: 'Open', period: 'year', period_start: '2020-01-01', owner_person_id: ids.employee })).row;
    expect((await add('manager', 'bonus_goals', goal({ period_start: '2013-01-01', okr_ids: [priv.id] }))).status).toBe(409);
    const { row } = await add('manager', 'bonus_goals', goal({ period_start: '2013-01-01', okr_ids: [open.id] }));
    expect(row.okrs).toEqual([{ id: open.id, key: open.key, title: 'Open' }]);
  });
});
