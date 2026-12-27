/**
 * Open positions (milestone 4): row schemas of `api.positions` — see docs/00_implementation_plan.md §12.
 * Field names are exactly the view column names.
 */
import { z } from 'zod';
import { jobBoardSchema, positionStatusSchema, workerTypeSchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** Shortest description LinkedIn accepts; required (by the database) as soon as a job board is selected. */
export const MIN_POSTING_DESCRIPTION = 100;

/** Row of `api.positions`. */
export const positionSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  org_unit_id: uuidSchema,
  hiring_manager_id: uuidSchema.nullable(),
  worker_type: workerTypeSchema,
  /** city, or `Remote` */
  location: z.string().nullable(),
  country_code: z.string().length(2).nullable(),
  /** plain text; published on the job boards */
  description: z.string().nullable(),
  target_start_date: isoDateSchema.nullable(),
  status: positionStatusSchema,
  /** day the position was opened for the first time (set by the database) */
  opened_on: isoDateSchema.nullable(),
  /** only while status = filled */
  filled_by_person_id: uuidSchema.nullable(),
  /** public https page of the job, where candidates apply */
  job_url: z.string().nullable(),
  /** published in the feeds: the boards verify the employer with it */
  contact_email: z.string().nullable(),
  /** boards whose feed lists the position while it is open */
  boards: z.array(jobBoardSchema),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  org_unit_name: z.string(),
  org_unit_code: z.string(),
  hiring_manager_name: z.string().nullable(),
  filled_by_name: z.string().nullable(),
  can_edit: z.boolean(),
});
export type Position = z.infer<typeof positionSchema>;

/** Body for POST/PATCH `api.positions` (opened_on and the computed columns are set by the database). */
export type PositionWrite = Pick<
  Position,
  | 'title' | 'org_unit_id' | 'hiring_manager_id' | 'worker_type' | 'location' | 'country_code' | 'description'
  | 'target_start_date' | 'status' | 'filled_by_person_id' | 'job_url' | 'contact_email' | 'boards'
>;
