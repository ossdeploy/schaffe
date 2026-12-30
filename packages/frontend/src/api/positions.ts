/** Open positions: PostgREST hooks (visibility and writes are decided by RLS — docs/00_implementation_plan.md §12.2). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Position, PositionWrite } from '@schaffe/shared';
import { ApiError, rest, restAll } from './client';
import { useMe } from './auth';
import { qk } from './keys';
import { usePersonMemberships } from './memberships';
import { tr } from '@/lib/i18n';

/** All positions the caller may see; the pages filter client-side (a few hundred rows at most). */
export function usePositions() {
  return useQuery({
    queryKey: qk.positions.list,
    queryFn: ({ signal }) => restAll<Position>('positions', { order: 'opened_on.desc.nullsfirst,title,id' }, signal),
  });
}

export function usePosition(id: string) {
  return useQuery({
    queryKey: qk.positions.detail(id),
    queryFn: async ({ signal }) => (await rest<Position[]>('positions', { params: { id: `eq.${id}`, limit: 1 }, signal })).data[0] ?? null,
  });
}

/** Filled positions this person was hired for (visible to HR, the hiring manager and leads of the unit). */
export function usePersonPositions(personId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.positions.filledBy(personId),
    enabled,
    queryFn: async ({ signal }) => (await rest<Position[]>('positions', { params: { filled_by_person_id: `eq.${personId}`, order: 'opened_on.desc' }, signal })).data,
  });
}

/** What the caller may do: HR everything, leads and deputies propose drafts for their units. */
export function usePositionRights() {
  const me = useMe().data;
  const memberships = usePersonMemberships(me?.personId ?? '', Boolean(me?.personId));
  const isHr = me?.role === 'schaffe_hr';
  return { isHr, canCreate: isHr || (memberships.data ?? []).some((m) => m.is_current && m.role !== 'member') };
}

export function useSavePosition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Partial<PositionWrite> }) => {
      const { data } = await rest<Position[]>('positions', {
        method: id ? 'PATCH' : 'POST',
        params: id ? { id: `eq.${id}` } : undefined,
        body: values,
        prefer: 'return=representation',
      });
      // RLS filters rows the caller may not change: PostgREST then answers 200 with no row
      if (!data[0]) throw new ApiError(403, tr('You can no longer change this position'));
      return data[0];
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.positions.all }),
  });
}

export function useDeletePosition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => void (await rest('positions', { method: 'DELETE', params: { id: `eq.${id}` } })),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.positions.all }),
  });
}
