import { useQuery } from '@tanstack/react-query';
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

export function useOrgUnitAncestors(id: string) {
  return useQuery({
    queryKey: qk.orgUnits.ancestors(id),
    queryFn: async ({ signal }) =>
      (await rest<OrgUnitTreeNode[]>('rpc/org_unit_ancestors', { params: { unit_id: id }, signal })).data,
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
