/**
 * OKRs mock data (docs/00_implementation_plan.md §11.4), seeded after the growth talks in the same
 * transaction. Like growth.ts the plan is computed in TypeScript (fixed-seed PRNG relative to `today`) and applied
 * as backdated events by the people who would have made them (okr + key results created by the creator, key
 * result check-ins and the final status by the owner / unit lead), so the change log has a real okr history.
 *
 * Three company OKRs for the year → one per department and quarter → one for two of the teams. Few people have their own;
 * the demo employee has fixed ones.
 */
import type { Knex } from 'knex';
import type { GoalPeriod, OkrStatus, OkrVisibility, OkrConfidence } from '@schaffe/shared';
import { Rng, addDays, addMonths, diffDays, minDate } from './random.js';

const OKRS_SEED = 20_260_301;
const EVENT_BATCH = 2500;

type KrTpl = [title: string, start: number, target: number, unit: string | null];
type OkrTpl = { title: string; krs: KrTpl[] };

const COMPANY: OkrTpl[] = [
  { title: 'Increase our footprint in the market', krs: [['Customers in North America', 0, 1, null], ['Customers in Australia', 0, 1, null], ['New customers in Germany, Austria and Switzerland', 0, 10, null]] },
  { title: 'Build the LiDAR with the longest range in its class', krs: [['LiDAR range', 100, 150, 'm'], ['Wrong distances at full range', 4.2, 1.5, '%']] },
  { title: 'Build sensors for less money', krs: [['Material cost per sensor', 210, 160, 'EUR'], ['Parts made in our own workshop', 40, 70, '%']] },
];

/** By unit code: `parent` = index in COMPANY (departments) or the department's objective of the quarter (teams, no `parent`). */
const UNIT: Record<string, { parent?: number; previous: OkrTpl; current: OkrTpl }> = {
  RES: {
    parent: 1,
    previous: { title: 'Prove that 150 metres are possible', krs: [['Range of the prototype', 100, 150, 'm']] },
    current: { title: 'Increase LiDAR range from 100 to 150 metres', krs: [['Range in bright sunlight', 100, 150, 'm'], ['Range in rain', 60, 110, 'm']] },
  },
  ENG: {
    parent: 1,
    previous: { title: 'Fit the long-range LiDAR into the current housing', krs: [['Weight', 910, 780, 'g'], ['Power consumption', 14, 9, 'W']] },
    current: { title: 'Bring the long-range LiDAR into series production', krs: [['Sensors of the pilot run that pass the test', 60, 98, '%'], ['Sensors built per week', 5, 40, null]] },
  },
  SAL: {
    parent: 0,
    previous: { title: 'Grow in Germany, Austria and Switzerland', krs: [['New customers', 0, 5, null]] },
    current: { title: 'Win our first customers overseas', krs: [['Pilots in North America', 0, 3, null], ['Pilots in Australia', 0, 2, null]] },
  },
  MKT: {
    parent: 0,
    previous: { title: 'Show our sensors where robots are sold', krs: [['Demos at the automatica trade fair', 0, 80, null]] },
    current: { title: 'Become known to robot makers in North America', krs: [['Enquiries from North America', 4, 40, null]] },
  },
  FIN: {
    parent: 2,
    previous: { title: 'Know what every sensor costs us', krs: [['Products with a full cost calculation', 20, 100, '%']] },
    current: { title: 'Buy components for less', krs: [['Main components with a second supplier', 25, 75, '%']] },
  },
  'ENG-SW': {
    previous: { title: 'Make firmware updates reliable', krs: [['Failed updates', 6, 1, '%']] },
    current: { title: 'Show long-range measurements in the dashboard', krs: [['Customers who use them', 0, 8, null], ['Time to load a measurement', 4.5, 1, 's']] },
  },
  'ENG-WRK': {
    previous: { title: 'Print prototypes within a day', krs: [['Time from drawing to part', 4, 1, 'days']] },
    current: { title: 'Mill the new housing ourselves', krs: [['Housings milled per week', 0, 40, null], ['Scrap', 8.5, 3, '%']] },
  },
};

