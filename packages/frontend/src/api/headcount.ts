import { useQuery } from '@tanstack/react-query';
import type { HeadcountPoint } from '@kollege/shared';
import { rest } from './client';
import { qk } from './keys';

export function useHeadcountTimeline(months = 24, orgUnitId: string | null = null) {
  return useQuery({
    queryKey: qk.headcount.timeline(months, orgUnitId),
    queryFn: async ({ signal }) =>
      (await rest<HeadcountPoint[]>('rpc/headcount_timeline', { params: { months, org_unit_id: orgUnitId ?? undefined }, signal })).data,
    staleTime: 5 * 60_000,
  });
}
