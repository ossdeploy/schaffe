/**
 * OKRs (milestone 3): row schemas of the api views — see docs/00_implementation_plan.md §11.
 * Field names are exactly the view column names.
 */
import { z } from 'zod';
import { okrAccessSchema, goalPeriodSchema, okrStatusSchema, okrVisibilitySchema, okrConfidenceSchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** Row of `api.okrs`. Exactly one of owner_person_id / owner_org_unit_id is set. */
export const okrSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  period: goalPeriodSchema,
  /** first day of the year / quarter / month */
  period_start: isoDateSchema,
  /** last day of the period (generated) */
  period_end: isoDateSchema,
  owner_person_id: uuidSchema.nullable(),
  owner_org_unit_id: uuidSchema.nullable(),
  /** alignment: the okr this one contributes to (its period contains this one's) */
  parent_id: uuidSchema.nullable(),
  visibility: okrVisibilitySchema,
  status: okrStatusSchema,
  created_by: uuidSchema.nullable(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  owner_kind: z.enum(['person', 'org_unit']),
  owner_name: z.string(),
  /** null if there is no parent or the caller cannot see it */
  parent_title: z.string().nullable(),
  /** 0..1, average of the key results; null without key results (maintained by the database) */
  progress: z.number().nullable(),
  key_result_count: z.number().int(),
  my_access: okrAccessSchema,
  can_edit: z.boolean(),
  /** `<period>-<org unit code>-<number>`, e.g. `2026-Q4-ENG-3` (set by the database) */
  key: z.string(),
  /** null: not rated yet */
  confidence: okrConfidenceSchema.nullable(),
  /** the owner unit, or the primary unit of the owner */
  unit_id: uuidSchema.nullable(),
});
export type Okr = z.infer<typeof okrSchema>;

/** Body for POST/PATCH `api.okrs` (period_end, created_by and the computed columns are set by the database). */
export const okrWriteSchema = okrSchema
  .pick({ title: true, description: true, period: true, period_start: true, owner_person_id: true, owner_org_unit_id: true, parent_id: true, visibility: true, status: true, confidence: true })
  .partial({ description: true, owner_person_id: true, owner_org_unit_id: true, parent_id: true, visibility: true, status: true, confidence: true });
export type OkrWrite = z.infer<typeof okrWriteSchema>;

/** Row of `api.okr_key_results`. */
export const okrKeyResultSchema = z.object({
  id: uuidSchema,
  okr_id: uuidSchema,
  title: z.string(),
  start_value: z.number(),
  target_value: z.number(),
  current_value: z.number(),
  /** e.g. `%`, `EUR`, `customers` */
  unit: z.string().nullable(),
  sort_order: z.number().int(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  /** (current − start) / (target − start), clamped to 0..1 */
  progress: z.number(),
});
export type OkrKeyResult = z.infer<typeof okrKeyResultSchema>;

/** Row of `api.okr_shares`: the named readers of a `shared` okr. */
export const okrShareSchema = z.object({
  okr_id: uuidSchema,
  person_id: uuidSchema,
  created_at: isoDateTimeSchema,
  person_name: z.string(),
});
export type OkrShare = z.infer<typeof okrShareSchema>;