const PERSONAL: OkrTpl[] = [
  { title: 'Train a new colleague', krs: [['Topics handed over', 0, 6, 'topics']] },
  { title: 'Learn how our LiDAR works', krs: [['Course modules completed', 0, 8, 'modules']] },
  { title: 'Write down what only I know', krs: [['Guides written', 0, 5, 'guides']] },
  { title: 'Automate a recurring manual task', krs: [['Hours saved per month', 0, 12, 'hours']] },
];
/** Fixed ones of the demo employee. */
const DASHBOARD_FAST: OkrTpl = { title: 'Make the sensor dashboard faster', krs: [['Time until the first chart', 3.5, 1, 's']] };
const DASHBOARD_ACCESSIBLE: OkrTpl = { title: 'Make the sensor dashboard accessible', krs: [['Pages that pass the accessibility test', 40, 100, '%']] };
const LEAD_PROJECT: OkrTpl = { title: 'Lead my first project', krs: [['Milestones reached on time', 0, 4, 'milestones']] };

type Actor = { id: string; email: string };
type Unit = { id: string; code: string; kind: string; lead: Actor | null; division: string | null; team: string | null };
type Event = { t: string; a: string; m: string; k: 'okr' | 'kr' | 'share' | 'kr_u' | 'goal_u' | 'conf'; id?: string; r: Record<string, unknown> };
type PlannedOkr = { id: string; period: GoalPeriod; start: string; end: string; created: string };

export type OkrsSeedInput = { today: string; demo: Record<string, string> };

