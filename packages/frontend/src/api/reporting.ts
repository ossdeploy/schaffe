import { useQuery } from '@tanstack/react-query';
import type { ManagementChainEntry, ReportingLine } from '@schaffe/shared';
import { rest } from './client';
import { qk } from './keys';

/** Lines where the person reports to someone (solid + dotted, current + past). */
export function useManagers(personId: string) {
  return useQuery({
    queryKey: qk.reporting.managers(personId),
    queryFn: async ({ signal }) =>
      (await rest<ReportingLine[]>('reporting_lines', { params: { person_id: `eq.${personId}`, order: 'is_current.desc,valid_from.desc' }, signal })).data,
  });
}

/** Current lines where the person is the manager. */
export function useReports(personId: string) {
  return useQuery({
    queryKey: qk.reporting.reports(personId),
    queryFn: async ({ signal }) =>
      (
        await rest<ReportingLine[]>('reporting_lines', {
          params: { manager_id: `eq.${personId}`, is_current: 'is.true', order: 'line_type.desc,person_name.asc', limit: 500 },
          signal,
        })
      ).data,
  });
}

export function useManagementChain(personId: string) {
  return useQuery({
    queryKey: qk.reporting.chain(personId),
    queryFn: async ({ signal }) =>
      (await rest<ManagementChainEntry[]>('rpc/management_chain', { params: { person_id: personId }, signal })).data.sort(
        (a, b) => b.depth - a.depth,
      ),
  });
}
