/**
 * Inserts the Black Forest Sensors mock data (see generate.ts) in one transaction.
 *
 * Change log: every row is created as actor `system:mock-seed`, backdated (session setting
 * schaffe.occurred_at, honoured by the audit trigger only outside PostgREST) to a few weeks before it became
 * valid. Afterwards the history events (promotions, team moves, resignations, relocations, org changes) are
 * applied as UPDATEs/INSERTs by the HR admin demo user, backdated to the day they happened.
 * Finally the growth talk history (templates, series, talks, action items, private notes) is seeded by
 * growth.ts, as the hosts / persons / HR admin who would have made each change, the OKRs by okrs.ts, the bonus goals of the demo team by bonus-goals.ts the open positions by positions.ts
 * and the trainings by trainings.ts.
 */
import type { Knex } from 'knex';
import { MOCK_USERS } from '@schaffe/shared';
import { type MockData, type MockEvent, type Timed, attributeDefinitionRows, generateMockData } from './generate.js';
import { JOB_DESCRIPTIONS, JOB_TITLES, LEVEL_DESCRIPTIONS, UNIT_PURPOSES, WORKPLACES } from './data.js';
import { seedBonusGoals } from './bonus-goals.js';
import { seedDeadlines } from './deadlines.js';
import { seedOkrs } from './okrs.js';
import { type GrowthSeedStats, seedGrowthTalks } from './growth.js';
import { seedPositions } from './positions.js';
import { seedTrainings } from './trainings.js';
import { addDays } from './random.js';

const SEED_ACTOR = 'system:mock-seed';
const BATCH = 500;

type Bucket = { at: string; rows: Map<string, Record<string, unknown>[]> };
const TABLE_ORDER = ['org_units', 'org_unit_edges', 'people', 'memberships', 'reporting_lines', 'person_attributes'] as const;

async function setContext(trx: Knex.Transaction, actor: string, actorEmail: string | null, occurredAt: string): Promise<void> {
  await trx.raw(
    `select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true), set_config('schaffe.occurred_at', ?, true)`,
    [actor, actorEmail ?? '', occurredAt],
  );
}

async function insertBatched(trx: Knex.Transaction, table: string, rows: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH) await trx(`schaffe.${table}`).insert(rows.slice(i, i + BATCH));
}

/** Group all rows by the month they were created (one backdated audit timestamp per bucket). */
function buckets(data: MockData): Bucket[] {
  const byMonth = new Map<string, Bucket>();
  const add = (table: string, items: Timed<object>[], map: (row: object) => Record<string, unknown> = (r) => ({ ...r })) => {
    for (const { row, createdOn } of items) {
      const month = createdOn.slice(0, 7);
      let b = byMonth.get(month);
      if (!b) byMonth.set(month, (b = { at: `${createdOn}T07:30:00Z`, rows: new Map() }));
      if (`${createdOn}T07:30:00Z` < b.at) b.at = `${createdOn}T07:30:00Z`;
      const list = b.rows.get(table) ?? [];
      list.push(map(row));
      b.rows.set(table, list);
    }
  };
  add('org_units', data.orgUnits);
  add('org_unit_edges', data.edges);
  add('people', data.people);
  add('memberships', data.memberships);
  add('reporting_lines', data.lines);
  add('person_attributes', data.attributes, (r) => ({ ...r, value: JSON.stringify((r as { value: unknown }).value) }));
  return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, b]) => b);
}

