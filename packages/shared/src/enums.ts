import { z } from 'zod';

/** Postgres enum `schaffe.worker_type`. */
export const WORKER_TYPES = ['employee', 'contractor', 'intern', 'working_student'] as const;
export const workerTypeSchema = z.enum(WORKER_TYPES);
export type WorkerType = z.infer<typeof workerTypeSchema>;

/** Postgres enum `schaffe.org_unit_kind`. */
export const ORG_UNIT_KINDS = ['company', 'division', 'department', 'team', 'chapter', 'guild', 'project'] as const;
export const orgUnitKindSchema = z.enum(ORG_UNIT_KINDS);
export type OrgUnitKind = z.infer<typeof orgUnitKindSchema>;

/** Postgres enum `schaffe.org_edge_type`. At most one `primary` parent per child. */
export const ORG_EDGE_TYPES = ['primary', 'secondary'] as const;
export const orgEdgeTypeSchema = z.enum(ORG_EDGE_TYPES);
export type OrgEdgeType = z.infer<typeof orgEdgeTypeSchema>;

/** Postgres enum `schaffe.membership_role`. */
export const MEMBERSHIP_ROLES = ['member', 'lead', 'deputy'] as const;
export const membershipRoleSchema = z.enum(MEMBERSHIP_ROLES);
export type MembershipRole = z.infer<typeof membershipRoleSchema>;

/** Postgres enum `schaffe.reporting_line_type`. */
export const LINE_TYPES = ['solid', 'dotted'] as const;
export const lineTypeSchema = z.enum(LINE_TYPES);
export type LineType = z.infer<typeof lineTypeSchema>;

/** Postgres enum `schaffe.attribute_value_type`. */
export const ATTRIBUTE_VALUE_TYPES = ['text', 'number', 'date', 'boolean', 'enum'] as const;
export const attributeValueTypeSchema = z.enum(ATTRIBUTE_VALUE_TYPES);
export type AttributeValueType = z.infer<typeof attributeValueTypeSchema>;

/**
 * Postgres enum `schaffe.person_status` — computed in `api.people` relative to `current_date`:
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
export const SCHAFFE_ROLES = ['schaffe_anon', 'schaffe_employee', 'schaffe_hr', 'schaffe_admin', 'schaffe_service'] as const;
export const schaffeRoleSchema = z.enum(SCHAFFE_ROLES);
export type SchaffeRole = z.infer<typeof schaffeRoleSchema>;

/** Roles an admin can grant in the app (`app_private.role_grants`). */
export const GRANTABLE_ROLES = ['schaffe_employee', 'schaffe_hr'] as const;
export const grantableRoleSchema = z.enum(GRANTABLE_ROLES);
export type GrantableRole = z.infer<typeof grantableRoleSchema>;

/**
 * Roles a human user can have (OIDC groups claim or mock user list, plus role grants).
 * `schaffe_admin` has no data access: an admin without a grant.
 */
export const USER_ROLES = [...GRANTABLE_ROLES, 'schaffe_admin'] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;

/** Parts of the app HR can switch off; people and org units are always on. */
export const FEATURES = ['growth_talks', 'okrs', 'goals', 'trainings', 'positions', 'job_titles'] as const;
export const featureKeySchema = z.enum(FEATURES);
export type FeatureKey = z.infer<typeof featureKeySchema>;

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
  'okrs',
  'okr_key_results',
  'okr_shares',
  // OKRs in entries from before the tables were renamed
  'goals',
  'goal_key_results',
  'goal_shares',
  'bonus_goals',
  'bonus_goal_limits',
  'positions',
  'role_grants',
  'retention_periods',
  'retention_runs',
  'erasure_requests',
  'features',
  'workplaces',
  'job_titles',
  'career_levels',
  'trainings',
  'training_assignments',
  'training_records',
  'training_attempts',
] as const;
export const auditedTableSchema = z.enum(AUDITED_TABLES);
export type AuditedTable = z.infer<typeof auditedTableSchema>;

