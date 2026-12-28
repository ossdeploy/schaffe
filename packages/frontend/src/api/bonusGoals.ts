/** Goals tied to bonus payments (`bonus_goals`): PostgREST hooks — access rules in docs/00_implementation_plan.md §14. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BonusGoal, BonusGoalWrite } from '@schaffe/shared';
import { ApiError, rest, restAll } from './client';
import { qk } from './keys';

/** All goals the caller may see (own, reports', HR: everyone's) whose period overlaps [start, end]. */
export function useBonusGoals(start: string, end: string) {
  return useQuery({
    queryKey: qk.bonusGoals.range(start, end),
    queryFn: ({ signal }) =>
      restAll<BonusGoal>('bonus_goals', { period_start: `lte.${end}`, period_end: `gte.${start}`, order: 'person_name,person_id,period_start,weight.desc,title,id' }, signal),
  });
}

/** Maximum achievement of an employee in percent (HR). */
export function useBonusLimit(personId: string | undefined) {
  return useQuery({
    queryKey: qk.bonusGoals.limit(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) =>
      (await rest<{ max_percent: number }[]>('bonus_goal_limits', { params: { person_id: `eq.${personId}`, select: 'max_percent' }, signal })).data[0]?.max_percent ?? 100,
  });
}

function useBonusMutation<A>(fn: (args: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: qk.bonusGoals.all }) });
}

export type BonusGoalPatch = Partial<Omit<BonusGoalWrite, 'person_id'> & Pick<BonusGoal, 'achievement'>>;

export const useSaveBonusGoal = () =>
  useBonusMutation(async (args: { id: string; patch: BonusGoalPatch } | { create: BonusGoalWrite }) => {
    const { data } =
      'create' in args
        ? await rest<BonusGoal[]>('bonus_goals', { method: 'POST', body: args.create, prefer: 'return=representation' })
        : await rest<BonusGoal[]>('bonus_goals', { method: 'PATCH', params: { id: `eq.${args.id}` }, body: args.patch, prefer: 'return=representation' });
    // RLS filters rows the caller may not change: PostgREST then answers 200 with no row
    if (!data[0]) throw new ApiError(403, 'You can no longer change this goal');
  });

export const useDeleteBonusGoal = () => useBonusMutation((id: string) => rest('bonus_goals', { method: 'DELETE', params: { id: `eq.${id}` } }));

export const useAcknowledgeBonusGoal = () =>
  useBonusMutation((g: BonusGoal) => rest('rpc/acknowledge_bonus_goal', { method: 'POST', body: { bonus_goal_id: g.id, seen_updated_at: g.updated_at } }));

export const useSaveBonusLimit = () =>
  useBonusMutation((body: { person_id: string; max_percent: number }) =>
    rest('bonus_goal_limits', { method: 'POST', params: { on_conflict: 'person_id' }, body, prefer: 'resolution=merge-duplicates' }),
  );
