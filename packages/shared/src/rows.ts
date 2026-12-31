/**
 * Row schemas of the PostgREST surface (schema `api`). Field names are exactly the view/function
 * column names — see docs/00_implementation_plan.md §5. JSON shapes as PostgREST returns them:
 * uuid → string, date → `YYYY-MM-DD`, timestamptz → ISO string with offset, bigint → number.
 */
import { z } from 'zod';
import {
  attributeValueTypeSchema,
  changeOperationSchema,
  featureKeySchema,
  lineTypeSchema,
  membershipRoleSchema,
  orgEdgeTypeSchema,
  orgUnitKindSchema,
  personStatusSchema,
  searchResultKindSchema,
  workerTypeSchema,
} from './enums.js';

export const uuidSchema = z.uuid();
/** `YYYY-MM-DD` */
export const isoDateSchema = z.iso.date();
/** timestamptz as serialized by PostgREST, e.g. `2026-11-27T09:00:00+00:00` */
export const isoDateTimeSchema = z.iso.datetime({ offset: true, local: false });

const timestamps = {
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
};

// ─── people ────────────────────────────────────────────────────────────

/** Columns of `schaffe.people` (writable through `api.people`, except id/display_name/timestamps). */
export const personBaseSchema = z.object({
  id: uuidSchema,
  employee_number: z.string(),
  given_name: z.string(),
  family_name: z.string(),
  /** generated: given_name || ' ' || family_name */
  display_name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  job_title: z.string().nullable(),
  worker_type: workerTypeSchema,
  contractor_company: z.string().nullable(),
  location: z.string().nullable(),
  country_code: z.string().length(2).nullable(),
  timezone: z.string().nullable(),
  start_date: isoDateSchema,
  end_date: isoDateSchema.nullable(),
  end_reason: z.string().nullable(),
  avatar_url: z.string().nullable(),
  ...timestamps,
});

/** Row of `api.people`. */
export const personSchema = personBaseSchema.extend({
  status: personStatusSchema,
  /** current primary membership; falls back to the upcoming one (preboarding) or the last one (left) */
  primary_org_unit_id: uuidSchema.nullable(),
  primary_org_unit_name: z.string().nullable(),
  primary_org_unit_code: z.string().nullable(),
  /** current solid-line manager (same fallback as primary_org_unit_*) */
  manager_id: uuidSchema.nullable(),
  manager_name: z.string().nullable(),
  /** current solid direct reports */
  direct_report_count: z.number().int(),
  /** days since start_date (until end_date if left), 0 while preboarding */
  tenure_days: z.number().int(),
  /** absent today; reason and dates are confidential */
  out_of_office: z.boolean(),
});
export type Person = z.infer<typeof personSchema>;

/** Body for POST/PATCH `api.people` (schaffe_hr only). */
export const personWriteSchema = personBaseSchema
  .omit({ id: true, display_name: true, created_at: true, updated_at: true })
  .partial({
    phone: true,
    job_title: true,
    contractor_company: true,
    location: true,
    country_code: true,
    timezone: true,
    end_date: true,
    end_reason: true,
    avatar_url: true,
  });
export type PersonWrite = z.infer<typeof personWriteSchema>;

// ─── org units ─────────────────────────────────────────────────────────

export const orgUnitBaseSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
  kind: orgUnitKindSchema,
  description: z.string().nullable(),
  cost_center: z.string().nullable(),
  valid_from: isoDateSchema,
  valid_to: isoDateSchema.nullable(),
  /** why the unit exists and what it is responsible for */
  purpose: z.string().nullable(),
  ...timestamps,
});

/** Row of `api.org_units`. */
export const orgUnitSchema = orgUnitBaseSchema.extend({
  primary_parent_id: uuidSchema.nullable(),
  /** all parents, primary first */
  parent_ids: z.array(uuidSchema),
  child_count: z.number().int(),
  /** distinct people with a current direct membership */
  member_count: z.number().int(),
  /** distinct people with a current membership in the unit or any descendant */
  total_headcount: z.number().int(),
  lead_person_id: uuidSchema.nullable(),
  lead_name: z.string().nullable(),
});
export type OrgUnit = z.infer<typeof orgUnitSchema>;

export const orgUnitWriteSchema = orgUnitBaseSchema
  .omit({ id: true, created_at: true, updated_at: true })
  .partial({ description: true, cost_center: true, valid_from: true, valid_to: true, purpose: true });
