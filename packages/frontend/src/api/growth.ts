/**
 * Growth talks (milestone 2) — all HTTP for `/growth-talks`, the talk workspace, the profile card and the sidebar badge.
 * Visibility is decided by RLS; the UI derives editability from `my_relation` (see docs §10.2 / implementation notes).
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  GrowthActionItem,
  GrowthActionItemStatus,
  GrowthCadence,
  GrowthCoverageRow,
  GrowthPrivateNote,
  GrowthTalk,
  GrowthTalkPatch,
  GrowthTalkSeries,
  GrowthTalkStatsPoint,
  GrowthTalkTemplate,
  GrowthTalkTextField,
  GrowthTextMap,
  StartGrowthSeriesArgs,
} from '@kollege/shared';
import { inList, rest } from './client';
import { qk } from './keys';

/** Talk list columns (no prep / notes — those are only loaded on the talk page). */
export const TALK_LIST_COLUMNS =
  'id,series_id,person_id,host_id,template_id,title,scheduled_at,duration_minutes,status,completed_at,person_ack_at,person_name,person_job_title,host_name,template_name,cadence,is_overdue,open_action_items,my_relation,summary,mood,prep_shared_at';

export type TalkListRow = Pick<
  GrowthTalk,
  | 'id'
  | 'series_id'
  | 'person_id'
  | 'host_id'
  | 'template_id'
  | 'title'
  | 'scheduled_at'
  | 'duration_minutes'
  | 'status'
  | 'completed_at'
  | 'person_ack_at'
  | 'person_name'
  | 'person_job_title'
  | 'host_name'
  | 'template_name'
  | 'cadence'
  | 'is_overdue'
  | 'open_action_items'
  | 'my_relation'
  | 'summary'
  | 'mood'
  | 'prep_shared_at'
>;

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** Sidebar badge: my scheduled talks (as person or host) that are overdue / due within 7 days. */
export function useGrowthBadge(personId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.badge(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) => {
      const { total } = await rest<unknown[]>('growth_talks', {
        params: {
          select: 'id',
          status: 'eq.scheduled',
          scheduled_at: `lte.${inDays(7)}`,
          or: `(person_id.eq.${personId},host_id.eq.${personId})`,
          limit: 1,
        },
        count: true,
        signal,
      });
      return total ?? 0;
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

/** Talks where I am the person (newest first). */
export function useMyTalks(personId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.myTalks(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) =>
      (
        await rest<TalkListRow[]>('growth_talks', {
          params: { select: TALK_LIST_COLUMNS, person_id: `eq.${personId}`, order: 'scheduled_at.desc', limit: 200 },
          signal,
        })
      ).data,
  });
}

/** Scheduled talks I host that are due within 14 days (incl. overdue), soonest first. */
export function useHostedUpcoming(personId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.hosted(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) =>
      (
        await rest<TalkListRow[]>('growth_talks', {
          params: {
            select: TALK_LIST_COLUMNS,
            host_id: `eq.${personId}`,
            status: 'eq.scheduled',
            scheduled_at: `lte.${inDays(14)}`,
            order: 'scheduled_at.asc',
            limit: 50,
          },
          signal,
        })
      ).data,
  });
}

/**
 * Carried-over items exist once per talk (copies with `carried_over_from_id`, originals stay open and edits propagate
 * along the chain) — show each chain once, as its newest copy.
 */
export function dedupeCarried<T extends { id: string; carried_over_from_id: string | null }>(items: T[]): T[] {
  const superseded = new Set(items.map((i) => i.carried_over_from_id).filter(Boolean) as string[]);
  return items.filter((i) => !superseded.has(i.id));
}

/** My open action items across all talks (one entry per carried-over chain). */
export function useMyActionItems(personId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.myItems(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) => {
      const { data } = await rest<GrowthActionItem[]>('growth_talk_action_items', {
        params: { owner_id: `eq.${personId}`, status: 'eq.open', order: 'due_date.asc.nullslast,talk_scheduled_at.desc', limit: 200 },
        signal,
      });
      return dedupeCarried(data);
    },
  });
}

export function useTalk(id: string) {
  return useQuery({
    queryKey: qk.growth.talk(id),
    queryFn: async ({ signal }) => {
      const { data } = await rest<GrowthTalk[]>('growth_talks', { params: { id: `eq.${id}`, limit: 1 }, signal });
      return data[0] ?? null;
    },
    // pick up the other party's edits; the section editors never overwrite a field that is focused or unsaved
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

export type SeriesTalkRow = Pick<GrowthTalk, 'id' | 'scheduled_at' | 'status' | 'is_overdue'>;

export function useSeriesTalks(seriesId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.seriesTalks(seriesId ?? ''),
    enabled: Boolean(seriesId),
    queryFn: async ({ signal }) =>
      (
        await rest<SeriesTalkRow[]>('growth_talks', {
          params: { select: 'id,scheduled_at,status,is_overdue', series_id: `eq.${seriesId}`, order: 'scheduled_at.asc,id.asc' },
          signal,
        })
      ).data,
  });
}

export function useSeries(id: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.series(id ?? ''),
    enabled: Boolean(id),
    queryFn: async ({ signal }) => {
      const { data } = await rest<GrowthTalkSeries[]>('growth_talk_series', { params: { id: `eq.${id}`, limit: 1 }, signal });
      return data[0] ?? null;
    },
  });
}

