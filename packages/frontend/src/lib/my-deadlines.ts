/** Sorts the deadlines of a person into the two charts of /timeline. */
import type { DeadlineProcess, MyDeadline } from '@schaffe/shared';
import { DEADLINE_STEPS } from '@schaffe/shared';

/** Set by HR for a level: written on the chart. */
export interface CompanyDate {
  key: string;
  day: string;
  from: string | null;
  process: DeadlineProcess;
  label: string;
  period: number;
}

/** A date of my own talks and trainings: a dot. */
export interface OwnDate {
  key: string;
  day: string;
  label: string;
  done: boolean;
  doneAt?: string | null;
  asManager: boolean;
  talkId?: string;
}

/** What I do about myself is in one chart, what I do for my reports in the other. */
export function chartOf(chart: 'employee' | 'manager', company: MyDeadline[], own: OwnDate[], on: Record<DeadlineProcess, boolean>): { company: CompanyDate[]; own: OwnDate[] } {
  return {
    company: company
      .filter((d) => {
        const { process, who } = DEADLINE_STEPS[d.step];
        return on[process] && (d.about === 'me') === (chart === 'employee') && (who === 'both' || who === chart);
      })
      .map((d) => ({ key: `${d.period}:${d.step}`, day: d.due_on, from: d.starts_on, process: DEADLINE_STEPS[d.step].process, label: DEADLINE_STEPS[d.step].label, period: d.period })),
    own: own.filter((d) => d.asManager === (chart === 'manager')).sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label)),
  };
}
