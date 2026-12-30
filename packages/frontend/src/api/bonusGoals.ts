/** Goals tied to bonus payments (`bonus_goals`): PostgREST hooks — access rules in docs/00_implementation_plan.md §14. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BonusGoal, BonusGoalWrite } from '@schaffe/shared';
import { TALK_CADENCE, type GoalTalk } from '@/lib/goal-talk';
import { isoDate } from '@/lib/format';
import type { PeriodRef } from '@/lib/okrs';
import { ApiError, rest, restAll } from './client';
import { qk } from './keys';
import { tr } from '@/lib/i18n';

/** The goals of one period the caller may see (own, reports', HR: everyone's). */
export function useBonusGoals(period: PeriodRef | undefined) {
  return useQuery({
    queryKey: qk.bonusGoals.period(period?.key ?? ''),
    enabled: Boolean(period),
    queryFn: ({ signal }) =>
      restAll<BonusGoal>('bonus_goals', { period: `eq.${period!.period}`, period_start: `eq.${period!.start}`, order: 'person_name,person_id,weight.desc,title,id' }, signal),
  });
}

type PeriodRow = Pick<BonusGoal, 'period' | 'period_start'>;

/** Which periods have goals, and whose. */
export function useGoalPeriods() {
  return useQuery({
    queryKey: qk.bonusGoals.periods,
    queryFn: ({ signal }) => restAll<PeriodRow & Pick<BonusGoal, 'person_id' | 'can_edit'>>('bonus_goals', { select: 'person_id,can_edit,period,period_start', order: 'id' }, signal),
  });
}

/** Periods the caller has opened for the goals of their reports, also those without goals yet. */
export function useOpenedPeriods() {
  return useQuery({
    queryKey: qk.bonusGoals.opened,
    queryFn: ({ signal }) => restAll<PeriodRow>('goal_periods', { select: 'period,period_start', order: 'period_start,period' }, signal),
  });
}

/** Lowest and highest achievement of an employee in percent (HR). */
export type BonusLimit = Pick<BonusGoal, 'min_percent' | 'max_percent'>;
export function useBonusLimit(personId: string | undefined) {
  return useQuery({
    queryKey: qk.bonusGoals.limit(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) =>
      (await rest<BonusLimit[]>('bonus_goal_limits', { params: { person_id: `eq.${personId}`, select: 'min_percent,max_percent' }, signal })).data[0] ?? { min_percent: 0, max_percent: 100 },
  });
}

function useBonusMutation<A>(fn: (args: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: qk.bonusGoals.all }) });
}

export const useOpenPeriod = () => useBonusMutation((p: PeriodRef) => rest('goal_periods', { method: 'POST', body: { period: p.period, period_start: p.start } }));
export const useRemovePeriod = () =>
  useBonusMutation((p: PeriodRef) => rest('goal_periods', { method: 'DELETE', params: { period: `eq.${p.period}`, period_start: `eq.${p.start}` } }));

export type BonusGoalPatch = Partial<Omit<BonusGoalWrite, 'person_id' | 'period' | 'period_start'> & Pick<BonusGoal, 'achievement'>>;

/** One goal or the copies of a shared one; all or none are saved. */
export const useSaveBonusGoals = () =>
  useBonusMutation(async (args: { ids: string[]; patch: BonusGoalPatch } | { create: BonusGoalWrite[] }) => {
    if ('create' in args) return void (await rest('bonus_goals', { method: 'POST', body: args.create }));
    const { data } = await rest<BonusGoal[]>('bonus_goals', { method: 'PATCH', params: { id: `in.(${args.ids.join(',')})` }, body: args.patch, prefer: 'return=representation' });
    // RLS filters rows the caller may not change: PostgREST then answers 200 without them
    if (data.length < args.ids.length) throw new ApiError(403, data.length ? tr('Some of these goals can no longer be changed by you') : tr('You can no longer change this goal'));
  });

export const useDeleteBonusGoal = () => useBonusMutation((id: string) => rest('bonus_goals', { method: 'DELETE', params: { id: `eq.${id}` } }));

/** All goals of one period, as read. */
export const useAcknowledgeBonusGoals = () =>
  useBonusMutation((goals: BonusGoal[]) => rest('rpc/acknowledge_bonus_goals', { method: 'POST', body: { goals: goals.map((g) => ({ id: g.id, updated_at: g.updated_at })) } }));

/** Annual, quarterly and monthly talks of a year, as far as the caller sees them. */
export function useGoalTalks(year: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.growth.ofYear(year ?? ''),
    enabled: enabled && Boolean(year),
    queryFn: ({ signal }) =>
      restAll<GoalTalk>(
        'growth_talks',
        {
          select: 'id,person_id,cadence,status,scheduled_at,completed_at',
          cadence: `in.(${Object.values(TALK_CADENCE).join(',')})`,
          // a day more on both sides: the calendar day is the local one
          and: `(scheduled_at.gte.${Number(year) - 1}-12-31,scheduled_at.lt.${Number(year) + 1}-01-02)`,
          order: 'scheduled_at,id',
        },
        signal,
      ),
  });
}

/** The next planned talk in which this person's goals can be set: the annual one, else a quarterly or monthly one; null: none. */
export function useNextGoalTalk(personId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.growth.nextGoalTalk(personId ?? ''),
    enabled: enabled && Boolean(personId),
    queryFn: async ({ signal }) => {
      const { data } = await rest<GoalTalk[]>('growth_talks', {
        params: {
          select: 'id,person_id,cadence,status,scheduled_at,completed_at',
          person_id: `eq.${personId}`,
          status: 'eq.scheduled',
          cadence: `in.(${Object.values(TALK_CADENCE).join(',')})`,
          scheduled_at: `gte.${isoDate()}`,
          order: 'scheduled_at',
        },
        signal,
      });
      return data.find((t) => t.cadence === 'annual') ?? data[0] ?? null;
    },
  });
}

export const useSaveBonusLimit = () =>
  useBonusMutation((body: { person_id: string } & BonusLimit) =>
    rest('bonus_goal_limits', { method: 'POST', params: { on_conflict: 'person_id' }, body, prefer: 'resolution=merge-duplicates' }),
  );
