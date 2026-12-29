import { Link } from '@tanstack/react-router';
import { Card } from 'antd';
import { DEADLINE_PROCESSES, type DeadlineProcess } from '@schaffe/shared';
import { TimeAxis } from '@/components/ui/TimeAxis';
import { clusterDays } from '@/lib/deadlines';
import { fmtDate } from '@/lib/format';
import type { CompanyDate, OwnDate } from '@/lib/my-deadlines';
import { daysBetween } from '@/lib/timeline';

const COLORS: Record<DeadlineProcess, string> = { performance: '#6366f1', growth: '#0891b2', goals: '#10b981', bonus: '#f59e0b' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** percent of the axis below which dots would cover each other */
const DOT = 2.2;

interface Props {
  title: string;
  company: CompanyDate[];
  own: OwnDate[];
  year: string;
  today: string;
  /** day of the opened dot */
  opened: string;
  onOpen: (day: string | undefined) => void;
}

/** One line from January to December: the deadlines of the company written at it, my own talks and trainings as dots. */
export function DeadlineChart({ title, company, own, year, today, opened, onOpen }: Props) {
  const from = `${year}-01-01`;
  const total = daysBetween(from, `${Number(year) + 1}-01-01`);
  const at = (day: string) => (daysBetween(from, day) / total) * 100;

  const days: { date: string; entries: CompanyDate[] }[] = [];
  for (const d of company.filter((x) => x.day.startsWith(year)).sort((a, b) => a.day.localeCompare(b.day))) {
    const last = days.at(-1);
    if (last?.date === d.day) last.entries.push(d);
    else days.push({ date: d.day, entries: [d] });
  }
  const dots = clusterDays(own.filter((d) => d.day.startsWith(year)).map((d) => ({ ...d, x: at(d.day) })), DOT);
  const open = dots.find((c) => c.some((d) => d.day === opened));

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
          color: COLORS[d.entries[0]!.process],
          entries: d.entries.length,
          text: (
            <>
              <div className="k-muted k-tabular">{fmtDate(d.date)}</div>
              {d.entries.map((e) => (
                <div key={e.key} className="k-ptl-detail" title={e.from ? `${fmtDate(e.from)} to ${fmtDate(e.day)}` : undefined}>
                  <b style={{ color: COLORS[e.process] }}>
                    {DEADLINE_PROCESSES[e.process].label} {e.period}
                  </b>{' '}
                  {e.label}
                  {e.from && <span className="k-muted">, from {fmtDate(e.from)}</span>}
                </div>
              ))}
            </>
          ),
        }))}
      >
        {dots.map((c) => {
          const label = c.map((d) => `${fmtDate(d.day)}: ${d.label}`).join('\n');
          return (
            <button key={c[0]!.key} type="button" className="k-ptl-dot" style={{ left: `${c[0]!.x}%` }} title={label} aria-label={label} aria-expanded={c === open} onClick={() => onOpen(c === open ? undefined : c[0]!.day)}>
              {c.length > 1 && c.length}
            </button>
          );
        })}
      </TimeAxis>
      {days.length === 0 && dots.length === 0 && <div className="k-muted">No deadlines in {year}.</div>}
      {open && (
        <div className="k-year-due">
          {open.map((d) => (
            <OwnRow key={d.key} d={d} />
          ))}
        </div>
      )}
    </Card>
  );
}

function OwnRow({ d }: { d: OwnDate }) {
  const content = (
    <>
      <span className="k-ellipsis">
        <span className="k-muted k-tabular">{fmtDate(d.day)}</span> {d.label}
      </span>
      {d.done && <span className="k-due-state">Done{d.doneAt && ` ${fmtDate(d.doneAt)}`}</span>}
    </>
  );
  return d.talkId ? (
    <Link to="/growth-talks/$talkId" params={{ talkId: d.talkId }} className="k-due">
      {content}
    </Link>
  ) : (
    <Link to="/trainings" className="k-due">
      {content}
    </Link>
  );
}
