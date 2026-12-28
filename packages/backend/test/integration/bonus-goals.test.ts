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
  const setLimit = (max_percent: number) =>
    app.inject({
      method: 'POST',
      url: '/api/rest/bonus_goal_limits?on_conflict=person_id',
      headers: { ...CSRF, cookie: cookies['hr.admin']!, prefer: 'resolution=merge-duplicates' },
      payload: { person_id: ids.employee, max_percent },
    });

  beforeAll(async () => {
    app = await testApp();
    for (const user of ['hr.admin', 'manager', 'employee', 'ceo']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@nordlicht.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
      ids[user] = (await rows(user, `people?email=eq.${user}@nordlicht.example&select=id`))[0]!.id;
    }
    previousLimit = (await rows('hr.admin', `bonus_goal_limits?person_id=eq.${ids.employee}`))[0];
  });
  afterAll(async () => {
    for (const [user, path] of created) await rest(user, 'DELETE', path);
    if (previousLimit) await setLimit(previousLimit.max_percent as number);
    else await rest('hr.admin', 'DELETE', `bonus_goal_limits?person_id=eq.${ids.employee}`);
    await app?.close();
  });

  it('OKRs get a key from the database, by period and unit of the owner', async () => {
    const okr = { title: 'Test OKR', period: 'quarter', period_start: '2020-04-01', owner_person_id: ids.employee, key: 'mine' };
    const a = (await add('employee', 'okrs', okr)).row;
    const b = (await add('employee', 'okrs', okr)).row;
    expect(a.key).toMatch(/^2020-Q2-ENG-APP-WEB-\d+$/);
    expect(Number(String(b.key).split('-').pop())).toBe(Number(String(a.key).split('-').pop()) + 1);
    const patch = async (body: object) => ((await rest('employee', 'PATCH', `okrs?id=eq.${a.id}`, body)).json() as Row[])[0]!;
    expect(await patch({ key: 'mine', confidence: 'off_track' })).toMatchObject({ key: a.key, confidence: 'off_track' });
    expect((await patch({ period: 'year', period_start: '2020-01-01' })).key).toMatch(/^2020-ENG-APP-WEB-\d+$/);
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

  it('the employee acknowledges what they read; a changed goal must be acknowledged again', async () => {
    const { row } = await add('manager', 'bonus_goals', goal({ period_start: '2011-01-01' }));
    const one = async () => (await rows('employee', `bonus_goals?id=eq.${row.id}`))[0]!;
    const ack = async (user: string, seen: unknown) =>
      (await rest(user, 'POST', 'rpc/acknowledge_bonus_goal', { bonus_goal_id: row.id, seen_updated_at: seen })).statusCode;
    const patch = (body: object) => rest('manager', 'PATCH', `bonus_goals?id=eq.${row.id}`, body);

    expect((await patch({ acknowledged_at: '2020-01-01' })).statusCode).toBe(403);
    expect(await ack('manager', row.updated_at)).toBe(400);
    await patch({ title: 'Test goal 2' });
    expect(await ack('employee', row.updated_at)).toBe(400); // read before the change
    expect(await ack('employee', (await one()).updated_at)).toBe(204);
    expect((await one()).acknowledged_at).not.toBeNull();
    await patch({ achievement: 80 }); // the result is not part of the agreement
    expect((await one()).acknowledged_at).not.toBeNull();
    await patch({ description: 'more' });
    expect((await one()).acknowledged_at).toBeNull();
  });

  it('weights must add up to 100 % before goals are acknowledged and rated', async () => {
    const period_start = '2009-01-01';
    const a = (await add('manager', 'bonus_goals', goal({ period_start, weight: 66.6 }))).row;
    const one = async (id: string) => (await rows('employee', `bonus_goals?id=eq.${id}`))[0]!;
    const ack = async (id: string) =>
      (await rest('employee', 'POST', 'rpc/acknowledge_bonus_goal', { bonus_goal_id: id, seen_updated_at: (await one(id)).updated_at })).statusCode;
    const patch = async (id: string, body: object) => (await rest('manager', 'PATCH', `bonus_goals?id=eq.${id}`, body)).statusCode;
    expect(await ack(a.id)).toBe(400);
    expect(await patch(a.id, { achievement: 50 })).toBe(400);

    const b = (await add('manager', 'bonus_goals', goal({ period_start, weight: 33.4 }))).row;
    expect(await ack(a.id)).toBe(204);
    expect(await ack(b.id)).toBe(204);
    expect(await patch(a.id, { achievement: 50 })).toBe(200);

    // changing or removing one goal breaks the agreement on all of them
    expect(await patch(b.id, { weight: 40 })).toBe(200);
    expect((await one(a.id)).acknowledged_at).toBeNull();
    expect(await ack(a.id)).toBe(400);
    expect(await patch(b.id, { weight: 33.4 })).toBe(200);
    expect(await ack(a.id)).toBe(204);
    await rest('manager', 'DELETE', `bonus_goals?id=eq.${b.id}`);
    expect((await one(a.id)).acknowledged_at).toBeNull();
  });

  it('OKR entries of the change log follow the visibility of the OKR', async () => {
    const { row } = await add('employee', 'okrs', { title: 'Private', period: 'year', period_start: '2020-01-01', owner_person_id: ids.employee, visibility: 'private' });
    await rest('employee', 'POST', 'okr_key_results', { okr_id: row.id, title: 'KR', target_value: 5 });
    const log = `change_log?or=(row_id.eq.${row.id},new_data->>okr_id.eq.${row.id})&subject_person_id=eq.${ids.employee}`;
    expect((await rows('employee', log)).map((e) => e.table_name).sort()).toEqual(['okr_key_results', 'okrs']);
    expect(await rows('hr.admin', log)).toEqual([]);
  });

  it('achievement goes up to the maximum of the employee, which HR sets', async () => {
    const { row } = await add('manager', 'bonus_goals', goal({ period_start: '2012-01-01' }));
    const achieve = async (achievement: number) => (await rest('manager', 'PATCH', `bonus_goals?id=eq.${row.id}`, { achievement })).statusCode;
    expect((await setLimit(100)).statusCode).toBeLessThan(300);
    expect(await achieve(101)).toBe(400);
    expect(await achieve(-1)).toBe(400);
    expect((await setLimit(200)).statusCode).toBeLessThan(300);
    expect(await achieve(200)).toBe(200);
    expect(await achieve(201)).toBe(400);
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
