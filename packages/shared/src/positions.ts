/**
 * Open positions (milestone 4): row schemas of `api.positions` — see docs/00_implementation_plan.md §12.
 * Field names are exactly the view column names.
 */
import { z } from 'zod';
import { positionStatusSchema, workerTypeSchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** An ad on a job board, which HR has placed there by hand. */
export const jobAdSchema = z.object({
  board: z.string(),
  /** https link to the ad; null until it is known */
  url: z.string().nullable(),
});
export type JobAd = z.infer<typeof jobAdSchema>;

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
  /** Markdown */
  description: z.string().nullable(),
  target_start_date: isoDateSchema.nullable(),
  status: positionStatusSchema,
  /** day the position was opened for the first time (set by the database) */
  opened_on: isoDateSchema.nullable(),
  /** only while status = filled */
  filled_by_person_id: uuidSchema.nullable(),
  /** public https page of the job, where candidates apply */
  job_url: z.string().nullable(),
  /** where candidates send their application */
  contact_email: z.string().nullable(),
  ads: z.array(jobAdSchema),
  /** on the public career page while it is open; needs a description, a location and a way to apply */
  external: z.boolean(),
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
  | 'target_start_date' | 'status' | 'filled_by_person_id' | 'job_url' | 'contact_email' | 'ads' | 'external'
>;

/** What outsiders see of a position on the career page (`GET /api/careers`). */
export const careerJobSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  location: z.string(),
  country_code: z.string().length(2).nullable(),
  worker_type: workerTypeSchema,
  department: z.string(),
  /** Markdown */
  description: z.string(),
  opened_on: isoDateSchema,
  start_date: isoDateSchema.nullable(),
  job_url: z.string().nullable(),
  contact_email: z.string().nullable(),
});
export type CareerJob = z.infer<typeof careerJobSchema>;
