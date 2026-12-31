import { Card } from 'antd';
import { DEADLINE_PROCESSES, type DeadlineProcess } from '@schaffe/shared';
import { TimeAxis } from '@/components/ui/TimeAxis';
import { fmtDate } from '@/lib/format';
import type { CompanyDate } from '@/lib/my-deadlines';
import { daysBetween } from '@/lib/timeline';
import { tr } from '@/lib/i18n';

const COLORS: Record<DeadlineProcess, string> = { performance: '#6366f1', growth: '#0891b2', goals: '#10b981', bonus: '#f59e0b' };
const colorOf = (d: CompanyDate) => (d.process ? COLORS[d.process] : '#db2777');
const MONTHS = [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')];

interface Props {
  title: string;
  company: CompanyDate[];
  year: string;
  today: string;
}

/** One line from January to December: the deadlines of the company written at it. */
export function DeadlineChart({ title, company, year, today }: Props) {
  const from = `${year}-01-01`;
  const total = daysBetween(from, `${Number(year) + 1}-01-01`);
  const at = (day: string) => (daysBetween(from, day) / total) * 100;

  const days: { date: string; entries: CompanyDate[] }[] = [];
  for (const d of company.filter((x) => x.day.startsWith(year)).sort((a, b) => a.day.localeCompare(b.day))) {
    const last = days.at(-1);
    if (last?.date === d.day) last.entries.push(d);
    else days.push({ date: d.day, entries: [d] });
  }

  return (
    <Card className="k-card" title={title}>
      <TimeAxis
        ariaLabel={`${title}, ${year}`}
        today={today}
        todayX={today.startsWith(year) ? at(today) : null}
        ticks={MONTHS.map((label, i) => {
          const date = `${year}-${String(i + 1).padStart(2, '0')}-01`;
          return { date, label, x: at(date) };
        })}
        days={days.map((d) => ({
          date: d.date,
          x: at(d.date),
          color: colorOf(d.entries[0]!),
          entries: d.entries.length,
          text: (
            <>
              <div className="k-muted k-tabular">{fmtDate(d.date)}</div>
              {d.entries.map((e) => (
                <div key={e.key} className="k-ptl-detail" title={e.from ? tr('{from} to {day}', { from: fmtDate(e.from), day: fmtDate(e.day) }) : undefined}>
                  <b style={{ color: colorOf(e) }}>{e.process ? `${tr(DEADLINE_PROCESSES[e.process].label)} ${e.period}` : e.label}</b> {e.process && e.label}
                  {e.from && <span className="k-muted">{tr(', from {from}', { from: fmtDate(e.from) })}</span>}
                </div>
              ))}
            </>
          ),
        }))}
      />
      {days.length === 0 && <div className="k-muted">{tr('No deadlines in {year}.', { year })}</div>}
    </Card>
  );
}
