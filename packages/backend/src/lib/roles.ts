import type { UserRole } from '@kollege/shared';

/**
 * Reads the groups claim. Supports a dotted path (e.g. `realm_access.roles`), arrays and a single string.
 * Keycloak's group membership mapper emits `["kollege-hr"]` (full_path=false) or `["/kollege-hr"]` (full_path=true).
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

const normalizeGroup = (group: string): string => group.replace(/^\/+/, '');

/** `kollege_hr` if the user is in the HR group (with or without Keycloak's leading `/`), else `kollege_employee`. */
export function roleFromGroups(groups: readonly string[], hrGroup: string): UserRole {
  const wanted = normalizeGroup(hrGroup);
  if (!wanted) return 'kollege_employee';
  return groups.some((g) => normalizeGroup(g) === wanted) ? 'kollege_hr' : 'kollege_employee';
}
