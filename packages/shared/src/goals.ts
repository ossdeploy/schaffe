/**
 * Goals tied to bonus payments (`bonus_goals` in the database and the API): see docs/00_implementation_plan.md §14.2.
 */
import { z } from 'zod';
import { goalPeriodSchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** Row of `api.bonus_goals`: a goal tied to bonus payments, set by the line manager. */
export const bonusGoalSchema = z.object({
  id: uuidSchema,
  person_id: uuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  period: goalPeriodSchema,
  period_start: isoDateSchema,
  period_end: isoDateSchema,
  /** percent of the bonus, > 0..100 */
  weight: z.number(),
  okr_ids: z.array(uuidSchema),
  /** percent, min_percent..max_percent; null: not rated yet */
  achievement: z.number().nullable(),
  /** null: the employee has not acknowledged the goal, or it has changed since */
  acknowledged_at: isoDateTimeSchema.nullable(),
  created_by: uuidSchema.nullable(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  person_name: z.string(),
  /** lowest and highest achievement of this employee */
  min_percent: z.number(),
  max_percent: z.number(),
  /** the referenced OKRs the caller may see */
  okrs: z.array(z.object({ id: uuidSchema, key: z.string(), title: z.string() })),
  can_edit: z.boolean(),
  /** the same for all copies of a goal given to several employees */
  shared_id: uuidSchema,
  /** shared_id of the shared goal this one is a changed version of */
  forked_from: uuidSchema.nullable(),
});
export type BonusGoal = z.infer<typeof bonusGoalSchema>;

/** Body for POST `api.bonus_goals`; PATCH takes the same without person_id, plus achievement. */
export type BonusGoalWrite = Pick<BonusGoal, 'person_id' | 'title' | 'description' | 'period' | 'period_start' | 'weight' | 'okr_ids' | 'shared_id' | 'forked_from'>;
