import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrgUnit, OrgUnitEdge, OrgUnitTreeNode } from '@schaffe/shared';
import { rest, restAll } from './client';
import { qk } from './keys';

export async function fetchDescendants(unitId: string, signal?: AbortSignal) {
  return (await rest<OrgUnitTreeNode[]>('rpc/org_unit_descendants', { params: { unit_id: unitId }, signal })).data;
}

/** All org units (~80 rows) — cached for a while, used for name lookups everywhere. */
export function useOrgUnits() {
  return useQuery({
    queryKey: qk.orgUnits.list,
    queryFn: ({ signal }) => restAll<OrgUnit>('org_units', { order: 'name.asc' }, signal),
    staleTime: 5 * 60_000,
  });
}

export function useOrgUnitEdges() {
  return useQuery({
    queryKey: qk.orgUnits.edges,
    queryFn: ({ signal }) => restAll<OrgUnitEdge>('org_unit_edges', { select: 'parent_id,child_id,edge_type' }, signal),
    staleTime: 5 * 60_000,
  });
}

export function useOrgUnit(id: string) {
  return useQuery({
    queryKey: qk.orgUnits.detail(id),
    queryFn: async ({ signal }) => {
      const { data } = await rest<OrgUnit[]>('org_units', { params: { id: `eq.${id}`, limit: 1 }, signal });
      return data[0] ?? null;
    },
  });
}

export function useOrgUnitDescendants(id: string | undefined) {
  return useQuery({
    queryKey: qk.orgUnits.descendants(id ?? ''),
    enabled: Boolean(id),
    queryFn: ({ signal }) => fetchDescendants(id!, signal),
    staleTime: 5 * 60_000,
  });
}

/** Lookup map id → unit. */
export function useOrgUnitMap() {
  const q = useOrgUnits();
  const map = new Map<string, OrgUnit>();
  for (const u of q.data ?? []) map.set(u.id, u);
  return { ...q, map };
}

/** HR: the units as they were at the end of a past day. */
export function useOrgUnitsOn(day: string | undefined) {
  return useQuery({
    queryKey: qk.orgUnits.asOf(day ?? ''),
    enabled: Boolean(day),
    queryFn: ({ signal }) => restAll<OrgUnit>('rpc/org_units_as_of', { on_date: day, order: 'name.asc' }, signal),
  });
}

function useOrgUnitMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // not awaited: the dialogs close and leave the page of a deleted unit first
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.orgUnits.all });
      void qc.invalidateQueries({ queryKey: qk.changeLog.all });
    },
  });
}

export const useAddOrgUnit = () =>
  useOrgUnitMutation((unit: Pick<OrgUnit, 'name' | 'code' | 'kind' | 'valid_from'> & { parent_id?: string; purpose?: string; cost_center?: string }) =>
    rest<string>('rpc/add_org_unit', { method: 'POST', body: unit }),
  );

/** Resolves to the last day of the unit, or null if it was deleted because nothing referred to it. */
export const useRemoveOrgUnit = () =>
  useOrgUnitMutation(async (args: { unit_id: string; effective_on: string }) => (await rest<string | null>('rpc/remove_org_unit', { method: 'POST', body: args })).data);

export const usePatchOrgUnit = () =>
  useOrgUnitMutation(({ id, ...patch }: { id: string; purpose?: string | null; valid_to?: null }) => rest('org_units', { method: 'PATCH', params: { id: `eq.${id}` }, body: patch }));
