/**
 * Trainings: row schemas of `api.trainings`, `api.training_assignments`, `api.training_records` and the dashboard functions,
 * see docs/00_implementation_plan.md §18. Field names are exactly the column names.
 */
import { z } from 'zod';
import { trainingAttemptStatusSchema, trainingStatusSchema } from './enums.js';
import { isoDateSchema, isoDateTimeSchema, uuidSchema } from './rows.js';

/** Largest SCORM package the backend accepts. */
export const MAX_SCORM_PACKAGE_MB = 100;

/** Row of `api.trainings`. */
export const trainingSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  /** file name of the uploaded SCORM package; null = no course yet */
  package_name: z.string().nullable(),
  package_uploaded_at: isoDateTimeSchema.nullable(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
});
export type Training = z.infer<typeof trainingSchema>;
export type TrainingWrite = Pick<Training, 'title' | 'description'>;

/** Row of `api.training_assignments`. */
export const trainingAssignmentSchema = z.object({
  id: uuidSchema,
  training_id: uuidSchema,
  org_unit_id: uuidSchema,
  /** also everybody in the units below */
  include_subunits: z.boolean(),
  assigned_on: isoDateSchema,
  due_on: isoDateSchema,
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  training_title: z.string(),
  org_unit_name: z.string(),
  people: z.number().int(),
  completed: z.number().int(),
});
export type TrainingAssignment = z.infer<typeof trainingAssignmentSchema>;
export type TrainingAssignmentWrite = Pick<TrainingAssignment, 'training_id' | 'org_unit_id' | 'include_subunits' | 'due_on'>;

/** Row of `api.training_records`: one person, one assignment. */
export const trainingRecordSchema = z.object({
  id: uuidSchema,
  assignment_id: uuidSchema,
  training_id: uuidSchema,
  training_title: z.string(),
  person_id: uuidSchema,
  assigned_on: isoDateSchema,
  due_on: isoDateSchema,
  completed_on: isoDateSchema.nullable(),
  status: trainingStatusSchema,
  person_name: z.string(),
  person_job_title: z.string().nullable(),
  primary_org_unit_id: uuidSchema.nullable(),
  primary_org_unit_name: z.string().nullable(),
  /** null = not started, or the caller is a manager (only the person and HR see attempts) */
  attempt_status: trainingAttemptStatusSchema.nullable(),
  /** percent */
  score: z.number().nullable(),
  has_course: z.boolean(),
});
export type TrainingRecord = z.infer<typeof trainingRecordSchema>;

/** Row of `api.training_compliance(org_unit_id)`. */
export const trainingComplianceRowSchema = z.object({
  training_id: uuidSchema,
  title: z.string(),
  assigned: z.number().int(),
  completed: z.number().int(),
  pending: z.number().int(),
  past_due: z.number().int(),
  /** part of `pending`: due within 14 days */
  due_soon: z.number().int(),
  next_due_on: isoDateSchema.nullable(),
});
export type TrainingComplianceRow = z.infer<typeof trainingComplianceRowSchema>;

/** Row of `api.training_trend(weeks, org_unit_id, training_id)`, one per week, oldest first. */
export const trainingTrendPointSchema = z.object({
  day: isoDateSchema,
  pending: z.number().int(),
  past_due: z.number().int(),
});
export type TrainingTrendPoint = z.infer<typeof trainingTrendPointSchema>;
