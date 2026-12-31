/** Company deadlines: top managers in December, the level below in January, the next one in February. */
import type { CompanyDeadlineWrite, DeadlineStep } from '@schaffe/shared';
import type { Knex } from 'knex';

const LEVELS = 4;
/** first and last day in the month of the level */
const ONE_MONTH: [DeadlineStep, number, number][] = [
  ['performance_self', 1, 7],
  ['performance_manager', 8, 14],
  ['bonus_self', 1, 7],
  ['bonus_manager', 8, 16],
  ['goals_set', 8, 12],
  ['goals_check', 12, 14],
  ['goals_talk', 14, 16],
  ['goals_ack', 16, 17],
];
const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

export async function seedDeadlines(trx: Knex.Transaction, { today }: { today: string }): Promise<number> {
  const thisYear = Number(today.slice(0, 4));
  const rows: CompanyDeadlineWrite[] = [];
  for (const year of [thisYear - 1, thisYear, thisYear + 1])
    for (let level = 0; level < LEVELS; level++) {
      // goals are set for the coming year, all the rest looks back on the year itself
      for (const [step, from, to] of ONE_MONTH) {
        const y = step.startsWith('goals') ? year - 1 : year;
        rows.push({ period: year, level, step, starts_on: iso(y, 11 + level, from), due_on: iso(y, 11 + level, to) });
      }
      rows.push(
        { period: year, level, step: 'growth_person', starts_on: iso(year, 3, 1), due_on: iso(year, 3, 15) },
        { period: year, level, step: 'growth_manager', starts_on: iso(year, 3, 15), due_on: iso(year, 3, 31) },
        { period: year, level, step: 'growth_talk', starts_on: iso(year, 4, 1), due_on: iso(year, 5, 31) },
      );
    }
  await trx('schaffe.deadlines').insert(rows);
  await trx('schaffe.custom_deadlines').insert(
    [thisYear - 1, thisYear, thisYear + 1].map((y) => ({
      title: 'Carry-over of holidays',
      description: 'Tell HR which holidays you want to take next year.',
      starts_on: null,
      due_on: iso(y, 9, 30),
    })),
  );
  return rows.length;
}
