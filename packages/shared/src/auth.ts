import { z } from 'zod';
import { kollegeRoleSchema, userRoleSchema } from './enums.js';

/**
 * Claims of the HS256 JWT PostgREST accepts (secret PGRST_JWT_SECRET).
 * `sub` is the person uuid for humans or `service:<name>` for services.
 */
export const postgrestJwtClaimsSchema = z.object({
  role: kollegeRoleSchema,
  sub: z.string(),
  email: z.string().optional(),
  name: z.string().optional(),
  groups: z.array(z.string()).default([]),
  exp: z.number().int(),
  iat: z.number().int().optional(),
});
export type PostgrestJwtClaims = z.infer<typeof postgrestJwtClaimsSchema>;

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
 * Demo login users (AUTH_MODE=mock). Every entry is a real row in `kollege.people` created by
 * `pnpm mock` (looked up by email — `lower(email) = people.email`).
 */
export const MOCK_USERS = [
  {
    email: 'ceo@nordlicht.example',
    name: 'Katharina Brandt',
    givenName: 'Katharina',
    familyName: 'Brandt',
    role: 'kollege_employee',
    jobTitle: 'Chief Executive Officer',
    orgUnitCode: 'NLG',
    description: 'CEO — top of the solid reporting tree',
  },
  {
    email: 'hr.admin@nordlicht.example',
    name: 'Lena Hoffmann',
    givenName: 'Lena',
    familyName: 'Hoffmann',
    role: 'kollege_hr',
    jobTitle: 'HR Systems Manager',
    orgUnitCode: 'PPL-HR-BP',
    description: 'HR administrator — can edit people and org units',
  },
  {
    email: 'manager@nordlicht.example',
    name: 'Jonas Becker',
    givenName: 'Jonas',
    familyName: 'Becker',
    role: 'kollege_employee',
    jobTitle: 'Engineering Team Lead, Web',
    orgUnitCode: 'ENG-APP-WEB',
    description: 'Team lead with direct reports',
  },
  {
    email: 'employee@nordlicht.example',
    name: 'Mia Schulz',
    givenName: 'Mia',
    familyName: 'Schulz',
    role: 'kollege_employee',
    jobTitle: 'Senior Frontend Engineer',
    orgUnitCode: 'ENG-APP-WEB',
    description: 'Individual contributor, member of the Frontend Guild and Project Aurora',
  },
] as const satisfies readonly MockUser[];
