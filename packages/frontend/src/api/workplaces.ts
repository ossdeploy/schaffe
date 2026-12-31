import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Workplace } from '@schaffe/shared';
import { rest, restAll } from './client';
import { qk } from './keys';

export const useWorkplaces = () => useQuery({ queryKey: qk.workplaces, queryFn: ({ signal }) => restAll<Workplace>('workplaces', { order: 'name' }, signal) });

/** `isNew`: refused if there is one of that name already. */
export function useSaveWorkplace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ isNew, ...w }: Workplace & { isNew: boolean }) =>
      rest('workplaces', { method: 'POST', body: w, ...(!isNew && { params: { on_conflict: 'name' }, prefer: 'resolution=merge-duplicates' }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.workplaces }),
  });
}

/** People keep the location: they have it by name. */
export function useDeleteWorkplace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => rest('workplaces', { method: 'DELETE', params: { name: `eq.${name}` } }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.workplaces }),
  });
}
