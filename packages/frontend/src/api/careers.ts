/** The public career page: works without signing in. */
import { useQuery } from '@tanstack/react-query';
import type { CareerJob } from '@schaffe/shared';
import { ApiError, apiJson } from './client';
import { qk } from './keys';

/** `null` = not found or switched off; never sends anyone to the sign-in. */
const load = async <T,>(path: string, signal: AbortSignal): Promise<T | null> => {
  try {
    return await apiJson<T>(path, { signal, redirectOn401: false });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
};

export const useCareers = () =>
  useQuery({ queryKey: qk.careers.list, queryFn: ({ signal }) => load<{ company: string; jobs: CareerJob[] }>('/api/careers', signal) });

export const useCareerJob = (id: string) =>
  useQuery({ queryKey: qk.careers.detail(id), queryFn: ({ signal }) => load<{ company: string; job: CareerJob }>(`/api/careers/${encodeURIComponent(id)}`, signal) });
