import { z } from 'zod';

/** Postgres enum `kollege.worker_type`. */
export const WORKER_TYPES = ['employee', 'contractor', 'intern', 'working_student'] as const;
export const workerTypeSchema = z.enum(WORKER_TYPES);
export type WorkerType = z.infer<typeof workerTypeSchema>;

/** Postgres enum `kollege.org_unit_kind`. */
export const ORG_UNIT_KINDS = ['company', 'division', 'department', 'team', 'chapter', 'guild', 'project'] as const;
export const orgUnitKindSchema = z.enum(ORG_UNIT_KINDS);
export type OrgUnitKind = z.infer<typeof orgUnitKindSchema>;

/** Postgres enum `kollege.org_edge_type`. At most one `primary` parent per child. */
export const ORG_EDGE_TYPES = ['primary', 'secondary'] as const;
export const orgEdgeTypeSchema = z.enum(ORG_EDGE_TYPES);
export type OrgEdgeType = z.infer<typeof orgEdgeTypeSchema>;

/** Postgres enum `kollege.membership_role`. */
export const MEMBERSHIP_ROLES = ['member', 'lead', 'deputy'] as const;
export const membershipRoleSchema = z.enum(MEMBERSHIP_ROLES);
export type MembershipRole = z.infer<typeof membershipRoleSchema>;

/** Postgres enum `kollege.reporting_line_type`. */
export const LINE_TYPES = ['solid', 'dotted'] as const;
export const lineTypeSchema = z.enum(LINE_TYPES);
export type LineType = z.infer<typeof lineTypeSchema>;

/** Postgres enum `kollege.attribute_value_type`. */
export const ATTRIBUTE_VALUE_TYPES = ['text', 'number', 'date', 'boolean', 'enum'] as const;
export const attributeValueTypeSchema = z.enum(ATTRIBUTE_VALUE_TYPES);
export type AttributeValueType = z.infer<typeof attributeValueTypeSchema>;

/**
 * Postgres enum `kollege.person_status` — computed in `api.people` relative to `current_date`:
 * `preboarding` (start_date > today) | `leaving` (end_date in [today, today+90]) | `left` (end_date < today) | `active`.
 */
export const PERSON_STATUSES = ['preboarding', 'active', 'leaving', 'left'] as const;
export const personStatusSchema = z.enum(PERSON_STATUSES);
export type PersonStatus = z.infer<typeof personStatusSchema>;

export const CHANGE_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE'] as const;
export const changeOperationSchema = z.enum(CHANGE_OPERATIONS);
export type ChangeOperation = z.infer<typeof changeOperationSchema>;

export const SEARCH_RESULT_KINDS = ['person', 'org_unit'] as const;
export const searchResultKindSchema = z.enum(SEARCH_RESULT_KINDS);
export type SearchResultKind = z.infer<typeof searchResultKindSchema>;

/** Database roles PostgREST switches to (JWT claim `role`). */
export const KOLLEGE_ROLES = ['kollege_anon', 'kollege_employee', 'kollege_hr', 'kollege_service'] as const;
export const kollegeRoleSchema = z.enum(KOLLEGE_ROLES);
export type KollegeRole = z.infer<typeof kollegeRoleSchema>;

/** Roles a human user can have (mapped from the OIDC groups claim or the mock user list). */
export const USER_ROLES = ['kollege_employee', 'kollege_hr'] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

/** `tables` an `audit.change_log` row can refer to (`table_name`, without schema). */
export const AUDITED_TABLES = [
  'people',
  'org_units',
  'org_unit_edges',
  'memberships',
  'reporting_lines',
  'attribute_definitions',
  'person_attributes',
] as const;
export const auditedTableSchema = z.enum(AUDITED_TABLES);
export type AuditedTable = z.infer<typeof auditedTableSchema>;