/** All series of a person visible to me (RLS: person, host, current solid manager, HR). Active first. */
export function usePersonSeries(personId: string | null | undefined) {
  return useQuery({
    queryKey: qk.growth.personSeries(personId ?? ''),
    enabled: Boolean(personId),
    queryFn: async ({ signal }) =>
      (
        await rest<GrowthTalkSeries[]>('growth_talk_series', {
          params: { person_id: `eq.${personId}`, order: 'active.desc,starts_on.desc' },
          signal,
        })
      ).data,
  });
}

/** Talks of a person visible to me (metadata columns only) — the profile card. */
export function usePersonTalks(personId: string) {
  return useQuery({
    queryKey: qk.growth.personTalks(personId),
    queryFn: async ({ signal }) =>
      (
        await rest<TalkListRow[]>('growth_talks', {
          params: { select: TALK_LIST_COLUMNS, person_id: `eq.${personId}`, order: 'scheduled_at.desc', limit: 50 },
          signal,
        })
      ).data,
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: qk.growth.templates,
    queryFn: async ({ signal }) =>
      (await rest<GrowthTalkTemplate[]>('growth_talk_templates', { params: { order: 'is_default.desc,name.asc' }, signal })).data,
    staleTime: 10 * 60_000,
  });
}

export function useCoverage(orgUnitId: string | null = null, enabled = true) {
  return useQuery({
    queryKey: qk.growth.coverage(orgUnitId),
    enabled,
    queryFn: async ({ signal }) =>
      (await rest<GrowthCoverageRow[]>('rpc/growth_talk_coverage', { params: { org_unit_id: orgUnitId }, signal })).data,
    staleTime: 60_000,
  });
}

export function useGrowthStats(months: number, orgUnitId: string | null = null, enabled = true) {
  return useQuery({
    queryKey: qk.growth.stats(months, orgUnitId),
    enabled,
    queryFn: async ({ signal }) =>
      (await rest<GrowthTalkStatsPoint[]>('rpc/growth_talk_stats', { params: { months, org_unit_id: orgUnitId }, signal })).data,
    staleTime: 5 * 60_000,
  });
}

// ─── talk writes ─────────────────────────────────────────────────────────

/** Per-section write (additive — never overwrites the other party's sections). Returns the updated map. */
export async function setTalkSection(talkId: string, field: GrowthTalkTextField, sectionKey: string, body: string | null) {
  const { data } = await rest<GrowthTextMap>('rpc/set_growth_talk_section', {
    method: 'POST',
    body: { talk_id: talkId, field, section_key: sectionKey, body },
  });
  return data;
}

/** Merge a section save into the cached talk (the server returns the whole map of that field). */
export function applySectionResult(qc: QueryClient, talkId: string, field: GrowthTalkTextField, map: GrowthTextMap) {
  qc.setQueryData<GrowthTalk | null>(qk.growth.talk(talkId), (old) => (old ? { ...old, [field]: map } : old));
}

/** Invalidate everything except the open talk (whose editors manage their own state). */
function invalidateLists(qc: QueryClient, exceptTalkId?: string) {
  return qc.invalidateQueries({
    queryKey: qk.growth.all,
    predicate: (q) => !(exceptTalkId && q.queryKey[1] === 'talk' && q.queryKey[2] === exceptTalkId),
  });
}

export function usePatchTalk(talkId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: GrowthTalkPatch) => {
      await rest<unknown>('growth_talks', { method: 'PATCH', params: { id: `eq.${talkId}` }, body: patch });
    },
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: qk.growth.talk(talkId) });
      const prev = qc.getQueryData<GrowthTalk | null>(qk.growth.talk(talkId));
      if (prev) qc.setQueryData(qk.growth.talk(talkId), { ...prev, ...patch });
      return { prev };
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.growth.talk(talkId), ctx.prev);
    },
    onSettled: () => invalidateLists(qc),
  });
}

/** Completes the talk; resolves to the id of the next talk of the series (or null). */
export function useCompleteTalk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ talkId, summary }: { talkId: string; summary: string | null }) =>
      (await rest<string | null>('rpc/complete_growth_talk', { method: 'POST', body: { talk_id: talkId, summary } })).data,
    onSuccess: () => invalidateLists(qc),
  });
}

// ─── series ──────────────────────────────────────────────────────────────

export function useStartSeries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: StartGrowthSeriesArgs) =>
      (await rest<GrowthTalkSeries>('rpc/start_growth_series', { method: 'POST', body: args })).data,
    onSuccess: () => invalidateLists(qc),
  });
}

export interface SeriesPatch {
  cadence?: GrowthCadence;
  host_id?: string;
  active?: boolean;
  preferred_duration_minutes?: number;
  ends_on?: string | null;
}

