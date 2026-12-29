/** Bonus goals mock data (docs/00_implementation_plan.md §14): this year's goals of the demo manager's reports. */
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { minDate, addDays } from './random.js';

const TEMPLATES = [
  { title: 'Deliver the roadmap of the team', description: 'The committed OKRs of the year are delivered in the agreed quality.', weight: 50 },
  { title: 'Improve reliability', description: 'Fewer incidents, and every incident has a written follow-up.', weight: 30 },
  { title: 'Share knowledge', description: 'At least four talks or workshops for colleagues outside the team.', weight: 20 },
];

/** one report asked for a change of the shared goal */
const OWN_VERSION = (forked_from: string) => ({ title: 'Improve reliability of the test bench', shared_id: randomUUID(), forked_from });

export async function seedBonusGoals(
  trx: Knex.Transaction,
  { today, managerId, hrAdmin }: { today: string; managerId: string; hrAdmin: { id: string; email: string } },
): Promise<number> {
  const year = `${today.slice(0, 4)}-01-01`;
  const day = (offset: number) => `${minDate(addDays(year, offset), addDays(today, -1))}T09:00:00Z`;
  const as = (actor: { id: string; email: string }, at: string) =>
    trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true), set_config('schaffe.occurred_at', ?, true)`, [actor.id, actor.email, at]);
  const manager = { id: managerId, email: 'manager@blackforest-sensors.example' };
  const reports = (
    await trx.raw(
      `select p.id, p.email::text as email,
        array(select g.id from schaffe.okrs g where g.owner_person_id = p.id and g.visibility <> 'private' and g.period_end >= ? order by g.key limit 1) as okr_ids
       from schaffe.people p join schaffe.reporting_lines r on r.person_id = p.id
       where r.manager_id = ? and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to) and p.start_date <= current_date
       order by p.employee_number`,
      [today, managerId],
    )
  ).rows as { id: string; email: string; okr_ids: string[] }[];

  await trx('schaffe.goal_periods').insert({ manager_id: managerId, period: 'year', period_start: year, created_at: day(10) });
  // the same three goals for everybody: shared
  const shared = TEMPLATES.map(() => randomUUID());
  for (const [i, person] of reports.entries()) {
    if (i % 2 === 0) {
      await as(hrAdmin, day(10));
      await trx('schaffe.bonus_goal_limits').insert({ person_id: person.id, min_percent: 50, max_percent: 200, created_at: day(10), updated_at: day(10) });
    }
    await as(manager, day(20));
    const ids = (await trx('schaffe.bonus_goals')
      .insert(TEMPLATES.map((t, n) => ({ ...t, shared_id: shared[n], forked_from: null as string | null, ...(i === 1 && n === 1 ? OWN_VERSION(shared[n]!) : {}), person_id: person.id, period: 'year', period_start: year, okr_ids: n === 0 ? person.okr_ids : [], created_by: managerId, created_at: day(20), updated_at: day(20) })))
      .returning('id')) as { id: string }[];
    // some still have to acknowledge, the demo employee too
    if (i % 4 !== 3 && !person.email.startsWith('employee@')) {
      await as(person, day(25));
      await trx('schaffe.bonus_goals').whereIn('id', ids.map((g) => g.id)).update({ acknowledged_at: day(25) });
    }
    if (i % 4 === 0) {
      await as(manager, day(340));
      for (const [n, achievement] of [120, 80, 100].entries()) await trx('schaffe.bonus_goals').where({ id: ids[n]!.id }).update({ achievement });
    }
  }
  return reports.length * TEMPLATES.length;
}
