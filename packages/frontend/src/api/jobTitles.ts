import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CareerLevel, JobTitle } from '@schaffe/shared';
import { splitTitle } from '@/lib/career-ladder';
import { rest, restAll } from './client';
import { qk } from './keys';

export interface JobTitleRow {
  name: string;
  description: string | null;
  /** current people with this title */
  people: number;
}

/** Every title that somebody has or that is described. */
export const useJobTitles = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: qk.jobTitles,
    queryFn: async ({ signal }) => {
      const [people, described] = await Promise.all([
        restAll<{ job_title: string }>('people', { select: 'job_title', job_title: 'not.is.null', status: 'in.(preboarding,active,leaving)', order: 'id' }, signal),
        restAll<JobTitle>('job_titles', { order: 'name' }, signal),
      ]);
      const rows = new Map<string, JobTitleRow>(described.map((t) => [t.name, { ...t, people: 0 }]));
      for (const { job_title: name } of people) {
        const row = rows.get(name) ?? { name, description: null, people: 0 };
        rows.set(name, { ...row, people: row.people + 1 });
      }
      return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
  });

/** Lowest first; '' is the plain title. */
export const useCareerLevels = () =>
  useQuery({
    queryKey: qk.careerLevels,
    queryFn: async ({ signal }) => (await rest<CareerLevel[]>('career_levels', { params: { order: 'sort_order' }, signal })).data.map((l) => l.name),
  });

export function useSaveCareerLevels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (names: string[]) => rest('rpc/set_career_levels', { method: 'POST', body: { names } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.careerLevels }),
  });
}

/** What the job entails, then what the level adds to it. */
export function useJobTitleDescription(title: string | null) {
  const levels = useCareerLevels();
  const titles = useJobTitles(title !== null);
  if (!title || !levels.data || !titles.data) return null;
  const text = (name: string) => titles.data.find((t) => t.name === name)?.description;
  return [...new Set([text(splitTitle(title, levels.data).job), text(title)])].filter(Boolean).join('\n\n') || null;
}

/** An empty description removes the entry. */
export function useSaveJobTitle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (titles: JobTitle[]) => {
      const set = titles.filter((t) => t.description).map(({ name, description }) => ({ name, description }));
      const cleared = titles.filter((t) => !t.description);
      if (set.length) await rest('job_titles', { method: 'POST', params: { on_conflict: 'name' }, body: set, prefer: 'resolution=merge-duplicates' });
      for (const { name } of cleared) await rest('job_titles', { method: 'DELETE', params: { name: `eq.${name}` } });
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: qk.jobTitles }), qc.invalidateQueries({ queryKey: qk.whoDoesWhat })]),
  });
}
