/** Timeline tab of a person: one line with the changes annotated above and below, and the same events as a table. */
import { Card, Tag } from 'antd';
import { useMemo, type CSSProperties } from 'react';
import type { Person } from '@schaffe/shared';
import { usePersonAttributes } from '@/api/attributes';
import { usePersonMemberships } from '@/api/memberships';
import { useManagers } from '@/api/reporting';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { isoDate, relativeDays } from '@/lib/format';
import { addDays, axisTicks, buildTimeline, daysBetween, placeAnnotations, type Timeline, type TimelineEvent, type TimelineKind } from '@/lib/timeline';

const KINDS: Record<TimelineKind, { label: string; color: string; tag: string }> = {
  start: { label: 'Start', color: '#10b981', tag: 'green' },
  end: { label: 'Leaves', color: '#f43f5e', tag: 'red' },
  retirement: { label: 'Retirement', color: '#f59e0b', tag: 'gold' },
  leave: { label: 'Parental leave', color: '#ec4899', tag: 'magenta' },
  absence: { label: 'Out of office', color: '#64748b', tag: 'default' },
  capacity: { label: 'Capacity', color: '#6366f1', tag: 'geekblue' },
  unit: { label: 'Org unit', color: '#0891b2', tag: 'cyan' },
  manager: { label: 'Manager', color: '#8b5cf6', tag: 'purple' },
};

export function PersonTimeline({ p }: { p: Person }) {
  const attributes = usePersonAttributes(p.id);
  const memberships = usePersonMemberships(p.id);
  const managers = useManagers(p.id);
  const today = isoDate();
  const timeline = useMemo(
    () => attributes.data && memberships.data && managers.data && buildTimeline(p, attributes.data, memberships.data, managers.data, today),
    [p, attributes.data, memberships.data, managers.data, today],
  );

  const error = attributes.error ?? memberships.error ?? managers.error;
  if (error) return <QueryError error={error} onRetry={() => void Promise.all([attributes.refetch(), memberships.refetch(), managers.refetch()])} />;
  if (!timeline)
    return (
      <Card className="k-card">
        <CardSkeleton rows={6} />
      </Card>
    );
  return (
    <>
      <Card className="k-card" title="Timeline">
        <Chart t={timeline} today={today} endDate={p.end_date} />
        <div className="k-muted k-tl-note">Planned changes, absences and their reasons are visible only to the person, the line managers above them and HR. Colleagues see at most “Out of office” while somebody is absent.</div>
      </Card>
      <Card className="k-card" title={`Events · ${timeline.events.length}`} styles={{ body: { padding: 0 } }}>
        <UrlTable<TimelineEvent>
          rowKey="key"
          size="small"
          pagination={false}
          dataSource={timeline.events}
          rowClassName={(e) => (e.date > today ? 'k-tl-future' : '')}
          scroll={{ x: 560 }}
          columns={[
            {
              title: 'Date',
              dataIndex: 'date',
              width: 120,
              sorter: (a, b) => a.date.localeCompare(b.date),
              render: (d: string) => <span className="k-tabular">{d}</span>,
            },
            {
              title: 'Event',
              key: 'kind',
              width: 200,
              render: (_, e) => (
                <>
                  <Tag variant="filled" color={KINDS[e.kind].tag}>
                    {KINDS[e.kind].label}
                  </Tag>
                  {e.date > today && <Planned />}
                </>
              ),
            },
            { title: 'Details', key: 'detail', render: (_, e) => e.detail || <span className="k-muted">—</span> },
            { title: '', key: 'when', width: 150, align: 'right', render: (_, e) => <span className="k-muted">{relativeDays(e.date)}</span> },
          ]}
        />
      </Card>
    </>
  );
}

const Planned = () => <span className="k-ptl-planned">Planned</span>;

/** Share of the axis one annotation needs at the smallest chart width; matches `.k-ptl` in globals.css. */
const ANNOTATION_WIDTH = 28;

function Chart({ t, today, endDate }: { t: Timeline; today: string; endDate: string | null }) {
  const total = daysBetween(t.from, t.to);
  const at = (date: string) => (daysBetween(t.from, date) / total) * 100;
  const showToday = today >= t.from && today <= t.to && (!endDate || endDate >= today);

  // changes of the same day share one annotation
  const days: { date: string; x: number; events: TimelineEvent[] }[] = [];
  for (const e of t.events) {
    const x = e.kind === 'retirement' && t.retirementOffScale ? 100 : at(e.date);
    const last = days.at(-1);
    if (last?.date === e.date) last.events.push(e);
    else days.push({ date: e.date, x, events: [e] });
  }
  const places = placeAnnotations(days.map((d) => d.x), ANNOTATION_WIDTH);
  const rowHeight = (n: number) => 28 + 51 * n;
  /** distance from the line to the outer end of a level */
  const reach = (side: 'top' | 'bottom', level: number) => {
    let height = 0;
    for (let l = 0; l <= level; l++) height += Math.max(0, ...days.filter((_, i) => places[i]!.side === side && places[i]!.level === l).map((d) => rowHeight(d.events.length)));
    return height;
  };
  const hasFuture = showToday && days.some((d) => d.date > today);
  const maxReach = (side: 'top' | 'bottom') => reach(side, Math.max(-1, ...places.filter((p) => p.side === side).map((p) => p.level)));

  return (
    <div className="k-ptl-scroll">
      <div className="k-ptl" role="group" aria-label="Timeline, listed as a table below" style={{ paddingTop: maxReach('top') + 12, paddingBottom: maxReach('bottom') + 48 }}>
        <div className="k-ptl-axis">
          {hasFuture && <span className="k-ptl-axis-future" style={{ left: `${at(today)}%` }} />}
          {axisTicks(t.from, t.to).map((tick) => (
            <span key={tick.date} className="k-ptl-tick" style={{ left: `${at(tick.date)}%` }} />
          ))}
          {t.spans
            .filter((s) => s.lane === 'leave' || s.lane === 'absence')
            .map((s) => {
              const left = at(s.from);
              const right = Math.min(100, at(addDays(s.to ?? endDate ?? t.to, 1)));
              return <span key={`${s.lane}-${s.from}`} className={`k-ptl-leave${s.from > today ? ' is-future' : ''}`} style={{ left: `${left}%`, width: `${right - left}%`, '--c': KINDS[s.lane].color } as CSSProperties} />;
            })}
          {days.map((d, i) => {
            const { side, level } = places[i]!;
            return (
              <div key={d.date} className={`k-ptl-event is-${side}${d.date > today ? ' is-future' : ''}`} style={{ left: `${d.x}%`, height: reach(side, level), '--c': KINDS[d.events[0]!.kind].color } as CSSProperties}>
                <div className="k-ptl-text">
                  <div className="k-muted k-tabular">
                    {d.date}
                    {d.x === 100 && t.retirementOffScale && ' ⇥'}
                    {d.date > today && <Planned />}
                  </div>
                  {d.events.map((e) => (
                    <div key={e.key} className="k-ptl-detail" title={e.detail || undefined}>
                      <b style={{ color: KINDS[e.kind].color }}>{KINDS[e.kind].label}</b> {e.detail}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {showToday && <span className="k-ptl-today" style={{ left: `${at(today)}%` }} />}
        </div>
        <div className="k-ptl-labels" aria-hidden>
          {axisTicks(t.from, t.to).map((tick) => (
            <span key={tick.date} style={{ left: `${at(tick.date)}%` }}>
              {tick.label}
            </span>
          ))}
          {showToday && (
            <span className="is-today" style={{ left: `${at(today)}%` }}>
              Today
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
