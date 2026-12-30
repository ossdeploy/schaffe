import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiJson } from './client';
import { qk } from './keys';

const URL = '/api/access-tokens';

export interface AccessToken {
  id: string;
  kind: 'personal' | 'cli' | 'mcp';
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
}

/** A program that waits for a click on /connect. */
export interface AuthRequest {
  kind: 'cli' | 'mcp';
  name: string;
  goesTo: string | null;
}

export const useAccessTokens = () => useQuery({ queryKey: qk.accessTokens, queryFn: () => apiJson<AccessToken[]>(URL) });

export function useCreateAccessToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; days: number }) => apiJson<AccessToken & { token: string }>(URL, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.accessTokens }),
  });
}

export function useRevokeAccessToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiJson<void>(`${URL}/${id}`, { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.accessTokens }),
  });
}

const requestUrl = (code: string) => `/api/oauth/requests/${encodeURIComponent(code)}`;

export const useAuthRequest = (code: string) =>
  useQuery({ queryKey: qk.authRequest(code), enabled: Boolean(code), retry: false, refetchOnWindowFocus: false, queryFn: () => apiJson<AuthRequest>(requestUrl(code)) });

export const useDecideAuthRequest = (code: string) =>
  useMutation({ mutationFn: (allow: boolean) => apiJson<{ redirectUrl: string | null }>(requestUrl(code), { method: 'POST', body: { allow } }) });
