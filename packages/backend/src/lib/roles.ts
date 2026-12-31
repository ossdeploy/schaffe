import type { RoleGrant, UserRole } from '@schaffe/shared';
import type { Env } from '../env.js';

/**
 * Reads the groups claim. Supports a dotted path (e.g. `realm_access.roles`), arrays and a single string.
 * Keycloak's group membership mapper emits `["schaffe-hr"]` (full_path=false) or `["/schaffe-hr"]` (full_path=true).
 */
export function extractGroups(claims: Record<string, unknown> | undefined, claimName: string): string[] {
  if (!claims) return [];
  let value: unknown = claimName in claims ? claims[claimName] : undefined;
  if (value === undefined && claimName.includes('.')) {
    value = claimName.split('.').reduce<unknown>((acc, key) => {
      return acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined;
    }, claims);
  }
  if (typeof value === 'string') return value ? [value] : [];
  if (Array.isArray(value)) return value.filter((g): g is string => typeof g === 'string' && g.length > 0);
  return [];
}

const normalizeGroup = (group: string): string => group.trim().replace(/^\/+/, '');
const inAny = (groups: readonly string[], wanted: string): boolean => {
  const names = wanted.split(',').map(normalizeGroup).filter(Boolean);
  return groups.some((g) => names.includes(normalizeGroup(g)));
};

/** Group settings; each value is one group or a comma separated list, with or without Keycloak's leading `/`. */
export type GroupEnv = Pick<Env, 'OIDC_GROUP_HR' | 'OIDC_GROUPS_ADMIN' | 'OIDC_GROUPS_ALLOWED'>;

/** May manage role grants. */
export const isAdmin = (groups: readonly string[], env: GroupEnv): boolean => inAny(groups, env.OIDC_GROUPS_ADMIN);

/** Everyone may sign in unless OIDC_GROUPS_ALLOWED is set; admins and HR always may. */
export const maySignIn = (groups: readonly string[], env: GroupEnv): boolean =>
  !env.OIDC_GROUPS_ALLOWED || inAny(groups, env.OIDC_GROUPS_ALLOWED) || isAdmin(groups, env) || inAny(groups, env.OIDC_GROUP_HR);

/** Admins start as HR; a grant can take that from them (effectiveRole). */
export function roleFromGroups(groups: readonly string[], env: GroupEnv): UserRole {
  return inAny(groups, env.OIDC_GROUP_HR) || isAdmin(groups, env) ? 'schaffe_hr' : 'schaffe_employee';
}

/** A grant replaces the group role, but only admins can be lowered by one. A grant to oneself ends with the admin right, or a removed admin would keep HR. */
export function effectiveRole(base: UserRole, admin: boolean, grant: RoleGrant | null): UserRole {
  if (!grant || (base === 'schaffe_hr' && !admin)) return base;
  if (grant.email.toLowerCase() === grant.grantedBy.toLowerCase() && !admin) return base;
  return grant.role;
}