const quarterStart = (iso: string) => `${iso.slice(0, 5)}${String(Math.floor((Number(iso.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
const periodEnd = (period: GoalPeriod, start: string) => addDays(addMonths(start, period === 'year' ? 12 : period === 'quarter' ? 3 : 1), -1);
const at = (day: string, hour: number) => `${day}T${String(hour).padStart(2, '0')}:${String((hour * 17) % 60).padStart(2, '0')}:00Z`;

export async function seedOkrs(trx: Knex.Transaction, input: OkrsSeedInput): Promise<Record<string, number>> {
  const { today, demo } = input;
  const rng = new Rng(OKRS_SEED);
  const events: Event[] = [];
  const employeeId = demo['employee@blackforest-sensors.example']!;
  const managerId = demo['manager@blackforest-sensors.example']!;

  const actors = new Map<string, Actor>(
    ((await trx.raw(`select id, email::text as email from schaffe.people`)).rows as Actor[]).map((r) => [r.id, r]),
  );
  // current units with lead, their division and (for teams) themselves, walking primary parents
  const units: Unit[] = ((await trx.raw(`
    with recursive up (unit_id, ancestor_id) as (
      select id, id from schaffe.org_units
      union
      select up.unit_id, e.parent_id from up join schaffe.org_unit_edges e on e.child_id = up.ancestor_id and e.edge_type = 'primary'
    )
    select u.id, u.code, u.kind::text as kind,
      (select m.person_id from schaffe.memberships m where m.org_unit_id = u.id and m.role = 'lead' and schaffe.is_current(m.valid_from, m.valid_to) limit 1) as lead_id,
      (select a.id from up join schaffe.org_units a on a.id = up.ancestor_id where up.unit_id = u.id and a.kind = 'division' limit 1) as division
    from schaffe.org_units u where schaffe.is_current(u.valid_from, u.valid_to) order by u.code`)).rows as { id: string; code: string; kind: string; lead_id: string | null; division: string | null }[])
    .map((u) => ({ id: u.id, code: u.code, kind: u.kind, lead: u.lead_id ? actors.get(u.lead_id)! : null, division: u.division, team: u.kind === 'team' ? u.id : null }));
  const people = (await trx.raw(`
    select p.id, p.start_date::text as start_date, r.manager_id, m.org_unit_id as unit_id
    from schaffe.people p
    join schaffe.reporting_lines r on r.person_id = p.id and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)
    left join schaffe.memberships m on m.person_id = p.id and m.is_primary and schaffe.is_current(m.valid_from, m.valid_to)
    where schaffe.person_status(p.start_date, p.end_date) in ('active', 'leaving') and p.worker_type <> 'contractor'
    order by p.employee_number`)).rows as { id: string; start_date: string; manager_id: string; unit_id: string | null }[];

  const q0 = quarterStart(today);
  const prev = addMonths(q0, -3);
  const year = `${today.slice(0, 4)}-01-01`;

  /** Plan one okr: insert by the creator, key result check-ins + final status by the updater. */
  const okr = (o: {
    tpl: OkrTpl; period: GoalPeriod; start: string; owner: { person?: string; unit?: string }; parent: string | null;
    visibility: OkrVisibility; creator: Actor; updater: Actor; createdOn: string; shares?: string[]; pace?: number;
  }): PlannedOkr => {
    const id = rng.uuid();
    const end = periodEnd(o.period, o.start);
    const created = minDate(o.createdOn, addDays(today, -1));
    const ev = (t: string, actor: Actor, k: Event['k'], r: Record<string, unknown>, rid?: string) =>
      events.push({ t, a: actor.id, m: actor.email, k, r, ...(rid ? { id: rid } : {}) });
    ev(at(created, 9), o.creator, 'okr', {
      id, title: o.tpl.title, period: o.period, period_start: o.start, owner_person_id: o.owner.person ?? null,
      owner_org_unit_id: o.owner.unit ?? null, parent_id: o.parent, visibility: o.visibility, status: 'active', created_by: o.creator.id,
    });
    for (const s of o.shares ?? []) ev(at(created, 9), o.creator, 'share', { okr_id: id, person_id: s });

    // final fraction of the target reached; current periods follow the elapsed share
    const past = end < today;
    const total = diffDays(end, o.start) + 1;
    const elapsed = Math.max(0, Math.min(1, diffDays(today, o.start) / total));
    const pace = o.pace ?? 0.55 + rng.next() * 0.65;
    let sum = 0;
    o.tpl.krs.forEach(([title, startValue, target, unit], i) => {
      const krId = rng.uuid();
      const reached = Math.max(0, Math.min(1.05, (past ? 1 : elapsed) * pace * (0.8 + rng.next() * 0.4)));
      sum += Math.min(1, reached);
      // counts stay whole numbers; 4.8 EUR / 99.5 % keep one decimal
      const value = (f: number) => Number((startValue + (target - startValue) * f).toFixed(Number.isInteger(startValue) && Number.isInteger(target) ? 0 : 1));
      ev(at(created, 9), o.creator, 'kr', { id: krId, okr_id: id, title, start_value: startValue, target_value: target, current_value: startValue, unit, sort_order: i });
      // check-ins: about every 4 weeks of the elapsed part (monthly okrs: twice), last one ≤ today
      const lastDay = minDate(past ? addDays(end, 2) : addDays(today, -1), addDays(today, -1));
      const span = diffDays(lastDay, created);
      const n = span <= 0 ? 0 : Math.max(1, Math.min(o.period === 'month' ? 2 : 4, Math.round(span / 28)));
      for (let c = 1; c <= n; c++) {
        const day = addDays(created, Math.round((span * c) / n));
        ev(at(day, 14 + (c % 3)), o.updater, 'kr_u', { current_value: value((reached * c) / n) }, krId);
      }
    });
    if (past) {
      const avg = sum / o.tpl.krs.length;
      const status: OkrStatus = rng.chance(0.04) ? 'cancelled' : avg >= 0.7 ? 'achieved' : 'missed';
      ev(at(minDate(addDays(end, 3), addDays(today, -1)), 10), o.updater, 'goal_u', { status }, id);
    } else if (created < addDays(today, -7)) {
      const confidence: OkrConfidence = pace >= 0.85 ? 'on_track' : pace >= 0.65 ? 'at_risk' : 'off_track';
      ev(at(addDays(today, -1), 17), o.updater, 'conf', { confidence }, id);
    }
    return { id, period: o.period, start: o.start, end, created };
  };

  const company = units.find((u) => u.kind === 'company')!;
  const companyOkrs = COMPANY.map((tpl) =>
    okr({ tpl, period: 'year', start: year, owner: { unit: company.id }, parent: null, visibility: 'public', creator: company.lead!, updater: company.lead!, createdOn: addDays(year, -14) }));

  const unitOkrs = new Map<string, PlannedOkr>(); // `${unitId}|${quarter}`
  // departments first, their teams align to them
  for (const u of [...units.filter((x) => x.kind === 'division'), ...units.filter((x) => x.kind === 'team')]) {
    const plan = UNIT[u.code];
    if (!plan || !u.lead) continue;
    for (const q of [prev, q0]) {
      const parent = plan.parent === undefined ? unitOkrs.get(`${u.division}|${q}`) : q >= year ? companyOkrs[plan.parent] : undefined;
      unitOkrs.set(`${u.id}|${q}`, okr({
        tpl: q === q0 ? plan.current : plan.previous, period: 'quarter', start: q, owner: { unit: u.id }, parent: parent?.id ?? null,
        visibility: 'public', creator: u.lead, updater: u.lead, createdOn: addDays(q, plan.parent === undefined ? -5 : -10),
      }));
    }
  }

  // a few people have an OKR of their own
  for (const p of people) {
    if (p.id === employeeId || p.start_date > q0 || !rng.chance(0.12)) continue;
    const me = actors.get(p.id)!;
    okr({ tpl: rng.pick(PERSONAL), period: 'quarter', start: q0, owner: { person: p.id }, parent: null, visibility: rng.pick(['public', 'shared']), creator: me, updater: me, createdOn: addDays(q0, rng.int(0, 18)) });
  }

  // demo employee: this quarter one private (self), one shared set top-down by manager@, one public aligned to the team
  {
    const me = actors.get(employeeId)!;
    const mgr = actors.get(managerId)!;
    const p = people.find((x) => x.id === employeeId)!;
    const team = unitOkrs.get(`${p.unit_id}|${q0}`)?.id ?? null;
    okr({ tpl: DASHBOARD_FAST, period: 'quarter', start: prev, owner: { person: me.id }, parent: null, visibility: 'public', creator: me, updater: me, createdOn: addDays(prev, 4), pace: 1 });
    okr({ tpl: DASHBOARD_ACCESSIBLE, period: 'quarter', start: q0, owner: { person: me.id }, parent: team, visibility: 'public', creator: me, updater: me, createdOn: addDays(q0, 3), pace: 1.1 });
    okr({ tpl: LEAD_PROJECT, period: 'quarter', start: q0, owner: { person: me.id }, parent: team, visibility: 'shared', creator: mgr, updater: me, createdOn: addDays(q0, 5), pace: 0.8 });
    okr({ tpl: PERSONAL[1]!, period: 'quarter', start: q0, owner: { person: me.id }, parent: null, visibility: 'private', creator: me, updater: me, createdOn: addDays(q0, 8), pace: 0.7 });
  }

  events.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0)); // stable: parents are planned (and inserted) first
  await trx.raw(String.raw`
    create or replace function pg_temp.schaffe_okrs_seed(events jsonb) returns void
      language plpgsql
      as $$
      declare
        e jsonb;
        r jsonb;
      begin
        for e in select value from jsonb_array_elements(events) loop
          perform set_config('schaffe.actor', e ->> 'a', true), set_config('schaffe.actor_email', e ->> 'm', true),
                  set_config('schaffe.occurred_at', e ->> 't', true);
          r := (e -> 'r') || jsonb_build_object('created_at', e ->> 't', 'updated_at', e ->> 't');
          case e ->> 'k'
            when 'okr' then
              insert into schaffe.okrs (id, title, period, period_start, owner_person_id, owner_org_unit_id, parent_id, visibility, status, created_by, created_at, updated_at)
              select x.id, x.title, x.period, x.period_start, x.owner_person_id, x.owner_org_unit_id, x.parent_id, x.visibility, x.status, x.created_by, x.created_at, x.updated_at
              from jsonb_populate_record(null::schaffe.okrs, r) x;
            when 'kr' then
              insert into schaffe.okr_key_results select * from jsonb_populate_record(null::schaffe.okr_key_results, r);
            when 'share' then
              insert into schaffe.okr_shares (okr_id, person_id, created_at)
              select x.okr_id, x.person_id, x.created_at from jsonb_populate_record(null::schaffe.okr_shares, r) x;
            when 'kr_u' then
              update schaffe.okr_key_results k set current_value = (e -> 'r' ->> 'current_value')::numeric, updated_at = (e ->> 't')::timestamptz
              where k.id = (e ->> 'id')::uuid;
            when 'goal_u' then
              update schaffe.okrs g set status = (e -> 'r' ->> 'status')::schaffe.okr_status, updated_at = (e ->> 't')::timestamptz
              where g.id = (e ->> 'id')::uuid;
            when 'conf' then
              update schaffe.okrs g set confidence = (e -> 'r' ->> 'confidence')::schaffe.okr_confidence, updated_at = (e ->> 't')::timestamptz
              where g.id = (e ->> 'id')::uuid;
          end case;
        end loop;
      end $$`);
  for (let i = 0; i < events.length; i += EVENT_BATCH) {
    await trx.raw(`select pg_temp.schaffe_okrs_seed(?::jsonb)`, [JSON.stringify(events.slice(i, i + EVENT_BATCH))]);
  }
  await trx.raw(`drop function pg_temp.schaffe_okrs_seed(jsonb)`);

  const n = async (sql: string) => Number(((await trx.raw(sql)) as { rows: { n: string }[] }).rows[0]!.n);
  return {
    goal_events: events.length,
    okrs: await n(`select count(*) n from schaffe.okrs`),
    personal: await n(`select count(*) n from schaffe.okrs where owner_person_id is not null`),
    private: await n(`select count(*) n from schaffe.okrs where visibility = 'private'`),
    key_results: await n(`select count(*) n from schaffe.okr_key_results`),
    shares: await n(`select count(*) n from schaffe.okr_shares`),
  };
}
