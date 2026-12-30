import { useInfiniteQuery } from '@tanstack/react-query';
import type { ChangeLogEntry } from '@schaffe/shared';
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

const GROWTH = 'growth_talk_templates,growth_talk_series,growth_talks,growth_talk_action_items,growth_talk_private_notes';
/** Table filter per area of the global change log (`/admin/changes`). */
const AREA_TABLES: Record<ChangeLogArea, string> = {
  directory: 'in.(people,memberships,reporting_lines,person_attributes,attribute_definitions,org_units,org_unit_edges,impersonations)',
  people: 'in.(people,memberships,reporting_lines,person_attributes,impersonations)',
  org: 'in.(org_units,org_unit_edges)',
  growth: `in.(${GROWTH})`,
  okrs: 'in.(okrs,okr_key_results,okr_shares,goals,goal_key_results,goal_shares)', // goal…: names in older entries,
  goals: 'in.(bonus_goals,bonus_goal_limits)',
  positions: 'eq.positions',
  trainings: 'in.(trainings,training_assignments,training_attempts)', // not training_records: one entry per person and assignment
};
export const CHANGE_LOG_AREAS = ['directory', 'people', 'org', 'growth', 'okrs', 'goals', 'positions', 'trainings'] as const;
export type ChangeLogArea = (typeof CHANGE_LOG_AREAS)[number];

/** Growth talk / OKR rows (they carry subject_person_id too) stay out of the directory history. */
const DIRECTORY_TABLES = AREA_TABLES.directory;

export const usePersonHistory = (personId: string) =>
  useChangeLog(qk.changeLog.person(personId), { subject_person_id: `eq.${personId}`, table_name: DIRECTORY_TABLES });
export const useOrgUnitHistory = (unitId: string) => useChangeLog(qk.changeLog.orgUnit(unitId), { subject_org_unit_id: `eq.${unitId}`, table_name: DIRECTORY_TABLES });
export const useChangeLogFeed = (area: ChangeLogArea) => useChangeLog(qk.changeLog.feed(area), { table_name: AREA_TABLES[area] });
export const usePositionHistory = (id: string) => useChangeLog(qk.positions.history(id), { table_name: AREA_TABLES.positions, row_id: `eq.${id}` });
/**
 * An OKR's own rows and those of its key results / shares (keyed under `okrs`, so OKR mutations refresh it).
 * The indexed subject (= the owner) narrows the scan; the jsonb match alone cannot use an index under RLS.
 * shortcut: rows from before an owner change are not shown; store okr_id on change_log rows if that matters.
 */
export const useOkrHistory = (okrId: string, owner: { person?: string | null; unit?: string | null }) =>
  useChangeLog(qk.okrs.history(okrId), {
    table_name: AREA_TABLES.okrs,
    ...(owner.person ? { subject_person_id: `eq.${owner.person}` } : { subject_org_unit_id: `eq.${owner.unit}` }),
    or: `(row_id.eq.${okrId},new_data->>okr_id.eq.${okrId},old_data->>okr_id.eq.${okrId},new_data->>goal_id.eq.${okrId},old_data->>goal_id.eq.${okrId})`,
  });
