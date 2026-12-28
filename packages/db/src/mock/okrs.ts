/**
 * OKRs mock data (docs/00_implementation_plan.md §11.4), seeded after the growth talks in the same
 * transaction. Like growth.ts the plan is computed in TypeScript (fixed-seed PRNG relative to `today`) and applied
 * as backdated events by the people who would have made them (okr + key results created by the creator, key
 * result check-ins and the final status by the owner / unit lead), so the change log has a real okr history.
 *
 * Company okrs per year → division okrs per quarter → team okrs per quarter → personal quarterly okrs of the
 * team members (bottom-up, some top-down by the manager) → a few monthly okrs. Demo users get fixed okrs.
 */
import type { Knex } from 'knex';
import type { GoalPeriod, OkrStatus, OkrVisibility, OkrConfidence } from '@schaffe/shared';
import { Rng, addDays, addMonths, diffDays, maxDate, minDate } from './random.js';

const OKRS_SEED = 20_260_301;
const EVENT_BATCH = 2500;

type KrTpl = [title: string, start: number, target: number, unit: string | null];
type OkrTpl = { title: string; krs: KrTpl[] };

const COMPANY: OkrTpl[] = [
  { title: 'Grow recurring revenue profitably', krs: [['Annual recurring revenue', 48, 62, 'M EUR'], ['Net revenue retention', 104, 112, '%'], ['Gross margin', 71, 75, '%']] },
  { title: 'Become the most loved product in our category', krs: [['Net promoter score', 31, 45, null], ['Monthly active customers', 2100, 2800, 'customers'], ['Churned customers per quarter', 40, 25, 'customers']] },
  { title: 'Build a great place to work', krs: [['Employee engagement score', 72, 80, '%'], ['Regretted attrition', 9, 6, '%'], ['Roles filled internally', 15, 25, '%']] },
  { title: 'Scale operations for the next stage', krs: [['Cost per order', 4.8, 3.9, 'EUR'], ['Automated finance processes', 35, 70, '%'], ['Uptime of customer-facing systems', 99.5, 99.9, '%']] },
  { title: 'Expand into two new markets', krs: [['Customers in new markets', 0, 120, 'customers'], ['Localised product surfaces', 0, 100, '%'], ['Local partners signed', 0, 6, 'partners']] },
];

const UNIT: OkrTpl[] = [
  { title: 'Ship the self-service onboarding', krs: [['Onboarding steps automated', 0, 12, 'steps'], ['Time to first value', 14, 5, 'days']] },
  { title: 'Cut the support backlog', krs: [['Open tickets older than 7 days', 180, 40, 'tickets'], ['First response time', 9, 4, 'hours']] },
  { title: 'Raise delivery reliability', krs: [['Deployments per week', 6, 15, null], ['Change failure rate', 18, 8, '%'], ['Mean time to recovery', 120, 45, 'minutes']] },
  { title: 'Improve customer satisfaction', krs: [['CSAT', 82, 90, '%'], ['Product reviews ≥ 4 stars', 70, 85, '%']] },
  { title: 'Win and expand key accounts', krs: [['New key accounts', 0, 8, 'accounts'], ['Expansion pipeline', 0, 2.5, 'M EUR']] },
  { title: 'Make our data trustworthy', krs: [['Tables with owners and tests', 30, 90, '%'], ['Data incidents', 12, 4, 'incidents']] },
  { title: 'Reduce infrastructure cost', krs: [['Cloud spend per customer', 21, 16, 'EUR'], ['Idle resources removed', 0, 100, '%']] },
  { title: 'Hire and onboard the team we need', krs: [['Open roles filled', 0, 6, 'roles'], ['New joiners productive within 30 days', 60, 90, '%']] },
  { title: 'Strengthen security and compliance', krs: [['Critical findings open', 14, 0, 'findings'], ['Controls evidenced', 55, 95, '%']] },
  { title: 'Speed up the core user journeys', krs: [['p95 page load', 2.8, 1.5, 's'], ['Checkout conversion', 3.1, 3.8, '%']] },
  { title: 'Grow qualified pipeline', krs: [['Marketing qualified leads', 300, 520, 'leads'], ['Cost per lead', 95, 70, 'EUR']] },
  { title: 'Close the books faster', krs: [['Days to close', 9, 5, 'days'], ['Manual journal entries', 400, 150, 'entries']] },
];

