/** Retention periods and erasure (specs/04). Works on demo people inside a transaction that is rolled back. Live stack, see helpers/app.ts. */
import type { Knex } from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hasLiveEnv, testEnv } from '../helpers/app.js';
import { createKnex } from '../../src/lib/sessions.js';

type Row = Record<string, unknown>;

describe.skipIf(!hasLiveEnv)('retention and erasure (live database)', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let id: string;
  const email = 'manager@blackforest-sensors.example';

  const rows = async (sql: string, args: unknown[] = []) => ((await trx.raw(sql, args as string[])) as { rows: Row[] }).rows;
  const count = async (sql: string, args: unknown[] = []) => Number((await rows(`select count(*) as n ${sql}`, args))[0]!.n);
  /** runs SQL like PostgREST does for this user; an error undoes only this call */
  const as = (sub: string, role: string, sql: string, args: unknown[] = []) =>
    trx.transaction(async (t) => {
      await t.raw(`select set_config('request.jwt.claims', ?, true)`, [JSON.stringify({ sub, role, email: `${sub}@hr.example` })]);
      await t.raw(`set local role ${role}`);
      const res = (await t.raw(sql, args as string[])) as { rows: Row[] };
      await t.raw(`reset role`);
      await t.raw(`select set_config('request.jwt.claims', '', true)`);
      return res.rows;
    });
  const mentions = (text: string) => count(`from audit.change_log c where strpos(lower(c::text), lower(?)) > 0`, [text]);
  const leave = (day: string) => trx.raw(`update schaffe.people set end_date = greatest(start_date, ${day}) where id = ?`, [id]);

  beforeAll(() => {
    db = createKnex(testEnv().DATABASE_URL);
  });
  afterAll(() => db?.destroy());
  beforeEach(async () => {
    trx = await db.transaction();
    id = (await rows('select id from schaffe.people where email = ?', [email]))[0]!.id as string;
  });
  afterEach(() => trx.rollback());

  it('erases a person after a second check, everywhere, and keeps the data of others', async () => {
    await trx.raw(`insert into app_private.role_grants (email, role, granted_by) values ('someone@blackforest-sensors.example', 'schaffe_hr', 'Manager@Blackforest-Sensors.example')`);
    await expect(as('hr-1', 'schaffe_hr', 'select api.request_erasure(?)', [id])).rejects.toMatchObject({ code: '22023' }); // still employed
    await leave(`current_date - 1`);
    const asOf = `from api.directory_as_of(now() - interval '30 days')`;
    const people = await count('from schaffe.people');
    const inPast = await count(asOf);
    const reports = await count(`${asOf} where manager_id = ?`, [id]);
    const hosted = await count('from schaffe.growth_talks where host_id = ?', [id]);
    const othersTexts = `from audit.change_log where table_name = 'growth_talks' and new_data ->> 'host_id' = ? and new_data -> 'shared_notes' <> '{}'`;
    const texts = await count(othersTexts, [id]);
    expect(Math.min(reports, hosted, texts)).toBeGreaterThan(0);

    await expect(as('hr-1', 'schaffe_employee', 'select api.request_erasure(?)', [id])).rejects.toMatchObject({ code: '42501' });
    await expect(as('hr-1', 'schaffe_hr', 'select api.erase_person(?)', [id])).rejects.toMatchObject({ code: '22023' }); // no request
    await as('hr-1', 'schaffe_hr', 'select api.request_erasure(?)', [id]);
    expect(await as('hr-1', 'schaffe_hr', 'select person_name, is_mine from api.erasure_requests where person_id = ?', [id])).toEqual([{ person_name: 'Jonas Becker', is_mine: true }]);
    expect(await as('x', 'schaffe_employee', `select id from audit.change_log where table_name = 'erasure_requests'`)).toEqual([]);
    await expect(as('hr-1', 'schaffe_hr', 'select api.erase_person(?)', [id])).rejects.toMatchObject({ code: '42501' }); // same person
    await as('hr-2', 'schaffe_hr', 'select api.erase_person(?)', [id]);

    expect(await mentions(id)).toBe(0);
    expect(await mentions(email)).toBe(0);
    const [request] = await rows(`select * from schaffe.erasure_requests where approved_by = 'hr-2'`);
    const alias = request!.person_id as string;
    expect(await rows(`select actor_sub, subject_person_id from audit.change_log where table_name = 'erasure_requests' and operation = 'UPDATE' and row_id = ?`, [request!.id])).toEqual([
      { actor_sub: 'hr-2', subject_person_id: alias },
    ]);
    // no name or text is left in the entries about the person
    expect(await count(`from audit.change_log where subject_person_id = ? and (old_data::text || coalesce(new_data::text, '')) ~ 'Jonas|Becker'`, [alias])).toBe(0);
    expect(
      await count(`from audit.change_log c, lateral (values (old_data), (new_data)) d (data) where subject_person_id = ?
        and (data -> 'title' <> 'null' or data -> 'summary' <> 'null' or data -> 'value' <> 'null' or data -> 'job_title' <> 'null')`, [alias]),
    ).toBe(0);

    // others keep their data, head counts and past states stay
    expect(await count('from schaffe.people')).toBe(people);
    expect(await count(asOf)).toBe(inPast);
    expect(await count(`${asOf} where manager_id = ? and manager_name = 'Erased person'`, [alias])).toBe(reports);
    expect(await count('from schaffe.growth_talks where host_id = ?', [alias])).toBe(hosted);
    expect(await count(othersTexts, [alias])).toBe(texts);
    // the log still describes the live rows
    expect(await rows(`select r - 'updated_at' as r from schaffe.rows_as_of('people', now()) r where r ->> 'id' = ?`, [alias])).toEqual(
      await rows(`select to_jsonb(p) - 'updated_at' as r from schaffe.people p where id = ?`, [alias]),
    );
    await expect(trx.transaction((t) => t.raw('delete from audit.change_log'))).rejects.toMatchObject({ code: '42501' });
  });

  it('erases the traces of a person who was deleted before', async () => {
    await trx.raw('delete from schaffe.people where id = ?', [id]);
    expect(await mentions(id)).toBeGreaterThan(0);
    await as('hr-1', 'schaffe_hr', 'select api.request_erasure(?)', [id]);
    await as('hr-2', 'schaffe_hr', 'select api.erase_person(?)', [id]);
    expect([await mentions(id), await mentions(email)]).toEqual([0, 0]);
  });

  it('deletes what is due, a day after the period was set, and counts it', async () => {
    const setPeriod = async (kind: string, months: number, daysAgo: number) => {
      await trx.raw(`select set_config('schaffe.occurred_at', (now() - make_interval(days => ?))::text, true)`, [daysAgo]);
      await trx.raw('update schaffe.retention_periods set months = ? where kind = ?', [months, kind]);
      await trx.raw(`select set_config('schaffe.occurred_at', '', true)`);
    };
    const due = async () => (await rows('select kind from schaffe.retention_due() where person_id = ? order by kind', [id])).map((r) => r.kind);
    await trx.raw('update schaffe.retention_periods set months = null');
    await trx.raw(`with o as (insert into schaffe.okrs (title, period, period_start, owner_person_id) values ('Secret plan', 'year', '2025-01-01', ?) returning id)
      insert into schaffe.okr_key_results (okr_id, title, target_value) select id, 'Secret number', 5 from o`, [id]);
    await leave(`make_date(extract(year from current_date)::int - 1, 12, 31)`);
    expect(await due()).toEqual([]);
    await setPeriod('okrs', 0, 0);
    expect(await due()).toEqual([]);
    await setPeriod('okrs', 0, 2);
    await setPeriod('growth_talks', 0, 2);
    await setPeriod('people', 1200, 2);
    expect(await due()).toEqual(['growth_talks', 'okrs']);
    await setPeriod('people', 0, 2); // the year they left has ended
    expect(await due()).toEqual(['growth_talks', 'okrs', 'people']);

    const talks = await count('from schaffe.growth_talks where host_id = ?', [id]);
    for (const kind of ['growth_talks', 'okrs', 'bonus_goals']) await trx.raw('select schaffe.apply_retention(?, ?)', [kind, id]);
    expect(await due()).toEqual(['people']);
    expect(await count('from schaffe.growth_talks where host_id = ?', [id])).toBe(talks); // the talks of others
    expect(await count(`from audit.change_log where subject_person_id = ? and table_name in ('okrs', 'growth_talks') and coalesce(new_data, old_data) -> 'title' <> 'null'`, [id])).toBe(0);
    expect(await mentions('Secret ')).toBe(0); // also in the entries of the cascade, which have no subject
    await trx.raw(`select schaffe.apply_retention('people', ?)`, [id]);
    expect(await mentions(id)).toBe(0);
    const runs = await rows('select kind, people, deleted_rows > 0 as some from schaffe.retention_runs where run_on = current_date order by kind');
    expect(runs).toEqual(['growth_talks', 'okrs', 'people'].map((kind) => ({ kind, people: 1, some: true })));
  });
});
