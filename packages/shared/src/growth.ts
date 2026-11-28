/**
 * Growth talks (milestone 2): row schemas of the api views / RPCs — see docs/00_implementation_plan.md §10.
 * Field names are exactly the view/function column names.
 */
import { z } from 'zod';
import {
  growthActionItemStatusSchema,
  growthCadenceSchema,
  growthSectionOwnerSchema,
  growthTalkRelationSchema,
  growthTalkStatusSchema,
  growthTalkTextFieldSchema,
} from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

const timestamps = {
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
};

/** section key → text (`person_prep`, `host_prep`, `shared_notes`) */
export const growthTextMapSchema = z.record(z.string(), z.string().nullable());
export type GrowthTextMap = z.infer<typeof growthTextMapSchema>;

// ─── templates ─────────────────────────────────────────────────────────

export const growthTemplateSectionSchema = z.object({
  /** `^[a-z][a-z0-9_]*$`, unique within the template; key of the prep / shared notes maps */
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  title: z.string(),
  prompt: z.string().nullable().optional(),
  owner: growthSectionOwnerSchema,
});
export type GrowthTemplateSection = z.infer<typeof growthTemplateSectionSchema>;

/** Row of `api.growth_talk_templates` (read: all roles; write: schaffe_hr). */
export const growthTalkTemplateSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  sections: z.array(growthTemplateSectionSchema),
  is_default: z.boolean(),
  archived: z.boolean(),
  ...timestamps,
});
export type GrowthTalkTemplate = z.infer<typeof growthTalkTemplateSchema>;

export const growthTalkTemplateWriteSchema = growthTalkTemplateSchema
  .omit({ id: true, created_at: true, updated_at: true })
  .partial({ description: true, is_default: true, archived: true });
export type GrowthTalkTemplateWrite = z.infer<typeof growthTalkTemplateWriteSchema>;

// ─── series ────────────────────────────────────────────────────────────

export const growthTalkSeriesBaseSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  host_id: uuidSchema,
  template_id: uuidSchema,
  cadence: growthCadenceSchema,
  starts_on: isoDateSchema,
  ends_on: isoDateSchema.nullable(),
  preferred_duration_minutes: z.number().int(),
  active: z.boolean(),
  ...timestamps,
});

/** Row of `api.growth_talk_series` (also the return value of `api.start_growth_series`). */
export const growthTalkSeriesSchema = growthTalkSeriesBaseSchema.extend({
  person_name: z.string(),
  host_name: z.string(),
  template_name: z.string(),
  /** earliest talk of the series with status `scheduled` (may be overdue) */
  next_talk_id: uuidSchema.nullable(),
  next_scheduled_at: isoDateTimeSchema.nullable(),
  last_completed_at: isoDateTimeSchema.nullable(),
});
export type GrowthTalkSeries = z.infer<typeof growthTalkSeriesSchema>;

/** Body for POST/PATCH `api.growth_talk_series` (the person's current solid manager or HR). */
export const growthTalkSeriesWriteSchema = growthTalkSeriesBaseSchema
  .omit({ id: true, created_at: true, updated_at: true })
  .partial({ cadence: true, starts_on: true, ends_on: true, preferred_duration_minutes: true, active: true });
export type GrowthTalkSeriesWrite = z.infer<typeof growthTalkSeriesWriteSchema>;

// ─── talks ─────────────────────────────────────────────────────────────

const growthTalkMetaFields = {
  id: uuidSchema,
  /** null for ad-hoc talks */
  series_id: uuidSchema.nullable(),
  person_id: uuidSchema,
  host_id: uuidSchema,
  template_id: uuidSchema,
  title: z.string(),
  scheduled_at: isoDateTimeSchema,
  duration_minutes: z.number().int(),
  status: growthTalkStatusSchema,
  /** set iff status = completed */
  completed_at: isoDateTimeSchema.nullable(),
  /** the person acknowledged the summary */
  person_ack_at: isoDateTimeSchema.nullable(),
  ...timestamps,
  person_name: z.string(),
  person_job_title: z.string().nullable(),
  host_name: z.string(),
  template_name: z.string(),
  /** cadence of the series (null for ad-hoc talks) */
  cadence: growthCadenceSchema.nullable(),
  /** status = scheduled and scheduled_at more than 14 days ago */
  is_overdue: z.boolean(),
  open_action_items: z.number().int(),
};

