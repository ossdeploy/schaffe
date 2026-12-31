/** Company deadlines per level of the hierarchy: who sees and sets them is in docs/00_implementation_plan.md §22. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CompanyDeadline, CompanyDeadlineWrite, CustomDeadline, MyDeadline } from '@schaffe/shared';
import { inList, rest, restAll } from './client';
import { qk } from './keys';

export function useMyDeadlines(enabled = true) {
  return useQuery({ queryKey: qk.deadlines.mine, enabled, queryFn: ({ signal }) => restAll<MyDeadline>('rpc/my_deadlines', { order: 'due_on,period,step' }, signal) });
}

export const useCustomDeadlines = () =>
  useQuery({ queryKey: qk.deadlines.custom, queryFn: ({ signal }) => restAll<CustomDeadline>('custom_deadlines', { order: 'due_on,title,id' }, signal) });

/** Without an id it is a new one. */
export function useSaveCustomDeadline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: Omit<CustomDeadline, 'id'> & { id?: string }) =>
      id ? rest('custom_deadlines', { method: 'PATCH', params: { id: `eq.${id}` }, body }) : rest('custom_deadlines', { method: 'POST', body }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.deadlines.custom }),
  });
}

export function useDeleteCustomDeadline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rest('custom_deadlines', { method: 'DELETE', params: { id: `eq.${id}` } }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.deadlines.custom }),
  });
}

/** HR: the dates of all levels in a period, the levels there are, and the buffer wanted between two of them. */
export function useDeadlinePlan(period: number) {
  return useQuery({
    queryKey: qk.deadlines.plan(period),
    queryFn: async ({ signal }) => {
      const [rows, levels, settings] = await Promise.all([
        restAll<CompanyDeadline>('deadlines', { period: `eq.${period}`, order: 'level,step' }, signal),
        rest<{ level: number; people: number }[]>('rpc/hierarchy_levels', { signal }),
        rest<{ buffer_days: number }[]>('deadline_settings', { signal }),
      ]);
      return { rows, levels: levels.data, buffer: settings.data[0]?.buffer_days ?? 14 };
    },
  });
}

export function useSaveDeadlines() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ write, remove, buffer }: { write: CompanyDeadlineWrite[]; remove: string[]; buffer?: number }) => {
      if (write.length) await rest('deadlines', { method: 'POST', params: { on_conflict: 'period,level,step' }, body: write, prefer: 'resolution=merge-duplicates' });
      if (remove.length) await rest('deadlines', { method: 'DELETE', params: { id: inList(remove) } });
      if (buffer !== undefined) await rest('deadline_settings', { method: 'PATCH', params: { buffer_days: 'gte.0' }, body: { buffer_days: buffer } });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.deadlines.all }),
  });
}
