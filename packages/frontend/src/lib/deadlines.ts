/** Company deadlines: what stands on /timeline, and the warnings HR gets while setting them. */
import type { CompanyDeadline, CompanyDeadlineWrite, DeadlineStep } from '@schaffe/shared';
import { DEADLINE_PROCESSES, DEADLINE_STEPS } from '@schaffe/shared';
import { addDays, daysBetween } from './timeline.ts';

export const STEPS = Object.keys(DEADLINE_STEPS) as DeadlineStep[];

type Dates = Pick<CompanyDeadline, 'starts_on' | 'due_on'>;
export type Draft = Partial<Record<DeadlineStep, Dates>>;
export type DraftLevels = Record<number, Draft>;

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const start = (d: Dates) => d.starts_on ?? d.due_on;
const processOf = (step: DeadlineStep) => STEPS.filter((s) => DEADLINE_STEPS[s].process === DEADLINE_STEPS[step].process);

/** Why the dates of one step look wrong; they can be saved all the same. */
export function stepWarnings(levels: DraftLevels, level: number, step: DeadlineStep, buffer: number): string[] {
  const own = levels[level]?.[step];
  if (!own) return [];
  const out: string[] = [];
  const steps = processOf(step);
  const before = steps.slice(0, steps.indexOf(step)).findLast((s) => levels[level]![s]);
  if (before) {
    const early = daysBetween(start(own), levels[level]![before]!.due_on);
    if (early > 0) out.push(`Starts ${days(early)} before “${DEADLINE_STEPS[before].label}” is due`);
  }
  // only the first step of a level waits for the level above
  if (DEADLINE_PROCESSES[DEADLINE_STEPS[step].process].topDown && !before) {
    const above = steps.flatMap((s) => levels[level - 1]?.[s]?.due_on ?? []).sort().at(-1);
    const gap = above && daysBetween(above, start(own));
    if (gap !== undefined && gap !== '' && gap < 0) out.push(`Starts ${days(-gap)} before level ${level - 1} is done`);
    else if (gap !== undefined && gap !== '' && gap < buffer) out.push(`Only ${days(gap)} after level ${level - 1}, ${buffer} wanted`);
  }
  return out;
}

/** Sets the dates of a step; with `below`, the same step of every lower level moves by as many days. */
export function setStep(levels: DraftLevels, level: number, step: DeadlineStep, dates: Dates | null, below: boolean): DraftLevels {
  const old = levels[level]?.[step];
  const { [step]: _, ...rest } = levels[level] ?? {};
  const out: DraftLevels = { ...levels, [level]: dates ? { ...rest, [step]: dates } : rest };
  const shift = dates && old ? daysBetween(old.due_on, dates.due_on) : 0;
  if (!below || !shift) return out;
  for (const [l, draft] of Object.entries(levels)) {
    const d = draft[step];
    if (Number(l) > level && d) out[Number(l)] = { ...draft, [step]: { starts_on: d.starts_on && addDays(d.starts_on, shift), due_on: addDays(d.due_on, shift) } };
  }
  return out;
}

export function toDraft(rows: CompanyDeadline[]): DraftLevels {
  const out: DraftLevels = {};
  for (const { level, step, starts_on, due_on } of rows) (out[level] ??= {})[step] = { starts_on, due_on };
  return out;
}

/** What has to be written and deleted to get from the saved rows to the draft. */
export function changes(saved: CompanyDeadline[], draft: DraftLevels, period: number): { write: CompanyDeadlineWrite[]; remove: string[] } {
  const before = toDraft(saved);
  const write = Object.entries(draft).flatMap(([l, steps]) =>
    (Object.entries(steps) as [DeadlineStep, Dates][])
      .filter(([step, d]) => before[Number(l)]?.[step]?.due_on !== d.due_on || before[Number(l)]?.[step]?.starts_on !== d.starts_on)
      .map(([step, d]) => ({ period, level: Number(l), step, starts_on: d.starts_on, due_on: d.due_on })),
  );
  return { write, remove: saved.filter((r) => !draft[r.level]?.[r.step]).map((r) => r.id) };
}

/** Dates closer than `min` percent of the axis become one mark, at the first of them. `days` ascending. */
export function clusterDays<T extends { x: number }>(days: T[], min: number): T[][] {
  const out: T[][] = [];
  for (const d of days) {
    const last = out.at(-1);
    if (last && d.x - last[0]!.x < min) last.push(d);
    else out.push([d]);
  }
  return out;
}
