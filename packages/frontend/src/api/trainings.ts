/** Trainings: PostgREST hooks (the database decides who sees whom), upload and start through the backend (docs/00_implementation_plan.md §18). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Training, TrainingAssignment, TrainingAssignmentWrite, TrainingComplianceRow, TrainingRecord, TrainingStatus, TrainingTrendPoint, TrainingWrite } from '@schaffe/shared';
import { useMe } from './auth';
import { apiFetch, apiJson, inList, rest, restAll, type RestParam } from './client';
import { qk } from './keys';
import { fetchDescendants } from './orgUnits';
import { usePerson } from './people';

/** HR sees everybody; line managers everybody below them; others only themselves. */
export function useTrainingRights() {
  const me = useMe().data;
  const isHr = me?.role === 'schaffe_hr';
  const person = usePerson(me?.personId ?? '');
  return { personId: me?.personId ?? null, isHr, hasDashboard: isHr || (person.data?.direct_report_count ?? 0) > 0, isPending: !isHr && Boolean(me?.personId) && person.isPending };
}

export function useMyTrainings(personId: string | null) {
  return useQuery({
    queryKey: qk.trainings.mine(personId ?? ''),
    queryFn: ({ signal }) => restAll<TrainingRecord>('training_records', { person_id: `eq.${personId}`, order: 'completed_on.desc.nullsfirst,due_on,training_title,id' }, signal),
    enabled: Boolean(personId),
    refetchOnMount: 'always', // just back from a course
  });
}

export const useTrainings = (enabled = true) =>
  useQuery({ queryKey: qk.trainings.list, queryFn: ({ signal }) => restAll<Training>('trainings', { order: 'title,id' }, signal), enabled });

export const useTraining = (id: string) =>
  useQuery({
    queryKey: qk.trainings.detail(id),
    queryFn: async ({ signal }) => (await rest<Training[]>('trainings', { params: { id: `eq.${id}` }, signal })).data[0] ?? null,
  });

export const useTrainingAssignments = () =>
  useQuery({ queryKey: qk.trainings.assignments, queryFn: ({ signal }) => restAll<TrainingAssignment>('training_assignments', { order: 'due_on.desc,id' }, signal) });

export const useTrainingCompliance = (unit: string | undefined) =>
  useQuery({
    queryKey: qk.trainings.compliance(unit),
    queryFn: async ({ signal }) => (await rest<TrainingComplianceRow[]>('rpc/training_compliance', { params: { org_unit_id: unit }, signal })).data,
  });

export const useTrainingTrend = (weeks: number, unit: string | undefined, training: string | undefined) =>
  useQuery({
    queryKey: qk.trainings.trend(weeks, unit, training),
    queryFn: async ({ signal }) => (await rest<TrainingTrendPoint[]>('rpc/training_trend', { params: { weeks, org_unit_id: unit, training_id: training }, signal })).data,
  });

export interface TrainingRecordFilter {
  status?: TrainingStatus;
  training?: string;
  unit?: string;
  q?: string;
  /** the caller, unless HR: the dashboard is about their reports */
  except?: string;
}
async function recordParams(f: TrainingRecordFilter): Promise<Record<string, RestParam>> {
  return {
    status: f.status && `eq.${f.status}`,
    training_id: f.training && `eq.${f.training}`,
    primary_org_unit_id: f.unit && inList((await fetchDescendants(f.unit)).map((u) => u.id)),
    person_name: f.q && `ilike.*${f.q}*`,
    person_id: f.except && `neq.${f.except}`,
    order: 'due_on,person_name,training_title,id',
  };
}

export const TRAINING_PAGE = 25;
export function useTrainingRecords(f: TrainingRecordFilter, page: number) {
  return useQuery({
    queryKey: qk.trainings.records(f, page),
    queryFn: async ({ signal }) => rest<TrainingRecord[]>('training_records', { params: { ...(await recordParams(f)), limit: TRAINING_PAGE, offset: (page - 1) * TRAINING_PAGE }, count: true, signal }),
    placeholderData: (prev) => prev,
  });
}
export const useExportTrainingRecords = () => useMutation({ mutationFn: async (f: TrainingRecordFilter) => restAll<TrainingRecord>('training_records', await recordParams(f)) });

function useTrainingMutation<A, R>(mutationFn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => qc.invalidateQueries({ queryKey: qk.trainings.all }) });
}

/** Creates or changes a training, and uploads the course if a file is given. Returns the id, also when only the upload failed. */
export const useSaveTraining = () =>
  useTrainingMutation(async ({ id, values, file }: { id?: string; values: TrainingWrite; file?: File }) => {
    const { data } = await rest<Training[]>('trainings', { method: id ? 'PATCH' : 'POST', params: id ? { id: `eq.${id}` } : undefined, body: values, prefer: 'return=representation' });
    const saved = data[0]!.id;
    let uploadError: Error | null = null;
    if (file) {
      try {
        // some systems name the type of a zip differently
        await apiFetch(`/api/trainings/${saved}/package?name=${encodeURIComponent(file.name)}`, { method: 'PUT', body: new Blob([file], { type: 'application/zip' }) });
      } catch (e) {
        uploadError = e as Error;
      }
    }
    return { id: saved, uploadError };
  });
export const useDeleteTraining = () => useTrainingMutation((id: string) => rest('trainings', { method: 'DELETE', params: { id: `eq.${id}` } }));

export const useSaveAssignment = () =>
  useTrainingMutation(({ id, values }: { id?: string; values: Partial<TrainingAssignmentWrite> }) =>
    rest('training_assignments', { method: id ? 'PATCH' : 'POST', params: id ? { id: `eq.${id}` } : undefined, body: values }),
  );
export const useDeleteAssignment = () => useTrainingMutation((id: string) => rest('training_assignments', { method: 'DELETE', params: { id: `eq.${id}` } }));

/** Starting has a side effect (an attempt), so it is not repeated in the background. */
export const useLaunchTraining = (id: string) =>
  useQuery({
    queryKey: qk.trainings.launch(id),
    queryFn: () => apiJson<{ url: string }>(`/api/trainings/${id}/launch`, { method: 'POST' }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
