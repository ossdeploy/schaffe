import { useInfiniteQuery } from '@tanstack/react-query';
import type { ChangeLogEntry } from '@kollege/shared';
import { rest } from './client';
import { qk } from './keys';

const PAGE = 30;

function useChangeLog(key: readonly unknown[], filter: Record<string, string>) {
  return useInfiniteQuery({
    queryKey: key,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const { data, total } = await rest<ChangeLogEntry[]>('change_log', {
        params: { ...filter, order: 'occurred_at.desc,id.desc', limit: PAGE, offset: pageParam },
        count: true,
        signal,
      });
      return { rows: data, total: total ?? data.length, next: pageParam + PAGE };
    },
    getNextPageParam: (last) => (last.next < last.total ? last.next : undefined),
  });
}

/** Growth talk rows (HR sees them via subject_person_id) stay out of the directory history. */
const GROWTH_TABLES = 'not.in.(growth_talk_templates,growth_talk_series,growth_talks,growth_talk_action_items,growth_talk_private_notes)';

export const usePersonHistory = (personId: string) =>
  useChangeLog(qk.changeLog.person(personId), { subject_person_id: `eq.${personId}`, table_name: GROWTH_TABLES });
export const useOrgUnitHistory = (unitId: string) => useChangeLog(qk.changeLog.orgUnit(unitId), { subject_org_unit_id: `eq.${unitId}` });