export function usePatchSeries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: SeriesPatch }) => {
      await rest<unknown>('growth_talk_series', { method: 'PATCH', params: { id: `eq.${id}` }, body: patch });
      // the PATCH representation is computed before the AFTER trigger (next_talk_id would be stale) → re-read
      const { data } = await rest<GrowthTalkSeries[]>('growth_talk_series', { params: { id: `eq.${id}`, limit: 1 } });
      return data[0] ?? null;
    },
    onSuccess: () => invalidateLists(qc),
  });
}

// ─── action items ────────────────────────────────────────────────────────

export function useTalkActionItems(talkId: string) {
  return useQuery({
    queryKey: qk.growth.items(talkId),
    queryFn: async ({ signal }) =>
      (
        await rest<GrowthActionItem[]>('growth_talk_action_items', {
          params: { talk_id: `eq.${talkId}`, order: 'created_at.asc,id.asc' },
          signal,
        })
      ).data,
  });
}

/** The originals of carried-over items (for "carried over from <date>"). */
export function useCarriedSources(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: qk.growth.itemSources(sorted),
    enabled: sorted.length > 0,
    queryFn: async ({ signal }) => {
      const { data } = await rest<Array<Pick<GrowthActionItem, 'id' | 'talk_id' | 'talk_scheduled_at'>>>('growth_talk_action_items', {
        params: { select: 'id,talk_id,talk_scheduled_at', id: inList(sorted) },
        signal,
      });
      return new Map(data.map((d) => [d.id, d]));
    },
    staleTime: 5 * 60_000,
  });
}

export interface ActionItemInput {
  title: string;
  owner_id: string;
  due_date: string | null;
  details: string | null;
}

export function useActionItemMutations(talkId: string) {
  const qc = useQueryClient();
  const key = qk.growth.items(talkId);
  const settle = () => {
    void qc.invalidateQueries({ queryKey: key });
    void invalidateLists(qc, talkId);
  };
  const create = useMutation({
    mutationFn: async (input: ActionItemInput) =>
      (
        await rest<GrowthActionItem[]>('growth_talk_action_items', {
          method: 'POST',
          body: { talk_id: talkId, ...input },
          prefer: 'return=representation',
        })
      ).data,
    onSettled: settle,
  });
  const patch = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<ActionItemInput> & { status?: GrowthActionItemStatus } }) =>
      rest<unknown>('growth_talk_action_items', { method: 'PATCH', params: { id: `eq.${id}` }, body: patch }),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<GrowthActionItem[]>(key);
      if (prev) qc.setQueryData(key, prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: settle,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => rest<unknown>('growth_talk_action_items', { method: 'DELETE', params: { id: `eq.${id}` } }),
    onSettled: settle,
  });
  return { create, patch, remove };
}

/** Toggle an item from the "My open action items" list (outside a talk page). */
export function useToggleActionItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: GrowthActionItemStatus }) =>
      rest<unknown>('growth_talk_action_items', { method: 'PATCH', params: { id: `eq.${id}` }, body: { status } }),
    onSettled: () => invalidateLists(qc),
  });
}

// ─── private notes ───────────────────────────────────────────────────────

export function usePrivateNotes(talkId: string, enabled = true) {
  return useQuery({
    queryKey: qk.growth.notes(talkId),
    enabled,
    queryFn: async ({ signal }) =>
      (
        await rest<GrowthPrivateNote[]>('growth_talk_private_notes', {
          params: { talk_id: `eq.${talkId}`, order: 'created_at.asc' },
          signal,
        })
      ).data,
  });
}

export function usePrivateNoteMutations(talkId: string) {
  const qc = useQueryClient();
  const settle = () => qc.invalidateQueries({ queryKey: qk.growth.notes(talkId) });
  const create = useMutation({
    mutationFn: async (body: string) => rest<unknown>('growth_talk_private_notes', { method: 'POST', body: { talk_id: talkId, body } }),
    onSettled: settle,
  });
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: string }) =>
      rest<unknown>('growth_talk_private_notes', { method: 'PATCH', params: { id: `eq.${id}` }, body: { body } }),
    onSettled: settle,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => rest<unknown>('growth_talk_private_notes', { method: 'DELETE', params: { id: `eq.${id}` } }),
    onSettled: settle,
  });
  return { create, update, remove };
}

/** For the command palette: the person's next scheduled talk, else the latest one I can see. */
export async function findPersonTalk(personId: string): Promise<string | null> {
  const next = await rest<Array<{ id: string }>>('growth_talks', {
    params: { select: 'id', person_id: `eq.${personId}`, status: 'eq.scheduled', order: 'scheduled_at.asc', limit: 1 },
  });
  if (next.data[0]) return next.data[0].id;
  const last = await rest<Array<{ id: string }>>('growth_talks', {
    params: { select: 'id', person_id: `eq.${personId}`, order: 'scheduled_at.desc', limit: 1 },
  });
  return last.data[0]?.id ?? null;
}