/** Row of `api.growth_talks_meta` — no content; the only talk view schaffe_service can read. */
export const growthTalkMetaSchema = z.object(growthTalkMetaFields);
export type GrowthTalkMeta = z.infer<typeof growthTalkMetaSchema>;

/**
 * Row of `api.growth_talks` (schaffe_employee / schaffe_hr; RLS: person, host, current solid manager, HR).
 * `person_prep` / `host_prep` are null for everyone but their author until `prep_shared_at`.
 */
export const growthTalkSchema = z.object({
  ...growthTalkMetaFields,
  person_prep: growthTextMapSchema.nullable(),
  host_prep: growthTextMapSchema.nullable(),
  shared_notes: growthTextMapSchema,
  summary: z.string().nullable(),
  /** the person's self-rated mood / energy 1..5 */
  mood: z.number().int().min(1).max(5).nullable(),
  my_relation: growthTalkRelationSchema,
  /** scheduled_at − 3 days: from then on both preps are visible to all content readers */
  prep_shared_at: isoDateTimeSchema,
});
export type GrowthTalk = z.infer<typeof growthTalkSchema>;

/**
 * Body for PATCH `api.growth_talks`. Permitted columns depend on `my_relation` (others → 403 / 42501):
 * person: person_prep, shared_notes, mood, person_ack_at; host: host_prep, shared_notes, summary, status,
 * scheduled_at, duration_minutes, title; manager / hr: status, scheduled_at, duration_minutes, title, host_id.
 */
export const growthTalkPatchSchema = z
  .object({
    person_prep: growthTextMapSchema,
    host_prep: growthTextMapSchema,
    shared_notes: growthTextMapSchema,
    summary: z.string().nullable(),
    mood: z.number().int().min(1).max(5).nullable(),
    person_ack_at: isoDateTimeSchema.nullable(),
    status: growthTalkStatusSchema,
    scheduled_at: isoDateTimeSchema,
    duration_minutes: z.number().int().min(5).max(480),
    title: z.string(),
    host_id: uuidSchema,
  })
  .partial();
export type GrowthTalkPatch = z.infer<typeof growthTalkPatchSchema>;

/** Body for POST `api.growth_talks` (ad-hoc talk; host defaults to the caller, template to the default). */
export const growthTalkCreateSchema = z.object({
  person_id: uuidSchema,
  scheduled_at: isoDateTimeSchema,
  host_id: uuidSchema.optional(),
  template_id: uuidSchema.optional(),
  title: z.string().optional(),
  duration_minutes: z.number().int().min(5).max(480).optional(),
});
export type GrowthTalkCreate = z.infer<typeof growthTalkCreateSchema>;

// ─── action items ──────────────────────────────────────────────────────

const growthActionItemMetaFields = {
  id: uuidSchema,
  talk_id: uuidSchema,
  owner_id: uuidSchema,
  title: z.string(),
  due_date: isoDateSchema.nullable(),
  status: growthActionItemStatusSchema,
  /** set iff status <> open */
  done_at: isoDateTimeSchema.nullable(),
  /** copy of an open item of the previous talk; edits propagate along the chain */
  carried_over_from_id: uuidSchema.nullable(),
  ...timestamps,
  owner_name: z.string(),
  talk_scheduled_at: isoDateTimeSchema,
  /** person / host of the talk */
  person_id: uuidSchema,
  host_id: uuidSchema,
};

/** Row of `api.growth_talk_action_items_meta` (no details; readable by schaffe_service). */
export const growthActionItemMetaSchema = z.object(growthActionItemMetaFields);
export type GrowthActionItemMeta = z.infer<typeof growthActionItemMetaSchema>;

/** Row of `api.growth_talk_action_items`. */
export const growthActionItemSchema = z.object({ ...growthActionItemMetaFields, details: z.string().nullable() });
export type GrowthActionItem = z.infer<typeof growthActionItemSchema>;

/** Body for POST/PATCH `api.growth_talk_action_items` (host: any item of the talk; person: own items). */
export const growthActionItemWriteSchema = z.object({
  talk_id: uuidSchema,
  /** defaults to the caller; must be the person or the host of the talk */
  owner_id: uuidSchema.optional(),
  title: z.string(),
  details: z.string().nullable().optional(),
  due_date: isoDateSchema.nullable().optional(),
  status: growthActionItemStatusSchema.optional(),
});
export type GrowthActionItemWrite = z.infer<typeof growthActionItemWriteSchema>;

