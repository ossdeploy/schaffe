import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserRole } from '@schaffe/shared';
import { ApiError, apiJson } from './client';
import { qk } from './keys';

export interface AuthConfig {
  mode: 'oidc' | 'mock';
  displayName: string;
  loginUrl?: string;
  mockUsers?: Array<{ email: string; name: string; role: UserRole | string; jobTitle?: string; description?: string }>;
}

export interface Me {
  sub: string;
  personId: string | null;
  email: string;
  name: string;
  role: UserRole | string;
  isAdmin: boolean;
  groups: string[];
  /** HR who looks at Schaffe as this person */
  impersonator?: { name: string | null; endsAt: string } | null;
}

/** An admin without a granted role: the API answers 403 to every data request. */
export const hasDataAccess = (me: Me | null | undefined): boolean => Boolean(me && me.role !== 'schaffe_admin');

export function useAuthConfig() {
  return useQuery({
    queryKey: qk.auth.config,
    queryFn: () => apiJson<AuthConfig>('/api/auth/config', { redirectOn401: false }),
    staleTime: Infinity,
    refetchOnMount: false,
  });
}

/** Current user, `null` when not signed in (401). */
export function useMe() {
  return useQuery({
    queryKey: qk.auth.me,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await apiJson<Me>('/api/me', { redirectOn401: false });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    refetchOnMount: false,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });
}

export function useMockLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => apiJson<unknown>('/api/auth/mock-login', { method: 'POST', body: { email }, redirectOn401: false }),
    onSuccess: async () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      await qc.invalidateQueries({ queryKey: qk.auth.me });
    },
  });
}

export function startOidcLogin(returnTo: string) {
  // replace: Back must not lead to /login, which would start the next sign-in.
  window.location.replace(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
}

/** The page load drops the query cache, or data of the wrong person would stay on the screen. */
export const useImpersonate = () =>
  useMutation({
    mutationFn: (personId: string) => apiJson<void>('/api/impersonation', { method: 'POST', body: { personId } }),
    onSuccess: () => window.location.assign('/people'),
  });

export const useStopImpersonation = () =>
  useMutation({
    mutationFn: (_personId: string | null) => apiJson<void>('/api/impersonation', { method: 'DELETE' }),
    onSuccess: (_, personId) => window.location.assign(personId ? `/people/${personId}` : '/people'),
  });

export function useLogout() {
  return useMutation({
    mutationFn: () => apiJson<{ redirectUrl?: string }>('/api/auth/logout', { method: 'POST', redirectOn401: false }),
    onSettled: (data) => {
      // The page load drops the query cache. Clearing it here would refetch /api/me, and its 401 would start a new sign-in.
      window.location.assign(data?.redirectUrl || '/login');
    },
  });
}
