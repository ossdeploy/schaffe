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
  'growth_talk_templates',
  'growth_talk_series',
  'growth_talks',
  'growth_talk_action_items',
  'growth_talk_private_notes',
] as const;
export const auditedTableSchema = z.enum(AUDITED_TABLES);
export type AuditedTable = z.infer<typeof auditedTableSchema>;

// ─── growth talks (milestone 2) ────────────────────────────────────────

/** Postgres enum `kollege.growth_cadence`. */
export const GROWTH_CADENCES = ['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'] as const;
export const growthCadenceSchema = z.enum(GROWTH_CADENCES);
export type GrowthCadence = z.infer<typeof growthCadenceSchema>;

/** Postgres enum `kollege.growth_talk_status`. Overdue (scheduled > 14 days ago) is computed, not stored. */
export const GROWTH_TALK_STATUSES = ['scheduled', 'completed', 'cancelled', 'missed'] as const;
export const growthTalkStatusSchema = z.enum(GROWTH_TALK_STATUSES);
export type GrowthTalkStatus = z.infer<typeof growthTalkStatusSchema>;

/** Postgres enum `kollege.growth_action_item_status`. */
export const GROWTH_ACTION_ITEM_STATUSES = ['open', 'done', 'dropped'] as const;
export const growthActionItemStatusSchema = z.enum(GROWTH_ACTION_ITEM_STATUSES);
export type GrowthActionItemStatus = z.infer<typeof growthActionItemStatusSchema>;

/** Who writes a template section: `person` → person_prep, `host` → host_prep, `shared` → shared_notes. */
export const GROWTH_SECTION_OWNERS = ['person', 'host', 'shared'] as const;
export const growthSectionOwnerSchema = z.enum(GROWTH_SECTION_OWNERS);
export type GrowthSectionOwner = z.infer<typeof growthSectionOwnerSchema>;

/** `api.growth_talks.my_relation`: the caller's relation to the talk (null never appears — RLS hides the row). */
export const GROWTH_TALK_RELATIONS = ['person', 'host', 'manager', 'hr'] as const;
export const growthTalkRelationSchema = z.enum(GROWTH_TALK_RELATIONS);
export type GrowthTalkRelation = z.infer<typeof growthTalkRelationSchema>;

/** Text fields of a talk that `api.set_growth_talk_section` can write (section key → text maps). */
export const GROWTH_TALK_TEXT_FIELDS = ['person_prep', 'host_prep', 'shared_notes'] as const;
export const growthTalkTextFieldSchema = z.enum(GROWTH_TALK_TEXT_FIELDS);
export type GrowthTalkTextField = z.infer<typeof growthTalkTextFieldSchema>;
