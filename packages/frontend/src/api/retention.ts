import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ErasureRequest, RetentionPeriod, RetentionRun } from '@schaffe/shared';
import { rest } from './client';
import { qk } from './keys';

export const useRetentionPeriods = (enabled: boolean) =>
  useQuery({ queryKey: qk.retention.periods, enabled, queryFn: async ({ signal }) => (await rest<RetentionPeriod[]>('retention_periods', { params: { order: 'kind.desc' }, signal })).data });

export const useRetentionRuns = (enabled: boolean) =>
  useQuery({
    queryKey: qk.retention.runs,
    enabled,
    queryFn: async ({ signal }) => (await rest<RetentionRun[]>('retention_runs', { params: { order: 'run_on.desc,kind', limit: 100 }, signal })).data,
  });

export const useErasureRequests = (enabled: boolean) =>
  useQuery({
    queryKey: qk.retention.requests,
    enabled,
    queryFn: async ({ signal }) => (await rest<ErasureRequest[]>('erasure_requests', { params: { erased_at: 'is.null', order: 'created_at' }, signal })).data,
  });

function useRetentionMutation<A>(fn: (args: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: qk.retention.all }) });
}

export const useSetRetentionPeriod = () =>
  useRetentionMutation(({ kind, months }: Pick<RetentionPeriod, 'kind' | 'months'>) => rest('retention_periods', { method: 'PATCH', params: { kind: `eq.${kind}` }, body: { months } }));

export const useRequestErasure = () => useRetentionMutation((personId: string) => rest('rpc/request_erasure', { method: 'POST', body: { person_id: personId } }));

export const useWithdrawErasure = () => useRetentionMutation((id: string) => rest('erasure_requests', { method: 'DELETE', params: { id: `eq.${id}` } }));

/** The person may appear in any cached list. */
export function useErasePerson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (personId: string) => rest('rpc/erase_person', { method: 'POST', body: { person_id: personId } }),
    onSettled: () => qc.invalidateQueries(),
  });
}
