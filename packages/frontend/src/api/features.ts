import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Feature, FeatureKey } from '@schaffe/shared';
import { hasDataAccess, useMe } from './auth';
import { rest } from './client';
import { qk } from './keys';

/** Is this feature switched on? `undefined` while loading; if the list cannot be loaded, all but the career page (off at first) count as on, as this is no access control. */
export function useFeatures(): (key: FeatureKey) => boolean | undefined {
  const { data: me } = useMe();
  const { data, isLoading } = useQuery({
    queryKey: qk.features,
    enabled: hasDataAccess(me),
    staleTime: 60_000,
    queryFn: async ({ signal }) => (await rest<Feature[]>('features', { signal })).data,
  });
  return (key) => (isLoading ? undefined : (data?.find((f) => f.key === key)?.enabled ?? key !== 'careers'));
}

export function useSetFeature() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, enabled }: Feature) => rest('features', { method: 'PATCH', params: { key: `eq.${key}` }, body: { enabled } }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.features }),
  });
}
