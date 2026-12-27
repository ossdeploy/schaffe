import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GrantableRole, RoleGrant } from '@schaffe/shared';
import { apiJson } from './client';
import { qk } from './keys';

const URL = '/api/admin/role-grants';

export const useRoleGrants = (enabled: boolean) => useQuery({ queryKey: qk.roleGrants, queryFn: () => apiJson<RoleGrant[]>(URL), enabled });

/** `role: null` revokes. The caller's own role may change, so everything is refetched. */
export function useSetRoleGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ email, role }: { email: string; role: GrantableRole | null }) =>
      apiJson<void>(`${URL}/${encodeURIComponent(email)}`, role ? { method: 'PUT', body: { role } } : { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries(),
  });
}
