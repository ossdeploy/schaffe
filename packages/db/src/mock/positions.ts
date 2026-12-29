/**
 * Open positions mock data (docs/00_implementation_plan.md §12.4), seeded last in the same transaction: drafts proposed
 * by the unit lead, opened (and later filled / paused) by the HR admin, backdated for the change log.
 */
import type { Knex } from 'knex';
import type { PositionStatus } from '@schaffe/shared';
import { LOCATIONS } from './data.js';
import { Rng, addDays, maxDate } from './random.js';

const POSITIONS_SEED = 20_260_501;
type Actor = { id: string; email: string };
type Team = { id: string; name: string; lead_id: string; lead_email: string; lead_since: string; titles: string[]; joiner_id: string | null };

const describe = (title: string, team: string) =>
  `We are looking for a ${title} to join our ${team} team.\n\n` +
  `## Your tasks\n- Own topics end to end\n- Work closely with colleagues in research, engineering and sales\n\n` +
  `## What you bring\n- Relevant experience, and joy in solving problems together\n- Clear communication in English; German is a plus`;

export async function seedPositions(trx: Knex.Transaction, input: { today: string; managerId: string; employeeId: string; hrAdmin: Actor }): Promise<Record<string, number>> {
  const { today, managerId, employeeId, hrAdmin } = input;
  const rng = new Rng(POSITIONS_SEED);
  const teams = ((await trx.raw(`
    select u.id, u.name, l.id as lead_id, l.email::text as lead_email, l.start_date::text as lead_since,
      array(select distinct p.job_title from schaffe.memberships m join schaffe.people p on p.id = m.person_id
        where m.org_unit_id = u.id and m.role = 'member' and m.is_primary and schaffe.is_current(m.valid_from, m.valid_to)
          and p.worker_type = 'employee' order by 1) as titles,
      (select p.id from schaffe.memberships m join schaffe.people p on p.id = m.person_id
        where m.org_unit_id = u.id and m.is_primary and p.start_date > current_date order by p.employee_number limit 1) as joiner_id
    from schaffe.org_units u
    join lateral (select p.* from schaffe.memberships m join schaffe.people p on p.id = m.person_id
      where m.org_unit_id = u.id and m.role = 'lead' and schaffe.is_current(m.valid_from, m.valid_to) limit 1) l on true
    where u.kind = 'team' order by u.code`)) as { rows: Team[] }).rows.filter((t) => t.titles.length > 0);

  const actAs = (actor: Actor, at: string) =>
    trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true), set_config('schaffe.occurred_at', ?, true)`, [actor.id, actor.email, at]);

  const seed = async (team: Team, status: PositionStatus, boards: string[], filledBy: string | null = null, title = rng.pick(team.titles)) => {
    const id = rng.uuid();
    const location = rng.pick(Object.keys(LOCATIONS) as (keyof typeof LOCATIONS)[]);
    const drafted = maxDate(addDays(today, -rng.int(25, 90)), addDays(team.lead_since, 1));
    const lead = { id: team.lead_id, email: team.lead_email };
    const draftedAt = `${drafted}T09:20:00Z`;
    await actAs(lead, draftedAt);
    await trx('schaffe.positions').insert({
      id, title, org_unit_id: team.id, hiring_manager_id: lead.id, location, country_code: LOCATIONS[location].country,
      description: describe(title, team.name), target_start_date: addDays(today, rng.int(30, 120)), created_at: draftedAt, updated_at: draftedAt,
    });
    if (status === 'draft') return;
    await actAs(hrAdmin, `${addDays(drafted, 3)}T10:05:00Z`);
    await trx('schaffe.positions').where({ id }).update({
      status: 'open',
      ...(boards.length ? { external: true, contact_email: 'jobs@blackforest-sensors.example', ads: JSON.stringify(boards.map((board) => ({ board, url: board === 'Indeed' ? null : `https://www.${board.toLowerCase()}.example/jobs/${id.slice(0, 8)}` }))) } : {}),
    });
    if (status === 'open') return;
    await actAs(hrAdmin, `${addDays(drafted, 20)}T15:40:00Z`);
    await trx('schaffe.positions').where({ id }).update({ status, filled_by_person_id: filledBy });
  };

  await actAs(hrAdmin, `${addDays(today, -95)}T08:30:00Z`);
  await trx('schaffe.features').where({ key: 'careers' }).update({ enabled: true });

  for (const team of teams) {
    if (team.lead_id === managerId) {
      await seed(team, 'open', ['LinkedIn', 'StepStone']);
      await seed(team, 'draft', []);
      await seed(team, 'filled', ['LinkedIn'], employeeId, 'Frontend Engineer');
    } else if (team.joiner_id) {
      await seed(team, 'filled', ['LinkedIn'], team.joiner_id);
    } else if (rng.chance(0.5)) {
      const status = rng.weighted<PositionStatus>({ open: 60, draft: 20, on_hold: 12, cancelled: 8 });
      await seed(team, status, rng.pick<string[]>([[], ['LinkedIn'], ['LinkedIn', 'Indeed'], ['LinkedIn', 'StepStone', 'Indeed']]));
    }
  }
  const { rows } = (await trx.raw(`select status::text, count(*)::int as n from schaffe.positions group by status order by status`)) as { rows: { status: string; n: number }[] };
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}