// ─── growth talks (milestone 2) ────────────────────────────────────────

/** Postgres enum `schaffe.growth_cadence`. */
export const GROWTH_CADENCES = ['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'] as const;
export const growthCadenceSchema = z.enum(GROWTH_CADENCES);
export type GrowthCadence = z.infer<typeof growthCadenceSchema>;

/** Postgres enum `schaffe.growth_talk_status`. Overdue (scheduled > 14 days ago) is computed, not stored. */
export const GROWTH_TALK_STATUSES = ['scheduled', 'completed', 'cancelled', 'missed'] as const;
export const growthTalkStatusSchema = z.enum(GROWTH_TALK_STATUSES);
export type GrowthTalkStatus = z.infer<typeof growthTalkStatusSchema>;

/** Postgres enum `schaffe.growth_action_item_status`. */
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

// ─── OKRs (milestone 3) ────────────────────────────────────────

/** Postgres enum `schaffe.goal_period`: periods of OKRs and of goals. */
export const GOAL_PERIODS = ['year', 'quarter', 'month'] as const;
export const goalPeriodSchema = z.enum(GOAL_PERIODS);
export type GoalPeriod = z.infer<typeof goalPeriodSchema>;

/** Postgres enum `schaffe.okr_visibility`. */
export const OKR_VISIBILITIES = ['public', 'shared', 'private'] as const;
export const okrVisibilitySchema = z.enum(OKR_VISIBILITIES);
export type OkrVisibility = z.infer<typeof okrVisibilitySchema>;

/** Postgres enum `schaffe.okr_status`. */
export const OKR_STATUSES = ['active', 'achieved', 'missed', 'cancelled'] as const;
export const okrStatusSchema = z.enum(OKR_STATUSES);
export type OkrStatus = z.infer<typeof okrStatusSchema>;

/** `api.okrs.my_access`: the caller's relation to the OKR, first match wins (RLS hides OKRs without one). */
export const OKR_ACCESSES = ['owner', 'manager', 'creator', 'shared', 'hr', 'public'] as const;
export const okrAccessSchema = z.enum(OKR_ACCESSES);
export type OkrAccess = z.infer<typeof okrAccessSchema>;

/** Postgres enum `schaffe.okr_confidence`: does the owner expect to reach the OKR? */
export const OKR_CONFIDENCES = ['on_track', 'at_risk', 'off_track'] as const;
export const okrConfidenceSchema = z.enum(OKR_CONFIDENCES);
export type OkrConfidence = z.infer<typeof okrConfidenceSchema>;

// ─── open positions (milestone 4) ──────────────────────────────────────

/** Postgres enum `schaffe.position_status`. */
export const POSITION_STATUSES = ['draft', 'open', 'on_hold', 'filled', 'cancelled'] as const;
export const positionStatusSchema = z.enum(POSITION_STATUSES);
export type PositionStatus = z.infer<typeof positionStatusSchema>;

/** Postgres enum `schaffe.job_board`: the boards with a feed (`/api/jobs/feed/<board>.xml`). */
export const JOB_BOARDS = ['linkedin', 'stepstone', 'indeed'] as const;
export const jobBoardSchema = z.enum(JOB_BOARDS);
export type JobBoard = z.infer<typeof jobBoardSchema>;

// ─── trainings ─────────────────────────────────────────────────────────

/** Postgres enum `schaffe.training_attempt_status`. */
export const TRAINING_ATTEMPT_STATUSES = ['in_progress', 'passed', 'failed'] as const;
export const trainingAttemptStatusSchema = z.enum(TRAINING_ATTEMPT_STATUSES);
export type TrainingAttemptStatus = z.infer<typeof trainingAttemptStatusSchema>;

/** `api.training_records.status`, computed from the due date. */
export const TRAINING_STATUSES = ['past_due', 'pending', 'completed'] as const;
export const trainingStatusSchema = z.enum(TRAINING_STATUSES);
export type TrainingStatus = z.infer<typeof trainingStatusSchema>;
