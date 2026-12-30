import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createKnex } from '../../src/lib/sessions.js';
import { cookieHeader, cookiesFrom, CSRF, hasLiveEnv, testApp } from '../helpers/app.js';

const HR = 'hr.admin@blackforest-sensors.example';
const EMPLOYEE = 'employee@blackforest-sensors.example';

describe.skipIf(!hasLiveEnv)('impersonation (live stack)', () => {
  const db = hasLiveEnv ? createKnex(process.env.DATABASE_URL!) : (null as never);
  let app: FastifyInstance;
  let mia: string;
  const signIn = async (email: string) => cookieHeader(cookiesFrom(await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email } })));
  const get = async (cookie: string, url: string) => (await app.inject({ method: 'GET', url, headers: { cookie } })).json();
  const start = (cookie: string, personId = mia) => app.inject({ method: 'POST', url: '/api/impersonation', headers: { cookie, ...CSRF }, payload: { personId } });
  const stop = (cookie: string) => app.inject({ method: 'DELETE', url: '/api/impersonation', headers: { cookie, ...CSRF } });
  const viewing = async () => {
    const cookie = await signIn(HR);
    expect((await start(cookie)).statusCode).toBe(204);
    return cookie;
  };

  beforeAll(async () => {
    app = await testApp();
    mia = (await db('schaffe.people').where({ email: EMPLOYEE }).first('id')).id;
  });
  afterAll(async () => {
    await db('schaffe.impersonations').delete();
    await app?.close();
    await db?.destroy();
  });

  it('is for HR only, for somebody else who works here', async () => {
    const hr = await signIn(HR);
    for (const email of [EMPLOYEE, 'manager@blackforest-sensors.example', 'ceo@blackforest-sensors.example']) expect((await start(await signIn(email), (await get(hr, '/api/me')).personId)).statusCode, email).toBe(403);
    expect((await start(hr, (await get(hr, '/api/me')).personId)).statusCode).toBe(403);
    const left = await db('schaffe.people').whereRaw('end_date < current_date').first('id');
    expect((await start(hr, left.id)).statusCode).toBe(404);
    expect((await get(hr, '/api/me')).impersonator).toBeNull();
  });

  it('shows what the person sees, and gives HR their own view back', async () => {
    const own = await signIn(EMPLOYEE);
    const cookie = await viewing();
    expect(await get(cookie, '/api/me')).toMatchObject({ email: EMPLOYEE, personId: mia, role: 'schaffe_employee', impersonator: { name: 'Lena Hoffmann' } });
    for (const url of ['/api/rest/bonus_goals?select=id&order=id', '/api/rest/growth_talks?select=id&order=id', '/api/rest/rpc/my_deadlines', '/api/rest/training_records?select=id&order=id']) expect(await get(cookie, url), url).toEqual(await get(own, url));
    expect((await stop(cookie)).statusCode).toBe(204);
    expect(await get(cookie, '/api/me')).toMatchObject({ email: HR, role: 'schaffe_hr', impersonator: null });
  });

  it('changes nothing', async () => {
    const cookie = await viewing();
    const { id: talk } = (await get(cookie, '/api/rest/growth_talks?select=id&limit=1'))[0];
    for (const [method, url, payload] of [
      ['PATCH', `/api/rest/growth_talks?id=eq.${talk}`, { shared_notes: { x: 'y' } }],
      ['POST', '/api/rest/growth_talk_private_notes', { talk_id: talk, body: 'x' }],
      ['DELETE', '/api/rest/okrs?id=not.is.null', undefined],
      ['PUT', '/api/admin/role-grants/a@b.com', { role: 'schaffe_hr' }],
      ['POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }],
      ['POST', '/api/access-tokens', { name: 'x' }],
      ['POST', `/api/trainings/${talk}/launch`, undefined],
      ['POST', '/api/impersonation', { personId: talk }],
    ] as const) {
      const res = await app.inject({ method, url, headers: { cookie, ...CSRF }, payload });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.body).toContain('Nothing can be changed');
    }
    expect((await app.inject({ method: 'GET', url: '/api/access-tokens', headers: { cookie } })).statusCode).toBe(403);
  });

  it('keeps private what the person keeps from HR', async () => {
    const own = await signIn(EMPLOYEE);
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url: `/api/rest/${url}`, headers: { cookie: own, ...CSRF, prefer: 'return=representation' }, payload });
    const SECRET = 'only-for-mia';
    const okr = (await post('okrs', { title: SECRET, visibility: 'private', owner_person_id: mia, period: 'year', period_start: '2026-01-01' })).json();
    const talk = await db('schaffe.growth_talks').where({ person_id: mia }).first('id', 'scheduled_at', 'person_prep', 'status');
    const note = (await post('growth_talk_private_notes', { talk_id: talk.id, body: SECRET })).json();
    expect(okr[0]?.id, JSON.stringify(okr)).toBeTruthy();
    expect(note[0]?.id, JSON.stringify(note)).toBeTruthy();
    try {
      // a talk far enough ahead that the preparation is not shared yet
      await db.transaction(async (trx) => {
        await trx.raw(`select set_config('session_replication_role', 'replica', true)`);
        await trx('schaffe.growth_talks').where({ id: talk.id }).update({ scheduled_at: trx.raw(`now() + interval '20 days'`), person_prep: JSON.stringify({ a: SECRET }) });
      });
      const urls = ['okrs?limit=1000', 'okr_key_results?limit=1000', 'growth_talk_private_notes', 'growth_talks', 'change_log?limit=1000&order=id.desc'].map((u) => `/api/rest/${u}`);
      const found = async (cookie: string) => {
        const answers = await Promise.all(urls.map((u) => get(cookie, u)));
        for (const a of answers) expect(Array.isArray(a), JSON.stringify(a).slice(0, 200)).toBe(true);
        return urls.filter((_, i) => JSON.stringify(answers[i]).includes(SECRET)).length;
      };
      expect(await found(own)).toBeGreaterThanOrEqual(4);
      expect(await found(await viewing())).toBe(0);
    } finally {
      await db('schaffe.okrs').where({ id: okr[0].id }).delete();
      await db('schaffe.growth_talk_private_notes').where({ id: note[0].id }).delete();
      await db.transaction(async (trx) => {
        await trx.raw(`select set_config('session_replication_role', 'replica', true)`);
        await trx('schaffe.growth_talks').where({ id: talk.id }).update({ scheduled_at: talk.scheduled_at, person_prep: JSON.stringify(talk.person_prep) });
      });
    }
  });

  it('ends after its time, and with the HR rights', async () => {
    const cookie = await viewing();
    const session = db('app_private.sessions').where({ impersonated_person_id: mia });
    await session.clone().update({ role: 'schaffe_employee' });
    expect(await get(cookie, '/api/me')).toMatchObject({ email: HR, impersonator: null });
    await session.clone().update({ role: 'schaffe_hr', impersonation_ends_at: db.raw(`now() - interval '1 second'`) });
    expect(await get(cookie, '/api/me')).toMatchObject({ email: HR, role: 'schaffe_hr', impersonator: null });
  });

  it('is in the change log, for HR and the person concerned', async () => {
    await stop(await viewing());
    const url = '/api/rest/change_log?table_name=eq.impersonations&order=id.desc&limit=2';
    const seen = await get(await signIn(EMPLOYEE), url);
    expect(seen.map((e: { operation: string }) => e.operation)).toEqual(['UPDATE', 'INSERT']);
    expect(seen[0]).toMatchObject({ actor_email: HR, subject_person_id: mia });
    expect(await get(await signIn(HR), url)).toHaveLength(2);
    expect(await get(await signIn('manager@blackforest-sensors.example'), url)).toEqual([]);
  });
});