// ─── private notes ─────────────────────────────────────────────────────

/** Row of `api.growth_talk_private_notes` — only ever the caller's own notes. */
export const growthPrivateNoteSchema = z.object({
  id: uuidSchema,
  talk_id: uuidSchema,
  author_id: uuidSchema,
  body: z.string(),
  ...timestamps,
});
export type GrowthPrivateNote = z.infer<typeof growthPrivateNoteSchema>;

/** Body for POST/PATCH `api.growth_talk_private_notes` (author_id defaults to the caller). */
export const growthPrivateNoteWriteSchema = z.object({ talk_id: uuidSchema, body: z.string() });
export type GrowthPrivateNoteWrite = z.infer<typeof growthPrivateNoteWriteSchema>;

// ─── functions ─────────────────────────────────────────────────────────

/**
 * Row of `api.growth_talk_coverage(org_unit_id)` — metadata only. Current people (active|leaving, no contractors):
 * HR / service → all, others → their solid reports at any depth.
 */
export const growthCoverageRowSchema = z.object({
  person_id: uuidSchema,
  display_name: z.string(),
  job_title: z.string().nullable(),
  primary_org_unit_id: uuidSchema.nullable(),
  primary_org_unit_name: z.string().nullable(),
  manager_id: uuidSchema.nullable(),
  manager_name: z.string().nullable(),
  /** most frequent cadence of the person's active series */
  cadence: growthCadenceSchema.nullable(),
  last_completed_at: isoDateTimeSchema.nullable(),
  /** earliest scheduled talk (may be overdue) */
  next_scheduled_at: isoDateTimeSchema.nullable(),
  next_talk_id: uuidSchema.nullable(),
  /** host of the next talk, else of the active series */
  host_id: uuidSchema.nullable(),
  host_name: z.string().nullable(),
  is_overdue: z.boolean(),
  days_since_last: z.number().int().nullable(),
  has_series: z.boolean(),
  /** 1 = direct report of the caller, 2 = skip-level, …; null for HR/service rows outside the caller's tree */
  depth: z.number().int().nullable(),
});
export type GrowthCoverageRow = z.infer<typeof growthCoverageRowSchema>;

/** Row of `api.growth_talk_stats(months, org_unit_id)` — one row per month (first day), oldest first. */
export const growthTalkStatsPointSchema = z.object({
  month: isoDateSchema,
  completed: z.number().int(),
  cancelled: z.number().int(),
  missed: z.number().int(),
  scheduled: z.number().int(),
  /**
   * average mood of the completed talks (PostgREST serializes numeric as a number); null for the service role
   * and, for non-HR callers, when fewer than 3 ratings exist in the month
   */
  avg_mood: z.number().nullable(),
});
export type GrowthTalkStatsPoint = z.infer<typeof growthTalkStatsPointSchema>;

/** Args of `api.start_growth_series` (POST /rpc/start_growth_series). */
export const startGrowthSeriesArgsSchema = z.object({
  person_id: uuidSchema,
  cadence: growthCadenceSchema,
  template_id: uuidSchema.nullable().optional(),
  starts_on: isoDateSchema.nullable().optional(),
  host_id: uuidSchema.nullable().optional(),
});
export type StartGrowthSeriesArgs = z.infer<typeof startGrowthSeriesArgsSchema>;

/** Args of `api.complete_growth_talk` — returns the id of the next talk (uuid | null). */
export const completeGrowthTalkArgsSchema = z.object({ talk_id: uuidSchema, summary: z.string().nullable().optional() });
export type CompleteGrowthTalkArgs = z.infer<typeof completeGrowthTalkArgsSchema>;

/** Args of `api.set_growth_talk_section` — returns the updated text map; body null removes the key. */
export const setGrowthTalkSectionArgsSchema = z.object({
  talk_id: uuidSchema,
  field: growthTalkTextFieldSchema,
  section_key: z.string(),
  body: z.string().nullable(),
});
export type SetGrowthTalkSectionArgs = z.infer<typeof setGrowthTalkSectionArgsSchema>;
