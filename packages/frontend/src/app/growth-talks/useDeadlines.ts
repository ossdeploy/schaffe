import { useMemo } from 'react';
import { useGrowthDeadlines, useMyActionItems, useTemplates } from '@/api/growth';
import { growthDeadlines } from '@/lib/growth-deadlines';

/** What I have to do for growth talks, and what I have done, by day. */
export function useDeadlines(personId: string | null) {
  const talks = useGrowthDeadlines(personId);
  const items = useMyActionItems(personId);
  const templates = useTemplates();
  const deadlines = useMemo(
    () => (personId && talks.data && items.data && templates.data ? growthDeadlines(talks.data, items.data, templates.data, personId) : []),
    [personId, talks.data, items.data, templates.data],
  );
  const queries = [talks, items, templates];
  return {
    deadlines,
    error: queries.find((q) => q.isError)?.error,
    isPending: queries.some((q) => q.isPending),
    refetch: () => void Promise.all(queries.filter((q) => q.isError).map((q) => q.refetch())),
  };
}
