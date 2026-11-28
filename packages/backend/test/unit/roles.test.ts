import { describe, expect, it } from 'vitest';
import { extractGroups, roleFromGroups } from '../../src/lib/roles.js';

describe('roleFromGroups', () => {
  it('maps the HR group to kollege_hr', () => {
    expect(roleFromGroups(['kollege-hr'], 'kollege-hr')).toBe('kollege_hr');
    expect(roleFromGroups(['other', 'kollege-hr'], 'kollege-hr')).toBe('kollege_hr');
  });

  it('accepts Keycloak full-path groups (leading slash) on either side', () => {
    expect(roleFromGroups(['/kollege-hr'], 'kollege-hr')).toBe('kollege_hr');
    expect(roleFromGroups(['kollege-hr'], '/kollege-hr')).toBe('kollege_hr');
  });

  it('defaults to kollege_employee', () => {
    expect(roleFromGroups([], 'kollege-hr')).toBe('kollege_employee');
    expect(roleFromGroups(['kollege-hr-readonly', 'KOLLEGE-HR-x'], 'kollege-hr')).toBe('kollege_employee');
    expect(roleFromGroups(['/parent/kollege-hr'], 'kollege-hr')).toBe('kollege_employee');
    expect(roleFromGroups(['kollege-hr'], '')).toBe('kollege_employee');
  });
});

describe('extractGroups', () => {
  it('reads arrays, strings and dotted paths', () => {
    expect(extractGroups({ groups: ['a', 'b', 3] }, 'groups')).toEqual(['a', 'b']);
    expect(extractGroups({ groups: 'a' }, 'groups')).toEqual(['a']);
    expect(extractGroups({ realm_access: { roles: ['x'] } }, 'realm_access.roles')).toEqual(['x']);
    expect(extractGroups({}, 'groups')).toEqual([]);
    expect(extractGroups(undefined, 'groups')).toEqual([]);
    expect(extractGroups({ groups: { a: 1 } }, 'groups')).toEqual([]);
  });
});