export type OrgUnitWrite = z.infer<typeof orgUnitWriteSchema>;

/** Row of `api.org_unit_edges` (PK parent_id + child_id). */
export const orgUnitEdgeSchema = z.object({
  parent_id: uuidSchema,
  child_id: uuidSchema,
  edge_type: orgEdgeTypeSchema,
  ...timestamps,
});
export type OrgUnitEdge = z.infer<typeof orgUnitEdgeSchema>;

// ─── memberships / reporting lines ─────────────────────────────────────

/** Row of `api.memberships`. */
export const membershipSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  org_unit_id: uuidSchema,
  role: membershipRoleSchema,
  is_primary: z.boolean(),
  allocation_percent: z.number().int(),
  valid_from: isoDateSchema,
  valid_to: isoDateSchema.nullable(),
  ...timestamps,
  person_name: z.string(),
  org_unit_name: z.string(),
  org_unit_code: z.string(),
  org_unit_kind: orgUnitKindSchema,
  is_current: z.boolean(),
});
export type Membership = z.infer<typeof membershipSchema>;

/** Row of `api.reporting_lines`. */
export const reportingLineSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  manager_id: uuidSchema,
  line_type: lineTypeSchema,
  valid_from: isoDateSchema,
  valid_to: isoDateSchema.nullable(),
  ...timestamps,
  person_name: z.string(),
  person_job_title: z.string().nullable(),
  manager_name: z.string(),
  manager_job_title: z.string().nullable(),
  is_current: z.boolean(),
});
export type ReportingLine = z.infer<typeof reportingLineSchema>;

// ─── attributes ────────────────────────────────────────────────────────

/** Row of `api.attribute_definitions`. */
export const attributeDefinitionSchema = z.object({
  id: uuidSchema,
  key: z.string(),
  label: z.string(),
  value_type: attributeValueTypeSchema,
  enum_values: z.array(z.string()).nullable(),
  description: z.string().nullable(),
  ...timestamps,
});
export type AttributeDefinition = z.infer<typeof attributeDefinitionSchema>;

/** Row of `api.person_attributes`. `value` is jsonb (string | number | boolean | …). */
export const personAttributeSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  attribute_key: z.string(),
  value: z.unknown(),
  valid_from: isoDateSchema,
  valid_to: isoDateSchema.nullable(),
  ...timestamps,
  label: z.string(),
  value_type: attributeValueTypeSchema,
  is_current: z.boolean(),
});
export type PersonAttribute = z.infer<typeof personAttributeSchema>;

/** Row of `api.features`. */
export const featureSchema = z.object({ key: featureKeySchema, enabled: z.boolean() });
export type Feature = z.infer<typeof featureSchema>;

/** Row of `api.workplaces`: where a `people.location` is, and the company that runs it. */
export const workplaceSchema = z.object({ name: z.string(), latitude: z.number().nullable(), longitude: z.number().nullable(), legal_entity: z.string().nullable(), address: z.string().nullable(), tags: z.array(z.string()) });
export type Workplace = z.infer<typeof workplaceSchema>;

/** Row of `api.job_titles`: what a `people.job_title` entails. */
export const jobTitleSchema = z.object({ name: z.string(), description: z.string() });
export type JobTitle = z.infer<typeof jobTitleSchema>;

/** Row of `api.career_levels`: a level that precedes the job in `people.job_title`; '' is the plain title. */
export const careerLevelSchema = z.object({ name: z.string(), sort_order: z.number() });
export type CareerLevel = z.infer<typeof careerLevelSchema>;

// ─── retention ─────────────────────────────────────────────────────────

/** Row of `api.retention_periods`; `months: null` = keep. */
export const retentionPeriodSchema = z.object({
  kind: z.enum(['people', 'growth_talks', 'okrs', 'bonus_goals']),
  months: z.number().int().nullable(),
  updated_at: isoDateTimeSchema,
});
export type RetentionPeriod = z.infer<typeof retentionPeriodSchema>;

/** Row of `api.retention_runs`. */
export const retentionRunSchema = z.object({
  id: uuidSchema,
  run_on: isoDateSchema,
  kind: retentionPeriodSchema.shape.kind,
  people: z.number().int(),
  deleted_rows: z.number().int(),
});
export type RetentionRun = z.infer<typeof retentionRunSchema>;

