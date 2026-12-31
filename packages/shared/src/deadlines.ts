/** Company deadlines per level of the hierarchy: see docs/00_implementation_plan.md §22. */
import { z } from 'zod';
import { isoDateSchema, uuidSchema } from './rows.js';

type Process = 'performance' | 'growth' | 'goals' | 'bonus';

/** In the order of the process; `who` has to do it. The database checks the keys. */
export const DEADLINE_STEPS = {
  performance_self: { process: 'performance', who: 'employee', label: 'Self-evaluation' },
  performance_manager: { process: 'performance', who: 'manager', label: 'Evaluation by the line manager' },
  growth_person: { process: 'growth', who: 'employee', label: 'Proposal of the employee' },
  growth_manager: { process: 'growth', who: 'manager', label: 'Proposal of the line manager' },
  growth_talk: { process: 'growth', who: 'both', label: 'Talk' },
  goals_set: { process: 'goals', who: 'manager', label: 'Set the goals' },
  goals_check: { process: 'goals', who: 'employee', label: 'Check the goals' },
  goals_talk: { process: 'goals', who: 'both', label: 'Talk about the goals, if wanted' },
  goals_ack: { process: 'goals', who: 'employee', label: 'Acknowledge the goals' },
  bonus_self: { process: 'bonus', who: 'employee', label: 'Self-evaluation of the goals' },
  bonus_manager: { process: 'bonus', who: 'manager', label: 'Evaluation of the goals by the line manager' },
} as const satisfies Record<string, { process: Process; who: 'employee' | 'manager' | 'both'; label: string }>;
export type DeadlineStep = keyof typeof DEADLINE_STEPS;
export type DeadlineProcess = Process;

export const DEADLINE_PROCESSES: Record<Process, { label: string; topDown: boolean }> = {
  performance: { label: 'Performance evaluation', topDown: true },
  growth: { label: 'Growth talk', topDown: false },
  goals: { label: 'Goal setting', topDown: true },
  bonus: { label: 'Goal evaluation', topDown: true },
};

/** Row of `api.deadlines`: HR sees all, others those of their own level and, with reports, of the level below. */
export const deadlineSchema = z.object({
  id: uuidSchema,
  /** the year the evaluation, the talks or the goals are about */
  period: z.number().int(),
  /** solid reporting lines up to the top: 0 has no manager */
  level: z.number().int(),
  step: z.enum(Object.keys(DEADLINE_STEPS) as [DeadlineStep, ...DeadlineStep[]]),
  starts_on: isoDateSchema.nullable(),
  due_on: isoDateSchema,
});
export type CompanyDeadline = z.infer<typeof deadlineSchema>;
export type CompanyDeadlineWrite = Omit<CompanyDeadline, 'id'>;

/** Row of `api.custom_deadlines`: for the whole company, beside the four processes. */
export const customDeadlineSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  starts_on: isoDateSchema.nullable(),
  due_on: isoDateSchema,
});
export type CustomDeadline = z.infer<typeof customDeadlineSchema>;

/** Row of `api.my_deadlines()`. */
export type MyDeadline = Omit<CompanyDeadline, 'id' | 'level'> & {
  /** about myself, or about my direct reports */
  about: 'me' | 'reports';
};
