import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { SearchResult } from '@kollege/shared';
import { rest } from './client';
import { qk } from './keys';

export function useSearch(q: string, maxResults = 16) {
  const term = q.trim();
  return useQuery({
    queryKey: qk.search(term),
    enabled: term.length > 0,
    queryFn: async ({ signal }) => (await rest<SearchResult[]>('rpc/search', { params: { q: term, max_results: maxResults }, signal })).data,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