const PERSONAL: OkrTpl[] = [
  { title: 'Grow into a mentoring role', krs: [['Mentoring sessions held', 0, 10, 'sessions'], ['Mentees onboarded', 0, 2, 'people']] },
  { title: 'Deepen my domain knowledge', krs: [['Course modules completed', 0, 8, 'modules'], ['Internal talk given', 0, 1, 'talks']] },
  { title: 'Own a customer-facing feature end to end', krs: [['Feature shipped', 0, 100, '%'], ['Customer interviews', 0, 6, 'interviews']] },
  { title: 'Improve the quality of my work', krs: [['Reworked deliverables', 8, 3, null], ['Peer reviews given', 10, 30, 'reviews']] },
  { title: 'Automate a recurring manual task', krs: [['Hours saved per month', 0, 12, 'hours']] },
  { title: 'Build stronger cross-team relationships', krs: [['1:1s with other teams', 0, 8, 'meetings'], ['Joint initiative started', 0, 1, null]] },
  { title: 'Present our work more often', krs: [['Demos given', 0, 4, 'demos'], ['Blog post published', 0, 1, 'posts']] },
  { title: 'Get certified', krs: [['Certification progress', 0, 100, '%']] },
  { title: 'Document what only I know', krs: [['Runbooks written', 0, 5, 'runbooks'], ['Questions answered in the wiki', 0, 20, 'answers']] },
  { title: 'Lead my first project', krs: [['Milestones delivered on time', 0, 4, 'milestones'], ['Stakeholder satisfaction', 0, 8, '/ 10']] },
  { title: 'Reduce my context switching', krs: [['Focus blocks per week', 2, 6, 'blocks'], ['Meetings declined or shortened', 0, 10, 'meetings']] },
  { title: 'Learn a new tool well', krs: [['Practice projects finished', 0, 3, 'projects']] },
];
const MONTHLY: OkrTpl[] = [
  { title: 'Clear my review backlog', krs: [['Open reviews', 12, 0, 'reviews']] },
  { title: 'Prepare the quarterly planning input', krs: [['Draft ready', 0, 100, '%']] },
  { title: 'Finish the onboarding buddy programme', krs: [['Buddy sessions', 0, 4, 'sessions']] },
];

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
  const employeeId = demo['employee@nordlicht.example']!;
  const managerId = demo['manager@nordlicht.example']!;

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
  const quarters = [addMonths(q0, -6), addMonths(q0, -3), q0];
  const years = [...new Set(quarters.map((q) => `${q.slice(0, 4)}-01-01`))];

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
  const companyOkrs = new Map<string, PlannedOkr[]>();
  for (const y of years) {
    companyOkrs.set(y, rng.shuffle([...COMPANY]).slice(0, 4).map((tpl) =>
      okr({ tpl, period: 'year', start: y, owner: { unit: company.id }, parent: null, visibility: 'public', creator: company.lead!, updater: company.lead!, createdOn: addDays(y, -14) })));
  }

  const unitOkrs = new Map<string, PlannedOkr[]>(); // `${unitId}|${quarter}`
  for (const q of quarters) {
    const yearOkrs = companyOkrs.get(`${q.slice(0, 4)}-01-01`)!;
    for (const d of units.filter((u) => u.kind === 'division' && u.lead)) {
      unitOkrs.set(`${d.id}|${q}`, rng.shuffle([...UNIT]).slice(0, 2).map((tpl) =>
        okr({ tpl, period: 'quarter', start: q, owner: { unit: d.id }, parent: rng.pick(yearOkrs).id, visibility: 'public', creator: d.lead!, updater: d.lead!, createdOn: addDays(q, -10) })));
    }
    for (const t of units.filter((u) => u.kind === 'team' && u.lead)) {
      const isDemoTeam = t.lead!.id === managerId;
      if (!isDemoTeam && !rng.chance(0.75)) continue;
      const parents = unitOkrs.get(`${t.division}|${q}`) ?? [];
      unitOkrs.set(`${t.id}|${q}`, rng.shuffle([...UNIT]).slice(0, isDemoTeam ? 2 : rng.int(1, 2)).map((tpl) =>
        okr({
          tpl, period: 'quarter', start: q, owner: { unit: t.id }, parent: parents.length ? rng.pick(parents).id : null,
          visibility: isDemoTeam || rng.chance(0.85) ? 'public' : 'shared', creator: t.lead!, updater: t.lead!, createdOn: addDays(q, -7 + rng.int(0, 5)),
        })));
    }
  }

  // personal okrs
  for (const p of people) {
    const me = actors.get(p.id)!;
    const manager = actors.get(p.manager_id)!;
    if (p.id === employeeId) continue; // below
    if (!rng.chance(p.manager_id === managerId ? 0.9 : 0.55)) continue;
    for (const q of quarters) {
      if (p.start_date > addDays(q, 14)) continue;
      const parents = (p.unit_id && unitOkrs.get(`${p.unit_id}|${q}`)) || [];
      const n = rng.weighted({ '1': 40, '2': 45, '3': 15 });
      const picks = rng.shuffle([...PERSONAL]).slice(0, Number(n));
      let quarterOkr: PlannedOkr | null = null;
      for (const tpl of picks) {
        const topDown = rng.chance(0.3);
        const visibility = rng.weighted<OkrVisibility>(topDown ? { shared: 70, public: 30 } : { shared: 58, public: 30, private: 12 });
        const teammates = people.filter((o) => o.unit_id === p.unit_id && o.id !== p.id);
        const shares = visibility === 'shared' && teammates.length && rng.chance(0.3) ? rng.shuffle(teammates).slice(0, rng.int(1, 2)).map((o) => o.id) : [];
        quarterOkr = okr({
          tpl, period: 'quarter', start: q, owner: { person: p.id }, parent: parents.length && rng.chance(0.75) ? rng.pick(parents).id : null,
          visibility, creator: topDown ? manager : me, updater: me, createdOn: addDays(maxDate(q, p.start_date), rng.int(0, 18)), shares, // after the team okrs (≤ q − 2)
        });
      }
      if (q === q0 && quarterOkr && rng.chance(0.18)) {
        const m0 = `${today.slice(0, 7)}-01`;
        okr({ tpl: rng.pick(MONTHLY), period: 'month', start: m0, owner: { person: p.id }, parent: quarterOkr.id, visibility: 'shared', creator: me, updater: me, createdOn: addDays(maxDate(m0, quarterOkr.created), rng.int(0, 3)) });
      }
    }
  }

  // demo employee: this quarter one private (self), one shared set top-down by manager@, one public aligned to the team
  {
    const me = actors.get(employeeId)!;
    const mgr = actors.get(managerId)!;
    const p = people.find((x) => x.id === employeeId)!;
    const teamOkrs = (p.unit_id && unitOkrs.get(`${p.unit_id}|${q0}`)) || [];
    const prev = quarters[1]!;
    okr({ tpl: PERSONAL[2]!, period: 'quarter', start: prev, owner: { person: me.id }, parent: null, visibility: 'public', creator: me, updater: me, createdOn: addDays(prev, 4), pace: 1 });
    okr({ tpl: PERSONAL[6]!, period: 'quarter', start: prev, owner: { person: me.id }, parent: null, visibility: 'shared', creator: mgr, updater: me, createdOn: addDays(prev, 6), pace: 0.6 });
    okr({ tpl: PERSONAL[0]!, period: 'quarter', start: q0, owner: { person: me.id }, parent: teamOkrs[0]?.id ?? null, visibility: 'public', creator: me, updater: me, createdOn: addDays(q0, 3), pace: 1.1 });
    okr({ tpl: PERSONAL[9]!, period: 'quarter', start: q0, owner: { person: me.id }, parent: teamOkrs[1]?.id ?? null, visibility: 'shared', creator: mgr, updater: me, createdOn: addDays(q0, 5), pace: 0.8 });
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