async function applyEvent(trx: Knex.Transaction, e: MockEvent): Promise<void> {
  const k = (table: string) => trx(`schaffe.${table}`);
  const dayBefore = addDays(e.on, -1);
  switch (e.kind) {
    case 'promotion':
      await k('people').where({ id: e.personId }).update({ job_title: e.jobTitle });
      await k('person_attributes').where({ id: e.seniorityAttrId }).update({ valid_to: dayBefore });
      await k('person_attributes').insert({ ...e.newAttr, value: JSON.stringify(e.newAttr.value) });
      return;
    case 'move':
      await k('memberships').where({ id: e.oldMembershipId }).update({ valid_to: dayBefore });
      await k('memberships').insert(e.newMembership);
      await k('reporting_lines').where({ id: e.oldLineId }).update({ valid_to: dayBefore });
      await k('reporting_lines').insert(e.newLine);
      if (e.oldCostCenterAttrId && e.newCostCenterAttr) {
        await k('person_attributes').where({ id: e.oldCostCenterAttrId }).update({ valid_to: dayBefore });
        await k('person_attributes').insert({ ...e.newCostCenterAttr, value: JSON.stringify(e.newCostCenterAttr.value) });
      }
      return;
    case 'resignation':
      await k('people').where({ id: e.personId }).update({ end_date: e.endDate, end_reason: e.endReason });
      await k('memberships')
        .where({ person_id: e.personId })
        .andWhere((q) => q.whereNull('valid_to').orWhere('valid_to', '>', e.endDate))
        .update({ valid_to: e.endDate });
      await k('reporting_lines')
        .where({ person_id: e.personId })
        .andWhere((q) => q.whereNull('valid_to').orWhere('valid_to', '>', e.endDate))
        .update({ valid_to: e.endDate });
      return;
    case 'relocation':
      await k('people').where({ id: e.personId }).update({ location: e.location, country_code: e.countryCode, timezone: e.timezone, phone: e.phone });
      return;
    case 'rename_unit':
      await k('org_units').where({ id: e.unitId }).update({ name: e.name });
      return;
    case 'add_edge':
      await k('org_unit_edges').insert(e.edge);
      return;
  }
}

