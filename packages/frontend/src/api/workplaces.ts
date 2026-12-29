import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Workplace } from '@schaffe/shared';
import { rest, restAll } from './client';
import { qk } from './keys';

export const useWorkplaces = () => useQuery({ queryKey: qk.workplaces, queryFn: ({ signal }) => restAll<Workplace>('workplaces', { order: 'name' }, signal) });

/** Without any detail the entry is removed; people keep the location. */
export function useSaveWorkplace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (w: Workplace) =>
      w.latitude !== null || w.legal_entity || w.address
        ? rest('workplaces', { method: 'POST', params: { on_conflict: 'name' }, body: w, prefer: 'resolution=merge-duplicates' })
        : rest('workplaces', { method: 'DELETE', params: { name: `eq.${w.name}` } }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.workplaces }),
  });
}
