/** Trainings: assignment to units, courses on their own host, results, and who sees them. Live stack, see helpers/app.ts. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncTrainingRecords } from '../../src/lib/trainings.js';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';
import { scormZip } from '../helpers/scorm.js';

type Row = Record<string, unknown> & { id: string };
const COURSES = 'scorm.test:8443';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!hasLiveEnv)('trainings (live stack)', () => {
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let trainingId: string;
  let web: string;
  let eng: string;

  const rest = (user: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    app.inject({ method, url: `/api/rest/${path}`, headers: { ...CSRF, cookie: cookies[user]!, prefer: 'return=representation' }, payload });
  const rows = async (user: string, path: string) => (await rest(user, 'GET', path)).json() as Row[];
  const upload = (user: string, zip: Buffer, id = trainingId) =>
    app.inject({ method: 'PUT', url: `/api/trainings/${id}/package?name=course.zip`, headers: { ...CSRF, cookie: cookies[user]!, 'content-type': 'application/zip' }, payload: zip });
  const launch = (user: string) => app.inject({ method: 'POST', url: `/api/trainings/${trainingId}/launch`, headers: { ...CSRF, cookie: cookies[user]! } });
  /** starts the course and returns the path of its folder on the course host */
  const open = async (user: string) => {
    const res = await launch(user);
    expect(res.statusCode).toBe(200);
    const url = new URL((res.json() as { url: string }).url);
    expect(url.host).toBe(COURSES);
    return url.pathname.replace(/player$/, '');
  };
  const course = (path: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: path, headers: { host: COURSES, ...headers } });
  const commit = (base: string, cmi: Record<string, string>, seq = Date.now()) =>
    app.inject({ method: 'POST', url: `${base}commit`, headers: { host: COURSES }, payload: { seq, cmi } });
  const assign = async (unit: string, sub: boolean, due: string) => {
    const res = await rest('hr.admin', 'POST', 'training_assignments', { training_id: trainingId, org_unit_id: unit, include_subunits: sub, due_on: due });
    expect(res.statusCode, res.body).toBe(201);
    // read again: the records are created after the row is returned
    return (await rows('hr.admin', `training_assignments?id=eq.${(res.json() as Row[])[0]!.id}`))[0]!;
  };
  const mine = async (assignment: string, user = 'employee') => (await rows('hr.admin', `training_records?assignment_id=eq.${assignment}&person_id=eq.${ids[user]}`))[0];

  beforeAll(async () => {
    app = await testApp({ SCORM_BASE_URL: `https://${COURSES}` });
    for (const user of ['hr.admin', 'manager', 'employee', 'ceo']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: `${user}@blackforest-sensors.example` } });
      cookies[user] = cookieHeader(cookiesFrom(res));
      ids[user] = (res.json() as { me: { personId: string } }).me.personId;
    }
    web = (await rows('hr.admin', 'org_units?code=eq.ENG-SW&select=id'))[0]!.id;
    eng = (await rows('hr.admin', 'org_units?code=eq.ENG&select=id'))[0]!.id;
    const created = await rest('hr.admin', 'POST', 'trainings', { title: 'Test training' });
    expect(created.statusCode, created.body).toBe(201);
    trainingId = (created.json() as Row[])[0]!.id;
  });
  afterAll(async () => {
    if (trainingId) {
      await app.schaffe.db('schaffe.training_attempts').where({ training_id: trainingId }).delete();
      await rest('hr.admin', 'DELETE', `trainings?id=eq.${trainingId}`);
    }
    await app?.close();
  });

  it('only HR creates, assigns and uploads; bad packages are explained', async () => {
    expect((await rest('manager', 'POST', 'trainings', { title: 'x' })).statusCode).toBe(403);
    expect((await rest('manager', 'POST', 'training_assignments', { training_id: trainingId, org_unit_id: web, due_on: day(5) })).statusCode).toBe(403);
    expect((await upload('manager', scormZip())).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `/api/trainings/${trainingId}/package?name=x`, headers: { 'content-type': 'application/zip' }, payload: scormZip() })).statusCode).toBe(401);
    expect((await launch('hr.admin')).statusCode).toBe(404); // no course yet
    const bad = await upload('hr.admin', Buffer.from('nope'));
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ message: 'not a readable zip file' });
    expect((await upload('hr.admin', scormZip(), '00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    // the backend alone says which course there is
    expect((await rest('hr.admin', 'PATCH', `trainings?id=eq.${trainingId}`, { package_name: 'x' })).statusCode).toBe(403);
    expect((await upload('hr.admin', scormZip({ mastery: 80 }))).statusCode).toBe(204);
    expect((await rows('employee', `trainings?id=eq.${trainingId}`))[0]).toMatchObject({ package_name: 'course.zip' });
    expect((await launch('employee')).statusCode).toBe(403); // not assigned
  });

  it('assigns a unit alone or with everything below, and moves the due dates', async () => {
    const alone = await assign(eng, false, day(10));
    const all = await assign(eng, true, day(10));
    expect(all.people as number).toBeGreaterThan(alone.people as number);
    expect(await mine(alone.id)).toBeUndefined();
    expect(await mine(all.id)).toMatchObject({ due_on: day(10), status: 'pending', completed_on: null });
    await rest('hr.admin', 'PATCH', `training_assignments?id=eq.${all.id}`, { due_on: day(20) });
    expect(await mine(all.id)).toMatchObject({ due_on: day(20) });
    await rest('hr.admin', 'PATCH', `training_assignments?id=eq.${all.id}`, { include_subunits: false });
    expect(await mine(all.id)).toBeUndefined(); // ended
    await rest('hr.admin', 'PATCH', `training_assignments?id=eq.${all.id}`, { include_subunits: true });
    expect(await mine(all.id)).toMatchObject({ due_on: day(20) });
    expect((await rest('hr.admin', 'POST', 'training_assignments', { training_id: trainingId, org_unit_id: web, due_on: day(-1) })).statusCode).toBe(400);
    for (const a of [alone, all]) await rest('hr.admin', 'DELETE', `training_assignments?id=eq.${a.id}`);
  });

  it('runs the course on its own host, keeps the bookmark, and records fail and pass', async () => {
    const a = await assign(web, true, day(10));
    const base = await open('employee');

    const player = await course(`${base}player`);
    expect(player.statusCode).toBe(200);
    expect(player.headers['content-security-policy']).toContain("frame-ancestors 'self' http://localhost:6744");
    expect(player.headers['x-frame-options']).toBeUndefined();
    expect(player.body).toContain('files/course/index.html?x=1');
    expect(player.body).toContain('"cmi.core.entry":"ab-initio"');
    const page = await course(`${base}files/course/index.html?x=1`);
    expect(page.body).toBe('<h1>Course</h1>');
    expect(page.headers['content-type']).toContain('text/html');
    for (const [range, body, contentRange] of [['bytes=2-4', '234', 'bytes 2-4/10'], ['bytes=7-', '789', 'bytes 7-9/10'], ['bytes=-3', '789', 'bytes 7-9/10']] as const) {
      const part = await course(`${base}files/course/clip.mp4`, { range });
      expect([part.statusCode, part.body, part.headers['content-range']]).toEqual([206, body, contentRange]);
    }
    expect((await course(`${base}files/course/clip.mp4`, { range: 'bytes=10-' })).statusCode).toBe(416);
    expect((await course(`${base}files/nope.html`)).statusCode).toBe(404);
    expect((await course(`${base.replace('/scorm/', '/scorm/0')}player`)).statusCode).toBe(404);

    // neither host answers for the other
    expect((await app.inject({ method: 'GET', url: `${base}player` })).statusCode).toBe(404);
    expect((await course('/api/me', { cookie: cookies.employee! })).statusCode).toBe(404);

    const now = Date.now();
    expect((await commit(base, { 'cmi.core.lesson_status': 'incomplete', 'cmi.suspend_data': 'page 2' }, now)).statusCode).toBe(204);
    await commit(base, { 'cmi.core.lesson_status': 'incomplete', 'cmi.suspend_data': 'page 1' }, now - 1000); // late, from another window
    const again = await open('employee');
    expect((await course(`${again}player`)).body).toContain('page 2');
    expect(await mine(a.id)).toMatchObject({ status: 'pending', attempt_status: 'in_progress' });

    // the mastery score of the package decides
    await commit(again, { 'cmi.core.lesson_status': 'completed', 'cmi.core.score.raw': '50' });
    expect(await mine(a.id)).toMatchObject({ status: 'pending', attempt_status: 'failed', score: 50 });
    const second = await open('employee');
    expect((await course(`${second}player`)).body).not.toContain('page 2');
    await commit(second, { 'cmi.core.lesson_status': 'passed', 'cmi.core.score.raw': '90' });
    expect(await mine(a.id)).toMatchObject({ status: 'completed', completed_on: day(0), attempt_status: 'passed', score: 90 });
    await commit(second, { 'cmi.core.lesson_status': 'failed', 'cmi.core.score.raw': '0' }); // looked at it again
    expect(await mine(a.id)).toMatchObject({ status: 'completed', score: 90 });
    expect((await rows('employee', `change_log?table_name=eq.training_attempts&new_data->>training_id=eq.${trainingId}&actor_sub=eq.${ids.employee}`)).length).toBeGreaterThan(0);

    // a pass since the assignment counts for another one as well
    const b = await assign(eng, true, day(30));
    expect(await mine(b.id)).toMatchObject({ status: 'completed' });

    // ── who sees it ──
    const own = `training_records?assignment_id=eq.${a.id}&person_id=eq.${ids.employee}`;
    expect((await rows('employee', own))[0]).toMatchObject({ score: 90 });
    for (const boss of ['manager', 'ceo']) expect((await rows(boss, own))[0]).toMatchObject({ status: 'completed', score: null, attempt_status: null });
    expect(await rows('employee', `training_records?person_id=eq.${ids.manager}`)).toEqual([]);
    expect(await rows('manager', `training_records?person_id=eq.${ids.ceo}`)).toEqual([]);
    expect(await rows('manager', `change_log?table_name=in.(training_records,training_attempts)&subject_person_id=eq.${ids.employee}`)).toEqual([]);
    const team = await rows('manager', `training_records?assignment_id=eq.${a.id}&person_id=neq.${ids.manager}`);
    const summary = (await rows('manager', `rpc/training_compliance`)).find((r) => r.training_id === trainingId)!;
    expect(summary.assigned).toBe(2 * team.length); // both assignments, without the manager
    expect(await rows('employee', 'rpc/training_compliance')).toEqual([]);
    expect((await launch('ceo')).statusCode).toBe(403);
  });

  it('follows joiners and leavers, and counts the trend by day', async () => {
    const { db } = app.schaffe;
    const a = await assign(web, true, day(10));
    // as if assigned 20 days ago, due 10 days ago
    await db('schaffe.training_records').where({ assignment_id: a.id }).update({ assigned_on: day(-20), due_on: day(-10) });
    await db('schaffe.training_records').where({ assignment_id: a.id, person_id: ids.employee }).delete(); // not there yet
    const team = (await rows('manager', `training_records?assignment_id=eq.${a.id}&person_id=neq.${ids.manager}`)).length;
    const trend = async () => (await rows('manager', `rpc/training_trend?weeks=4&training_id=${trainingId}`)) as unknown as { day: string; pending: number; past_due: number }[];
    const at = (points: { day: string }[], offset: number) => points.find((p) => p.day === day(offset));
    const before = await trend();
    expect(before).toHaveLength(5);
    expect(at(before, -28)).toMatchObject({ pending: 0, past_due: 0 });
    expect(at(before, -14)).toMatchObject({ pending: team, past_due: 0 });
    expect(at(before, -7)).toMatchObject({ pending: 0, past_due: team });

    await syncTrainingRecords(db);
    // the pass of the test before does count: same day as the assignment
    expect(await mine(a.id)).toMatchObject({ assigned_on: day(0), due_on: day(10), completed_on: day(0) });
    await db('schaffe.memberships').where({ person_id: ids.employee, org_unit_id: web }).whereNull('valid_to').update({ valid_to: day(-1) });
    try {
      await syncTrainingRecords(db);
      expect(await mine(a.id)).toBeUndefined();
    } finally {
      await db('schaffe.memberships').where({ person_id: ids.employee, org_unit_id: web, valid_to: day(-1) }).update({ valid_to: null });
      await syncTrainingRecords(db);
    }
    expect(await mine(a.id)).toBeDefined();
  });

  it('keeps a training with results', async () => {
    expect((await rest('hr.admin', 'DELETE', `trainings?id=eq.${trainingId}`)).statusCode).toBe(409);
  });
});