export async function seedMock(knex: Knex): Promise<void> {
  const started = Date.now();
  const existing = await knex('schaffe.people').count<{ count: string }[]>({ count: '*' });
  if (Number(existing[0]?.count ?? 0) > 0) {
    throw new Error('schaffe.people is not empty — run `pnpm mock:db`, which resets the mock database first.');
  }
  const { rows } = (await knex.raw(`select current_date::text as today`)) as { rows: { today: string }[] };
  const today = rows[0]!.today;
  const data = generateMockData(today);
  const hrAdmin = MOCK_USERS.find((u) => u.role === 'schaffe_hr')!;
  const hrAdminId = data.demo[hrAdmin.email];
  if (!hrAdminId) throw new Error('HR admin demo user missing from the mock data');

  let growth: GrowthSeedStats = {};
  let okrs: Record<string, number> = {};
  let bonusGoals = 0;
  let positions: Record<string, number> = {};
  let trainings: Record<string, number> = {};
  await knex.transaction(async (trx) => {
    await setContext(trx, SEED_ACTOR, null, `${data.founding}T07:00:00Z`);
    await trx('schaffe.attribute_definitions').insert(
      attributeDefinitionRows().map((d) => ({ ...d, created_at: `${data.founding}T07:00:00Z`, updated_at: `${data.founding}T07:00:00Z` })),
    );

    for (const bucket of buckets(data)) {
      await setContext(trx, SEED_ACTOR, null, bucket.at);
      for (const table of TABLE_ORDER) {
        const list = bucket.rows.get(table);
        if (list?.length) await insertBatched(trx, table, list.map((r) => ({ ...r, created_at: bucket.at, updated_at: bucket.at })));
      }
    }

    // Seconds within the day are derived from the event index → deterministic, distinct timestamps.
    for (const [i, event] of data.events.entries()) {
      const minutes = 8 * 60 + ((i * 37) % (9 * 60));
      const at = `${event.on}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00Z`;
      await setContext(trx, hrAdminId, hrAdmin.email, at);
      await applyEvent(trx, event);
    }

    await setContext(trx, hrAdminId, hrAdmin.email, `${today}T00:00:00Z`);
    await trx('schaffe.workplaces').insert(Object.entries(WORKPLACES).map(([name, [latitude, longitude, legal_entity, address, tags]]) => ({ name, latitude, longitude, legal_entity, address, tags })));
    await trx('schaffe.job_titles').insert(Object.entries({ ...JOB_TITLES, ...LEVEL_DESCRIPTIONS }).map(([name, description]) => ({ name, description })));
    for (const [email, text] of Object.entries(JOB_DESCRIPTIONS))
      await trx('schaffe.person_attributes').insert({ person_id: data.demo[email], attribute_key: 'job_description', value: JSON.stringify(text), valid_from: today });
    for (const [code, purpose] of Object.entries(UNIT_PURPOSES)) await trx('schaffe.org_units').where({ code }).update({ purpose });

    growth = await seedGrowthTalks(trx, { today, demo: data.demo, hrAdmin: { id: hrAdminId, email: hrAdmin.email } });
    okrs = await seedOkrs(trx, { today, demo: data.demo });
    bonusGoals = await seedBonusGoals(trx, { today, managerId: data.demo['manager@blackforest-sensors.example']!, hrAdmin: { id: hrAdminId, email: hrAdmin.email } });
    positions = await seedPositions(trx, { today, employeeId: data.demo['employee@blackforest-sensors.example']!, managerId: data.demo['manager@blackforest-sensors.example']!, hrAdmin: { id: hrAdminId, email: hrAdmin.email } });
    await seedDeadlines(trx, { today });
    trainings = await seedTrainings(trx, { today, hrAdmin: { id: hrAdminId, email: hrAdmin.email } });
  });
  await knex.raw('analyze');

  const count = async (sql: string) => Number(((await knex.raw(sql)) as { rows: { n: string }[] }).rows[0]!.n);
  const stats = {
    people: await count('select count(*) n from schaffe.people'),
    org_units: await count('select count(*) n from schaffe.org_units'),
    edges: await count('select count(*) n from schaffe.org_unit_edges'),
    multi_parent_units: await count(`select count(*) n from (select child_id from schaffe.org_unit_edges group by child_id having count(*) > 1) x`),
    memberships: await count('select count(*) n from schaffe.memberships'),
    solid_lines: await count(`select count(*) n from schaffe.reporting_lines where line_type = 'solid'`),
    dotted_lines: await count(`select count(*) n from schaffe.reporting_lines where line_type = 'dotted'`),
    attributes: await count('select count(*) n from schaffe.person_attributes'),
    change_log: await count('select count(*) n from audit.change_log'),
    history_events: data.events.length,
  };
  const status = (await knex.raw(
    `select schaffe.person_status(start_date, end_date)::text as status, worker_type::text as type, count(*)::int as n
     from schaffe.people group by 1, 2 order by 1, 2`,
  )) as { rows: { status: string; type: string; n: number }[] };
  console.log(`Seeded Black Forest Sensors mock data in ${((Date.now() - started) / 1000).toFixed(1)}s (today = ${today}):`);
  console.log(`  ${Object.entries(stats).map(([k, v]) => `${k}=${v}`).join('  ')}`);
  console.log(`  by status/type: ${status.rows.map((r) => `${r.status}/${r.type}=${r.n}`).join('  ')}`);
  console.log(`  growth talks: ${Object.entries(growth).map(([k, v]) => `${k}=${v}`).join('  ')}`);
  console.log(`  bonus goals: ${bonusGoals}`);
  console.log(`  OKRs: ${Object.entries(okrs).map(([k, v]) => `${k}=${v}`).join('  ')}`);
  console.log(`  positions: ${Object.entries(positions).map(([k, v]) => `${k}=${v}`).join('  ')}`);
  console.log(`  trainings: ${Object.entries(trainings).map(([k, v]) => `${k}=${v}`).join('  ')}`);
  // coverage as HR sees it (the function scopes by the JWT role)
  const coverage = await knex.transaction(async (trx) => {
    await trx.raw(`select set_config('request.jwt.claims', '{"role":"schaffe_hr"}', true)`);
    return (await trx.raw(`
      select count(*)::int as people, count(*) filter (where has_series)::int as with_series,
        count(*) filter (where is_overdue)::int as overdue from api.growth_talk_coverage()`)) as { rows: { people: number; with_series: number; overdue: number }[] };
  });
  const cov = coverage.rows[0]!;
  const pct = (n: number) => `${((100 * n) / Math.max(1, cov.people)).toFixed(1)}%`;
  console.log(`  growth coverage: people=${cov.people}  with_series=${cov.with_series} (${pct(cov.with_series)})  overdue=${cov.overdue} (${pct(cov.overdue)})`);
  console.log('  demo users:');
  for (const u of MOCK_USERS) console.log(`    ${u.email.padEnd(28)} ${u.role.padEnd(17)} ${data.demo[u.email]}`);
}
