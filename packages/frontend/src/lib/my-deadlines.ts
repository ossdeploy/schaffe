/** Sorts the company deadlines that apply to a person into the two charts of /deadlines. */
import type { DeadlineProcess, MyDeadline } from '@schaffe/shared';
import { DEADLINE_STEPS } from '@schaffe/shared';
import { tr } from './i18n.ts';

/** Set by HR for a level: written on the chart. */
export interface CompanyDate {
  key: string;
  day: string;
  from: string | null;
  process: DeadlineProcess;
  label: string;
  period: number;
}

/** What I do about myself is in one chart, what I do for my reports in the other. */
export function chartOf(chart: 'employee' | 'manager', company: MyDeadline[], on: Record<DeadlineProcess, boolean>): CompanyDate[] {
  return company
    .filter((d) => {
      const { process, who } = DEADLINE_STEPS[d.step];
      return on[process] && (d.about === 'me') === (chart === 'employee') && (who === 'both' || who === chart);
    })
    .map((d) => ({ key: `${d.period}:${d.step}`, day: d.due_on, from: d.starts_on, process: DEADLINE_STEPS[d.step].process, label: tr(DEADLINE_STEPS[d.step].label), period: d.period }));
}
