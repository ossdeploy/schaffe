import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Segmented } from 'antd';
import { useMemo, useState } from 'react';
import type { CustomDeadline } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useCustomDeadlines, useMyDeadlines } from '@/api/deadlines';
import { useFeatures } from '@/api/features';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { chartOf, customDates } from '@/lib/my-deadlines';
import { isoDate } from '@/lib/format';
import { useUrlParams } from '@/lib/url-state';
import { DeadlineChart } from './DeadlineChart';
import { CustomDeadlineDialog, DeadlineTable, type DeadlineRow } from './DeadlineTable';
import { EditDeadlinesDialog } from './EditDeadlinesDialog';
import { tr } from '@/lib/i18n';

/** The company deadlines that apply to the person who is signed in, one calendar year at a time. */
export default function DeadlinesPage() {
  const { data: me } = useMe();
  const personId = me?.personId ?? null;
  const isHr = me?.role === 'schaffe_hr';
  const isOn = useFeatures();
  const company = useMyDeadlines(Boolean(personId));
  const custom = useCustomDeadlines();
  const [params, setParams] = useUrlParams();
  const [editing, setEditing] = useState<'plan' | 'new' | CustomDeadline | null>(null);

  const [growthOn, goalsOn] = [isOn('growth_talks') ?? false, isOn('goals') ?? false];
  const charts = useMemo(() => {
    const on = { performance: true, growth: growthOn, goals: goalsOn, bonus: goalsOn };
    const [own, manager, everyone] = [chartOf('employee', company.data ?? [], on), chartOf('manager', company.data ?? [], on), customDates(custom.data ?? [])];
    const rows: DeadlineRow[] = [
      ...own.map((d) => ({ ...d, whose: 'employee' as const })),
      ...manager.map((d) => ({ ...d, whose: 'manager' as const })),
      ...everyone.map((d) => ({ ...d, whose: 'everyone' as const, custom: custom.data?.find((c) => c.id === d.key) })),
    ];
    return { employee: [...own, ...everyone], manager, rows };
  }, [company.data, custom.data, growthOn, goalsOn]);

  const failed = [company, custom].find((q) => q.isError);
  const today = isoDate();
  const thisYear = today.slice(0, 4);
  const years = [...new Set([thisYear, ...charts.rows.map((d) => d.day.slice(0, 4))])].sort();
  const year = years.find((y) => y === String(params.year)) ?? thisYear;

  return (
    <div className="k-page">
      <PageHeader
        title={tr('Deadlines')}
        subtitle={tr('By when things have to be done')}
        extra={
          isHr && (
            <div className="k-inline-gap">
              <Button icon={<EditOutlined />} onClick={() => setEditing('plan')}>
                {tr('Edit deadlines')}
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
                {tr('New deadline')}
              </Button>
            </div>
          )
        }
      />
      {failed ? (
        <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
      ) : custom.isPending || (personId && company.isPending) ? (
        <CardSkeleton rows={10} />
      ) : (
        <div className="k-stack">
          {years.length > 1 && (
            <div>
              <Segmented aria-label={tr('Year')} value={year} options={years} onChange={(y) => setParams({ year: y === thisYear ? undefined : Number(y) })} />
            </div>
          )}
          {personId ? (
            <DeadlineChart title={tr('As an employee')} company={charts.employee} year={year} today={today} />
          ) : (
            <EmptyState title={tr('No person record')} description={tr('Your account is not linked to a person, so you only see the deadlines for everybody.')} />
          )}
          {charts.manager.length > 0 && <DeadlineChart title={tr('As a manager')} company={charts.manager} year={year} today={today} />}
          <DeadlineTable rows={charts.rows.filter((d) => d.day.startsWith(year))} year={year} onEdit={isHr ? setEditing : undefined} />
        </div>
      )}
      {editing === 'plan' && <EditDeadlinesDialog year={Number(year)} onClose={() => setEditing(null)} />}
      {editing && editing !== 'plan' && <CustomDeadlineDialog deadline={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
