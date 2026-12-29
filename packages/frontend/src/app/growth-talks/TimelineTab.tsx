import { Link } from '@tanstack/react-router';
import { Card, Segmented } from 'antd';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, isoDate } from '@/lib/format';
import type { Deadline } from '@/lib/growth-deadlines';
import { useUrlParams } from '@/lib/url-state';
import { useDeadlines } from './useDeadlines';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One calendar year as a line with a dot for every deadline day; a click shows what is due and when it was done. `?year=` is the year, `?date=` the opened day. */
export function TimelineTab({ personId }: { personId: string | null }) {
  const { deadlines, error, isPending, refetch } = useDeadlines(personId);
  const [params, setParams] = useUrlParams();

  if (!personId) return <EmptyState title="No person record" description="Your account is not linked to a person, so you have no due dates." />;
  if (error) return <QueryError error={error} onRetry={refetch} />;
  if (isPending) return <CardSkeleton rows={10} />;

  const today = isoDate();
  // sorted by day, so the days of a month are in order
  const byDay = new Map<string, Deadline[]>();
  for (const d of deadlines) byDay.set(d.day, [...(byDay.get(d.day) ?? []), d]);
  const days = [...byDay.keys()];
  const years = [...new Set([today.slice(0, 4), ...days.map((d) => d.slice(0, 4))])].sort();
  const opened = byDay.get(String(params.date));
  // a link to a day opens its year
  const year = years.find((y) => y === String(params.year)) ?? (opened ? String(params.date).slice(0, 4) : today.slice(0, 4));

  return (
    <div className="k-stack">
      <Card
        className="k-card"
        title={year}
        extra={years.length > 1 && <Segmented aria-label="Year" value={year} options={years} onChange={(y) => setParams({ year: y === today.slice(0, 4) ? undefined : y, date: undefined })} />}
      >
        <div className="k-year-scroll">
          <ol className="k-year">
            {MONTHS.map((name, i) => {
              const month = `${year}-${String(i + 1).padStart(2, '0')}`;
              return (
                <li key={month} className={month === today.slice(0, 7) ? 'is-now' : undefined}>
                  <div className="k-year-dots">
                    {days
                      .filter((d) => d.startsWith(month))
                      .map((day) => {
                        const label = `${fmtDate(day)}: ${byDay.get(day)!.map((d) => d.label).join(', ')}`;
                        return (
                          <button key={day} type="button" className="k-year-dot" title={label} aria-label={label} aria-expanded={day === params.date} onClick={() => setParams({ date: day === params.date ? undefined : day })}>
                            <span className="k-year-mark" />
                          </button>
                        );
                      })}
                  </div>
                  <span className="k-year-month">{name}</span>
                </li>
              );
            })}
          </ol>
        </div>
        {opened && String(params.date).startsWith(year) && (
          <div className="k-year-due">
            <strong>{fmtDate(String(params.date))}</strong>
            {opened.map((d) => (
              <Link key={d.key} to="/growth-talks/$talkId" params={{ talkId: d.talkId }} className="k-due">
                <span className="k-ellipsis">{d.label}</span>
                {d.state === 'done' && <span className="k-due-state">Done{d.doneAt && ` ${fmtDate(d.doneAt)}`}</span>}
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
