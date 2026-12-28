/** OKRs (`okrs` in the API): PostgREST hooks (visibility is decided by RLS — see docs/00_implementation_plan.md §11.2). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Okr, OkrKeyResult, OkrShare, OkrWrite } from '@schaffe/shared';
import { isoDate } from '@/lib/format';
import { rest, restAll } from './client';
import { qk } from './keys';

/** All visible okrs whose period overlaps [start, end] (a quarter also shows its year and month okrs). */
export function useOkrsInRange(start: string, end: string) {
  return useQuery({
    queryKey: qk.okrs.range(start, end),
    queryFn: ({ signal }) => restAll<Okr>('okrs', { period_start: `lte.${end}`, period_end: `gte.${start}`, order: 'period_start,title' }, signal),
  });
}

export function useOkr(id: string) {
  return useQuery({
    queryKey: qk.okrs.okr(id),
    queryFn: async ({ signal }) => (await rest<Okr[]>('okrs', { params: { id: `eq.${id}`, limit: 1 }, signal })).data[0] ?? null,
  });
}

export function useOkrChildren(id: string) {
  return useQuery({
    queryKey: qk.okrs.children(id),
    queryFn: async ({ signal }) => (await rest<Okr[]>('okrs', { params: { parent_id: `eq.${id}`, order: 'owner_name,title' }, signal })).data,
  });
}

/** Visible okrs of a person whose period contains today. */
export function usePersonOkrs(personId: string) {
  const today = isoDate();
  return useQuery({
    queryKey: qk.okrs.person(personId, today),
    queryFn: async ({ signal }) =>
      (await rest<Okr[]>('okrs', {
        params: { owner_person_id: `eq.${personId}`, period_start: `lte.${today}`, period_end: `gte.${today}`, order: 'period,title' },
        signal,
      })).data,
  });
}

export function useKeyResults(okrId: string) {
  return useQuery({
    queryKey: qk.okrs.keyResults(okrId),
    queryFn: async ({ signal }) =>
      (await rest<OkrKeyResult[]>('okr_key_results', { params: { okr_id: `eq.${okrId}`, order: 'sort_order,created_at' }, signal })).data,
  });
}

export function useOkrShares(okrId: string) {
  return useQuery({
    queryKey: qk.okrs.shares(okrId),
    queryFn: async ({ signal }) => (await rest<OkrShare[]>('okr_shares', { params: { okr_id: `eq.${okrId}`, order: 'person_name' }, signal })).data,
  });
}

// ─── mutations (everything below invalidates all okr queries: progress and counts are computed) ──

export type KeyResultInput = Pick<OkrKeyResult, 'title' | 'start_value' | 'target_value' | 'current_value' | 'unit'>;

function useOkrMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: qk.okrs.all }) });
}

/** Creates the okr, then its key results (not atomic: a okr without key results can be completed on its page). */
export const useCreateOkr = () =>
  useOkrMutation(async ({ okr, keyResults }: { okr: OkrWrite; keyResults: KeyResultInput[] }) => {
    const { data } = await rest<Okr[]>('okrs', { method: 'POST', body: okr, prefer: 'return=representation' });
    const created = data[0]!;
    if (keyResults.length) {
      await rest('okr_key_results', { method: 'POST', body: keyResults.map((k, i) => ({ ...k, okr_id: created.id, sort_order: i })) });
    }
    return created;
  });

export const usePatchOkr = () =>
  useOkrMutation(async ({ id, patch }: { id: string; patch: Partial<OkrWrite> }) => {
    await rest('okrs', { method: 'PATCH', params: { id: `eq.${id}` }, body: patch });
  });

export const useDeleteOkr = () => useOkrMutation(async (id: string) => void (await rest('okrs', { method: 'DELETE', params: { id: `eq.${id}` } })));

export const useSaveKeyResult = () =>
  useOkrMutation(async ({ id, okrId, values, sortOrder }: { id?: string; okrId: string; values: Partial<KeyResultInput>; sortOrder?: number }) => {
    if (id) await rest('okr_key_results', { method: 'PATCH', params: { id: `eq.${id}` }, body: values });
    else await rest('okr_key_results', { method: 'POST', body: { ...values, okr_id: okrId, sort_order: sortOrder ?? 0 } });
  });

export const useDeleteKeyResult = () =>
  useOkrMutation(async (id: string) => void (await rest('okr_key_results', { method: 'DELETE', params: { id: `eq.${id}` } })));

export const useShareOkr = () =>
  useOkrMutation(async ({ okrId, personId, share }: { okrId: string; personId: string; share: boolean }) => {
    if (share) await rest('okr_shares', { method: 'POST', body: { okr_id: okrId, person_id: personId } });
    else await rest('okr_shares', { method: 'DELETE', params: { okr_id: `eq.${okrId}`, person_id: `eq.${personId}` } });
  });
