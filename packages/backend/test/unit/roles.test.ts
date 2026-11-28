import { describe, expect, it } from 'vitest';
import { extractGroups, roleFromGroups } from '../../src/lib/roles.js';

describe('roleFromGroups', () => {
  it('maps the HR group to schaffe_hr', () => {
    expect(roleFromGroups(['schaffe-hr'], 'schaffe-hr')).toBe('schaffe_hr');
    expect(roleFromGroups(['other', 'schaffe-hr'], 'schaffe-hr')).toBe('schaffe_hr');
  });

  it('accepts Keycloak full-path groups (leading slash) on either side', () => {
    expect(roleFromGroups(['/schaffe-hr'], 'schaffe-hr')).toBe('schaffe_hr');
    expect(roleFromGroups(['schaffe-hr'], '/schaffe-hr')).toBe('schaffe_hr');
  });

  it('defaults to schaffe_employee', () => {
    expect(roleFromGroups([], 'schaffe-hr')).toBe('schaffe_employee');
    expect(roleFromGroups(['schaffe-hr-readonly', 'SCHAFFE-HR-x'], 'schaffe-hr')).toBe('schaffe_employee');
    expect(roleFromGroups(['/parent/schaffe-hr'], 'schaffe-hr')).toBe('schaffe_employee');
    expect(roleFromGroups(['schaffe-hr'], '')).toBe('schaffe_employee');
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
