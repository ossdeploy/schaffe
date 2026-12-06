/**
 * Goals & OKRs (milestone 3): row schemas of the api views — see docs/00_implementation_plan.md §11.
 * Field names are exactly the view column names.
 */
import { z } from 'zod';
import { goalAccessSchema, goalPeriodSchema, goalStatusSchema, goalVisibilitySchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** Row of `api.goals`. Exactly one of owner_person_id / owner_org_unit_id is set. */
export const goalSchema = z.object({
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
  /** alignment: the goal this one contributes to (its period contains this one's) */
  parent_id: uuidSchema.nullable(),
  visibility: goalVisibilitySchema,
  status: goalStatusSchema,
  created_by: uuidSchema.nullable(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  owner_kind: z.enum(['person', 'org_unit']),
  owner_name: z.string(),
  /** null if there is no parent or the caller cannot see it */
  parent_title: z.string().nullable(),
  /** 0..1, average of the key results; null without key results */
  progress: z.number().nullable(),
  key_result_count: z.number().int(),
  /** aligned goals visible to the caller */
  child_count: z.number().int(),
  my_access: goalAccessSchema,
  can_edit: z.boolean(),
});
export type Goal = z.infer<typeof goalSchema>;

/** Body for POST/PATCH `api.goals` (period_end, created_by and the computed columns are set by the database). */
export const goalWriteSchema = goalSchema
  .pick({ title: true, description: true, period: true, period_start: true, owner_person_id: true, owner_org_unit_id: true, parent_id: true, visibility: true, status: true })
  .partial({ description: true, owner_person_id: true, owner_org_unit_id: true, parent_id: true, visibility: true, status: true });
export type GoalWrite = z.infer<typeof goalWriteSchema>;

/** Row of `api.goal_key_results`. */
export const goalKeyResultSchema = z.object({
  id: uuidSchema,
  goal_id: uuidSchema,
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
export type GoalKeyResult = z.infer<typeof goalKeyResultSchema>;

/** Row of `api.goal_shares`: the named readers of a `shared` goal. */
export const goalShareSchema = z.object({
  goal_id: uuidSchema,
  person_id: uuidSchema,
  created_at: isoDateTimeSchema,
  person_name: z.string(),
});
export type GoalShare = z.infer<typeof goalShareSchema>;
