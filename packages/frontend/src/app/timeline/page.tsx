import { EditOutlined } from '@ant-design/icons';
import { Button, Segmented } from 'antd';
import { useMemo, useState } from 'react';
import { useMe } from '@/api/auth';
import { useMyDeadlines } from '@/api/deadlines';
import { useFeatures } from '@/api/features';
import { useMyTrainings } from '@/api/trainings';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { useDeadlines } from '@/app/growth-talks/useDeadlines';
import { chartOf, type OwnDate } from '@/lib/my-deadlines';
import { isoDate } from '@/lib/format';
import { useUrlParams } from '@/lib/url-state';
import { DeadlineChart } from './DeadlineChart';
import { EditDeadlinesDialog } from './EditDeadlinesDialog';

/** Every deadline of the person who is signed in, one calendar year at a time. */
export default function TimelinePage() {
  const { data: me } = useMe();
  const personId = me?.personId ?? null;
  const isHr = me?.role === 'schaffe_hr';
  const isOn = useFeatures();
  const company = useMyDeadlines(Boolean(personId));
  const talks = useDeadlines(personId);
  const trainings = useMyTrainings(personId);
  const [params, setParams] = useUrlParams();
  const [editing, setEditing] = useState(false);

  const [growthOn, goalsOn, trainingsOn] = [isOn('growth_talks') ?? false, isOn('goals') ?? false, isOn('trainings') ?? false];
  const charts = useMemo(() => {
    const on = { performance: true, growth: growthOn, goals: goalsOn, bonus: goalsOn };
    const own: OwnDate[] = [
      ...(growthOn ? talks.deadlines.map((d) => ({ key: d.key, day: d.day, label: d.label, done: d.state === 'done', doneAt: d.doneAt, asManager: d.asHost, talkId: d.talkId })) : []),
      ...(trainingsOn ? (trainings.data ?? []).map((t) => ({ key: t.id, day: t.due_on, label: `Training: ${t.training_title}`, done: t.completed_on !== null, doneAt: t.completed_on, asManager: false })) : []),
    ];
    return { employee: chartOf('employee', company.data ?? [], own, on), manager: chartOf('manager', company.data ?? [], own, on) };
  }, [company.data, talks.deadlines, trainings.data, growthOn, goalsOn, trainingsOn]);

  const today = isoDate();
  const thisYear = today.slice(0, 4);
  const all = [...charts.employee.company, ...charts.employee.own, ...charts.manager.company, ...charts.manager.own];
  const years = [...new Set([thisYear, ...all.map((d) => d.day.slice(0, 4))])].sort();
  const linkedDay = String(params.date ?? '');
  const year = years.find((y) => y === String(params.year)) ?? years.find((y) => linkedDay.startsWith(y)) ?? thisYear;
  const error = company.error ?? talks.error ?? trainings.error;
  const pending = company.isPending || talks.isPending || trainings.isPending;
  const chart = { year, today, opened: linkedDay, onOpen: (date: string | undefined) => setParams({ date }) };

  return (
    <div className="k-page">
      <PageHeader
        title="Timeline"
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
      ) : error ? (
        <QueryError error={error} onRetry={() => (talks.error ? talks.refetch() : void Promise.all([company.refetch(), trainings.refetch()]))} />
      ) : pending ? (
        <CardSkeleton rows={10} />
      ) : (
        <div className="k-stack">
          {years.length > 1 && (
            <div>
              <Segmented aria-label="Year" value={year} options={years} onChange={(y) => setParams({ year: y === thisYear ? undefined : Number(y), date: undefined })} />
            </div>
          )}
          <DeadlineChart title="As an employee" {...charts.employee} {...chart} />
          {(charts.manager.company.length > 0 || charts.manager.own.length > 0) && <DeadlineChart title="As a manager" {...charts.manager} {...chart} />}
        </div>
      )}
      {editing && <EditDeadlinesDialog year={Number(year)} onClose={() => setEditing(false)} />}
    </div>
  );
}