/** Row of `api.erasure_requests`; after the erasure `person_id` is a pseudonym. */
export const erasureRequestSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  requested_by: z.string(),
  approved_by: z.string().nullable(),
  erased_at: isoDateTimeSchema.nullable(),
  created_at: isoDateTimeSchema,
  person_name: z.string().nullable(),
  is_mine: z.boolean(),
});
export type ErasureRequest = z.infer<typeof erasureRequestSchema>;

// ─── change log ────────────────────────────────────────────────────────

/** Row of `api.change_log` (read-only view over `audit.change_log`). */
export const changeLogEntrySchema = z.object({
  id: z.number().int(),
  occurred_at: isoDateTimeSchema,
  txid: z.number().int(),
  /** JWT `sub` (person uuid or `service:<name>`), `system:mock-seed`, or `db:<role>` */
  actor_sub: z.string().nullable(),
  actor_email: z.string().nullable(),
  table_name: z.string(),
  /** id of the changed row; for org_unit_edges the child_id */
  row_id: uuidSchema.nullable(),
  operation: changeOperationSchema,
  old_data: z.record(z.string(), z.unknown()).nullable(),
  new_data: z.record(z.string(), z.unknown()).nullable(),
  /** UPDATE only: columns whose value changed (updated_at excluded) */
  changed_fields: z.array(z.string()).nullable(),
  /** person the change is about (people.id, or person_id of memberships/reporting_lines/person_attributes) */
  subject_person_id: uuidSchema.nullable(),
  /** org unit the change is about (org_units.id, child_id of edges, org_unit_id of memberships) */
  subject_org_unit_id: uuidSchema.nullable(),
});
export type ChangeLogEntry = z.infer<typeof changeLogEntrySchema>;

// ─── functions ─────────────────────────────────────────────────────────

/** Row of `api.search(q, max_results)`. */
export const searchResultSchema = z.object({
  kind: searchResultKindSchema,
  id: uuidSchema,
  title: z.string(),
  subtitle: z.string().nullable(),
  rank: z.number(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

/** Row of `api.org_unit_descendants(unit_id)` / `api.org_unit_ancestors(unit_id)` — includes the unit itself at depth 0. */
export const orgUnitTreeNodeSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  code: z.string(),
  kind: orgUnitKindSchema,
  depth: z.number().int(),
});
export type OrgUnitTreeNode = z.infer<typeof orgUnitTreeNodeSchema>;

/** Row of `api.management_chain(person_id)` — the person at depth 0, direct manager at 1, … up to the top. */
export const managementChainEntrySchema = z.object({
  id: uuidSchema,
  display_name: z.string(),
  job_title: z.string().nullable(),
  depth: z.number().int(),
});
export type ManagementChainEntry = z.infer<typeof managementChainEntrySchema>;

/** Row of `api.headcount_timeline(months, org_unit_id)` — one row per month (first day), oldest first. */
export const headcountPointSchema = z.object({
  month: isoDateSchema,
  /** people active at the end of the month (today for the current month) */
  headcount: z.number().int(),
  joiners: z.number().int(),
  leavers: z.number().int(),
  /** headcount without contractors (employees, interns, working students) */
  employees: z.number().int(),
  contractors: z.number().int(),
});
export type HeadcountPoint = z.infer<typeof headcountPointSchema>;

/** Row of `api.directory_as_of(as_of)`: one per person and membership, as recorded at that instant (HR only). */
export const directoryAsOfRowSchema = z.object({
  person_id: uuidSchema,
  employee_number: z.string(),
  display_name: z.string(),
  job_title: z.string().nullable(),
  worker_type: workerTypeSchema,
  /** membership and unit columns are null for a person without a membership */
  membership_role: membershipRoleSchema.nullable(),
  is_primary: z.boolean().nullable(),
  allocation_percent: z.number().int().nullable(),
  org_unit_id: uuidSchema.nullable(),
  org_unit_code: z.string().nullable(),
  org_unit_name: z.string().nullable(),
  /** nearest department / division at or above the unit (primary edges) */
  department_id: uuidSchema.nullable(),
  department_code: z.string().nullable(),
  department_name: z.string().nullable(),
  division_id: uuidSchema.nullable(),
  division_code: z.string().nullable(),
  division_name: z.string().nullable(),
  /** solid-line manager */
  manager_id: uuidSchema.nullable(),
  manager_name: z.string().nullable(),
});
export type DirectoryAsOfRow = z.infer<typeof directoryAsOfRowSchema>;
