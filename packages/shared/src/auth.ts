import { z } from 'zod';
import { grantableRoleSchema, schaffeRoleSchema, userRoleSchema } from './enums.js';

/**
 * Claims of the HS256 JWT PostgREST accepts (secret PGRST_JWT_SECRET).
 * `sub` is the person uuid for humans or `service:<name>` for services.
 */
export const postgrestJwtClaimsSchema = z.object({
  role: schaffeRoleSchema,
  sub: z.string(),
  email: z.string().optional(),
  name: z.string().optional(),
  groups: z.array(z.string()).default([]),
  /** HR who looks at Schaffe as `sub` (RFC 8693) */
  act: z.object({ sub: z.string() }).optional(),
  exp: z.number().int(),
  iat: z.number().int().optional(),
});
export type PostgrestJwtClaims = z.infer<typeof postgrestJwtClaimsSchema>;

/** A role an admin granted to an e-mail address (`/api/admin/role-grants`). */
export const roleGrantSchema = z.object({
  email: z.string(),
  role: grantableRoleSchema,
  grantedBy: z.string(),
  updatedAt: z.string(),
});
export type RoleGrant = z.infer<typeof roleGrantSchema>;

export const mockUserSchema = z.object({
  email: z.string(),
  name: z.string(),
  givenName: z.string(),
  familyName: z.string(),
  role: userRoleSchema,
  jobTitle: z.string(),
  /** org unit code of the primary membership created by the mock seed */
  orgUnitCode: z.string(),
  description: z.string(),
});
export type MockUser = z.infer<typeof mockUserSchema>;

/**
 * Demo login users (AUTH_MODE=mock). Every entry is a real row in `schaffe.people` created by
 * `pnpm mock` (looked up by email — `lower(email) = people.email`).
 */
export const MOCK_USERS = [
  {
    email: 'ceo@blackforest-sensors.example',
    name: 'Katharina Brandt',
    givenName: 'Katharina',
    familyName: 'Brandt',
    role: 'schaffe_employee',
    jobTitle: 'Chief Executive Officer',
    orgUnitCode: 'BFS',
    description: 'CEO — top of the solid reporting tree',
  },
  {
    email: 'hr.admin@blackforest-sensors.example',
    name: 'Lena Hoffmann',
    givenName: 'Lena',
    familyName: 'Hoffmann',
    role: 'schaffe_hr',
    jobTitle: 'HR Manager',
    orgUnitCode: 'FIN-PPL',
    description: 'HR administrator — can edit people and org units',
  },
  {
    email: 'manager@blackforest-sensors.example',
    name: 'Jonas Becker',
    givenName: 'Jonas',
    familyName: 'Becker',
    role: 'schaffe_employee',
    jobTitle: 'Team Lead',
    orgUnitCode: 'ENG-SW',
    description: 'Team lead with direct reports',
  },
  {
    email: 'employee@blackforest-sensors.example',
    name: 'Mia Schulz',
    givenName: 'Mia',
    familyName: 'Schulz',
    role: 'schaffe_employee',
    jobTitle: 'Senior Frontend Engineer',
    orgUnitCode: 'ENG-SW',
    description: 'Individual contributor, member of the Robot Safety Guild and Project Atlas',
  },
] as const satisfies readonly MockUser[];
