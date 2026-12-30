import { EditOutlined } from '@ant-design/icons';
import { Button, Segmented } from 'antd';
import { useMemo, useState } from 'react';
import { useMe } from '@/api/auth';
import { useMyDeadlines } from '@/api/deadlines';
import { useFeatures } from '@/api/features';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { chartOf } from '@/lib/my-deadlines';
import { isoDate } from '@/lib/format';
import { useUrlParams } from '@/lib/url-state';
import { DeadlineChart } from './DeadlineChart';
import { EditDeadlinesDialog } from './EditDeadlinesDialog';

/** The company deadlines that apply to the person who is signed in, one calendar year at a time. */
export default function DeadlinesPage() {
  const { data: me } = useMe();
  const personId = me?.personId ?? null;
  const isHr = me?.role === 'schaffe_hr';
  const isOn = useFeatures();
  const company = useMyDeadlines(Boolean(personId));
  const [params, setParams] = useUrlParams();
  const [editing, setEditing] = useState(false);

  const [growthOn, goalsOn] = [isOn('growth_talks') ?? false, isOn('goals') ?? false];
  const charts = useMemo(() => {
    const on = { performance: true, growth: growthOn, goals: goalsOn, bonus: goalsOn };
    return { employee: chartOf('employee', company.data ?? [], on), manager: chartOf('manager', company.data ?? [], on) };
  }, [company.data, growthOn, goalsOn]);

  const today = isoDate();
  const thisYear = today.slice(0, 4);
  const years = [...new Set([thisYear, ...[...charts.employee, ...charts.manager].map((d) => d.day.slice(0, 4))])].sort();
  const year = years.find((y) => y === String(params.year)) ?? thisYear;

  return (
    <div className="k-page">
      <PageHeader
        title="Deadlines"
        subtitle="By when things have to be done"
        extra={
          isHr && (
            <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
              Edit deadlines
            </Button>
          )
        }
      />
      {!personId ? (
        <EmptyState title="No person record" description="Your account is not linked to a person, so you have no deadlines." />
      ) : company.error ? (
        <QueryError error={company.error} onRetry={() => void company.refetch()} />
      ) : company.isPending ? (
        <CardSkeleton rows={10} />
      ) : (
        <div className="k-stack">
          {years.length > 1 && (
            <div>
              <Segmented aria-label="Year" value={year} options={years} onChange={(y) => setParams({ year: y === thisYear ? undefined : Number(y) })} />
            </div>
          )}
          <DeadlineChart title="As an employee" company={charts.employee} year={year} today={today} />
          {charts.manager.length > 0 && <DeadlineChart title="As a manager" company={charts.manager} year={year} today={today} />}
        </div>
      )}
      {editing && <EditDeadlinesDialog year={Number(year)} onClose={() => setEditing(false)} />}
    </div>
  );
}
