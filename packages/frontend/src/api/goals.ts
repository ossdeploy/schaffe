/** Goals & OKRs: PostgREST hooks (visibility is decided by RLS — see docs/00_implementation_plan.md §11.2). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Goal, GoalKeyResult, GoalShare, GoalWrite } from '@schaffe/shared';
import { isoDate } from '@/lib/format';
import { rest, restAll } from './client';
import { qk } from './keys';

/** All visible goals whose period overlaps [start, end] (a quarter also shows its year and month goals). */
export function useGoalsInRange(start: string, end: string) {
  return useQuery({
    queryKey: qk.goals.range(start, end),
    queryFn: ({ signal }) => restAll<Goal>('goals', { period_start: `lte.${end}`, period_end: `gte.${start}`, order: 'period_start,title' }, signal),
  });
}

export function useGoal(id: string) {
  return useQuery({
    queryKey: qk.goals.goal(id),
    queryFn: async ({ signal }) => (await rest<Goal[]>('goals', { params: { id: `eq.${id}`, limit: 1 }, signal })).data[0] ?? null,
  });
}

export function useGoalChildren(id: string) {
  return useQuery({
    queryKey: qk.goals.children(id),
    queryFn: async ({ signal }) => (await rest<Goal[]>('goals', { params: { parent_id: `eq.${id}`, order: 'owner_name,title' }, signal })).data,
  });
}

/** Visible goals of a person whose period contains today. */
export function usePersonGoals(personId: string) {
  const today = isoDate();
  return useQuery({
    queryKey: qk.goals.person(personId, today),
    queryFn: async ({ signal }) =>
      (await rest<Goal[]>('goals', {
        params: { owner_person_id: `eq.${personId}`, period_start: `lte.${today}`, period_end: `gte.${today}`, order: 'period,title' },
        signal,
      })).data,
  });
}

export function useKeyResults(goalId: string) {
  return useQuery({
    queryKey: qk.goals.keyResults(goalId),
    queryFn: async ({ signal }) =>
      (await rest<GoalKeyResult[]>('goal_key_results', { params: { goal_id: `eq.${goalId}`, order: 'sort_order,created_at' }, signal })).data,
  });
}

export function useGoalShares(goalId: string) {
  return useQuery({
    queryKey: qk.goals.shares(goalId),
    queryFn: async ({ signal }) => (await rest<GoalShare[]>('goal_shares', { params: { goal_id: `eq.${goalId}`, order: 'person_name' }, signal })).data,
  });
}

// ─── mutations (everything below invalidates all goal queries: progress and counts are computed) ──

export type KeyResultInput = Pick<GoalKeyResult, 'title' | 'start_value' | 'target_value' | 'current_value' | 'unit'>;

function useGoalMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: qk.goals.all }) });
}

/** Creates the goal, then its key results (not atomic: a goal without key results can be completed on its page). */
export const useCreateGoal = () =>
  useGoalMutation(async ({ goal, keyResults }: { goal: GoalWrite; keyResults: KeyResultInput[] }) => {
    const { data } = await rest<Goal[]>('goals', { method: 'POST', body: goal, prefer: 'return=representation' });
    const created = data[0]!;
    if (keyResults.length) {
      await rest('goal_key_results', { method: 'POST', body: keyResults.map((k, i) => ({ ...k, goal_id: created.id, sort_order: i })) });
    }
    return created;
  });

export const usePatchGoal = () =>
  useGoalMutation(async ({ id, patch }: { id: string; patch: Partial<GoalWrite> }) => {
    await rest('goals', { method: 'PATCH', params: { id: `eq.${id}` }, body: patch });
  });

export const useDeleteGoal = () => useGoalMutation(async (id: string) => void (await rest('goals', { method: 'DELETE', params: { id: `eq.${id}` } })));

export const useSaveKeyResult = () =>
  useGoalMutation(async ({ id, goalId, values, sortOrder }: { id?: string; goalId: string; values: Partial<KeyResultInput>; sortOrder?: number }) => {
    if (id) await rest('goal_key_results', { method: 'PATCH', params: { id: `eq.${id}` }, body: values });
    else await rest('goal_key_results', { method: 'POST', body: { ...values, goal_id: goalId, sort_order: sortOrder ?? 0 } });
  });

export const useDeleteKeyResult = () =>
  useGoalMutation(async (id: string) => void (await rest('goal_key_results', { method: 'DELETE', params: { id: `eq.${id}` } })));

export const useShareGoal = () =>
  useGoalMutation(async ({ goalId, personId, share }: { goalId: string; personId: string; share: boolean }) => {
    if (share) await rest('goal_shares', { method: 'POST', body: { goal_id: goalId, person_id: personId } });
    else await rest('goal_shares', { method: 'DELETE', params: { goal_id: `eq.${goalId}`, person_id: `eq.${personId}` } });
  });
