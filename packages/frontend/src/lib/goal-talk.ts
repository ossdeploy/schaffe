/** The talk in which the goals of a period are discussed: the annual one for a year, the quarterly one for a quarter, the monthly one for a month. */
import type { GoalPeriod, GrowthTalk } from '@schaffe/shared';

export type GoalTalk = Pick<GrowthTalk, 'id' | 'person_id' | 'cadence' | 'status' | 'scheduled_at' | 'completed_at'>;

export const TALK_CADENCE = { year: 'annual', quarter: 'quarterly', month: 'monthly' } as const satisfies Record<GoalPeriod, GrowthTalk['cadence']>;

/** The held one, else the next planned one, else the last missed one; undefined: none in this period. */
export function goalTalk<T extends GoalTalk>(talks: T[], personId: string, period: GoalPeriod, start: string, end: string): T | undefined {
  const day = (t: T) => new Date(t.scheduled_at).toLocaleDateString('sv-SE');
  const own = talks
    .filter((t) => t.person_id === personId && t.cadence === TALK_CADENCE[period] && day(t) >= start && day(t) <= end)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  return own.findLast((t) => t.status === 'completed') ?? own.find((t) => t.status === 'scheduled') ?? own.findLast((t) => t.status === 'missed');
}
