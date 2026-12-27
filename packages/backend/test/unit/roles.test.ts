import { describe, expect, it } from 'vitest';
import { effectiveRole, extractGroups, isAdmin, maySignIn, roleFromGroups, type GroupEnv } from '../../src/lib/roles.js';

const ENV: GroupEnv = { OIDC_GROUP_HR: 'schaffe-hr', OIDC_GROUPS_ADMIN: 'tenant_owner, tenant_contributor', OIDC_GROUP_MEMBER: 'tenant_member', OIDC_GROUPS_ALLOWED: undefined };

describe('roleFromGroups', () => {
  it('maps the HR group to schaffe_hr, with or without the leading slash on either side', () => {
    expect(roleFromGroups(['other', 'schaffe-hr'], ENV)).toBe('schaffe_hr');
    expect(roleFromGroups(['/schaffe-hr'], ENV)).toBe('schaffe_hr');
    expect(roleFromGroups(['schaffe-hr'], { ...ENV, OIDC_GROUP_HR: '/schaffe-hr' })).toBe('schaffe_hr');
  });

  it('defaults to schaffe_employee', () => {
    for (const groups of [[], ['tenant_member'], ['schaffe-hr-readonly', 'SCHAFFE-HR-x'], ['/parent/schaffe-hr'], ['/parent/tenant_owner']]) {
      expect(roleFromGroups(groups, ENV)).toBe('schaffe_employee');
      expect(isAdmin(groups, ENV)).toBe(false);
    }
    expect(roleFromGroups(['schaffe-hr'], { ...ENV, OIDC_GROUP_HR: '' })).toBe('schaffe_employee');
  });

  it('owners and contributors are admins without data access, unless they are members too', () => {
    for (const group of ['tenant_owner', '/tenant_contributor']) {
      expect(isAdmin([group], ENV)).toBe(true);
      expect(roleFromGroups([group], ENV)).toBe('schaffe_admin');
      expect(roleFromGroups([group, 'tenant_member'], ENV)).toBe('schaffe_employee');
    }
  });
});

describe('effectiveRole', () => {
  const grant = (role: 'schaffe_employee' | 'schaffe_hr', grantedBy = 'admin@x.example') => ({ email: 'a@x.example', role, grantedBy, updatedAt: '' });

  it('applies grants, never below the HR group', () => {
    expect(effectiveRole('schaffe_admin', true, null)).toBe('schaffe_admin');
    expect(effectiveRole('schaffe_admin', true, grant('schaffe_employee'))).toBe('schaffe_employee');
    expect(effectiveRole('schaffe_employee', false, grant('schaffe_hr'))).toBe('schaffe_hr');
    expect(effectiveRole('schaffe_hr', false, grant('schaffe_employee'))).toBe('schaffe_hr');
  });

  it('a grant to oneself only counts while admin', () => {
    expect(effectiveRole('schaffe_admin', true, grant('schaffe_hr', 'A@x.example'))).toBe('schaffe_hr');
    expect(effectiveRole('schaffe_employee', false, grant('schaffe_hr', 'A@x.example'))).toBe('schaffe_employee');
  });
});

describe('maySignIn', () => {
  it('everyone by default; with a list only those groups, admins and HR', () => {
    expect(maySignIn([], ENV)).toBe(true);
    const env = { ...ENV, OIDC_GROUPS_ALLOWED: 'staff' };
    expect(maySignIn(['/staff'], env)).toBe(true);
    expect(maySignIn(['tenant_owner'], env)).toBe(true);
    expect(maySignIn(['schaffe-hr'], env)).toBe(true);
    expect(maySignIn(['tenant_member'], env)).toBe(false);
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
