import { AimOutlined, BranchesOutlined, LeftOutlined, PlusOutlined, RightOutlined, RiseOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Button, Card, DatePicker, Segmented, Space } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import type { Goal, GoalPeriod } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useGoalsInRange } from '@/api/goals';
import { GoalDialog, type GoalDialogTarget } from '@/components/goals/GoalDialog';
import { GoalTable } from '@/components/goals/GoalTable';
import { KpiTile } from '@/components/ui/KpiTile';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, QueryError } from '@/components/ui/states';
import { isoDate } from '@/lib/format';
import { currentPeriod, parsePeriodKey, periodFrom, periodLabel, shiftPeriod, type PeriodRef } from '@/lib/goals';
import { validateGoalsSearch, type GoalsSearch } from '@/lib/search-params';
import { goalsRoute } from '@/router';

type Scope = 'mine' | 'team' | 'all';
const PICKER_FORMAT: Record<GoalPeriod, string> = { year: 'YYYY', quarter: 'YYYY-[Q]Q', month: 'MMM YYYY' };

/** Team = what the database says I manage: goals of my reports (any depth) and of units I lead or that are below them. */
const inScope = (g: Goal, scope: Scope, me: string | null | undefined) =>
  scope === 'all' ||
  (scope === 'mine' ? me != null && g.owner_person_id === me : g.my_access === 'manager' || (g.owner_kind === 'org_unit' && g.my_access === 'owner'));

export default function GoalsPage() {
  const search = goalsRoute.useSearch();
  const navigate = useNavigate();
  const me = useMe().data;
  const period = parsePeriodKey(search.period) ?? currentPeriod();
  const scope: Scope = search.scope ?? 'mine';
  const goals = useGoalsInRange(period.start, period.end);
  const [dialog, setDialog] = useState<GoalDialogTarget | null>(null);

  const update = (patch: Partial<GoalsSearch>) =>
    void navigate({ to: '/goals', search: (prev) => validateGoalsSearch({ ...prev, ...patch }), replace: true });
  const today = isoDate();
  const setPeriod = (p: PeriodRef) => update({ period: p.key === currentPeriod().key ? undefined : p.key });

  const rows = useMemo(() => (goals.data ?? []).filter((g) => inScope(g, scope, me?.personId)), [goals.data, scope, me?.personId]);
  const kpi = useMemo(() => {
    const withProgress = rows.filter((g) => g.progress != null && g.status !== 'cancelled');
    return {
      count: rows.length,
      progress: withProgress.length ? Math.round((withProgress.reduce((s, g) => s + g.progress!, 0) / withProgress.length) * 100) : 0,
      aligned: rows.length ? Math.round((rows.filter((g) => g.parent_id).length / rows.length) * 100) : 0,
    };
  }, [rows]);

  return (
    <div className="k-page">
      <PageHeader
        title="Goals & OKRs"
        subtitle="Objectives with measurable key results — aligned from the company down to each person"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setDialog({ period })}>
            New goal
          </Button>
        }
      />
      <div className="k-filterbar k-goal-bar">
        <Segmented<Scope>
          value={scope}
          onChange={(v) => update({ scope: v === 'mine' ? undefined : v })}
          options={[
            { value: 'mine', label: 'My goals' },
            { value: 'team', label: 'My team' },
            { value: 'all', label: 'All visible' },
          ]}
        />
        <div className="k-filterbar-right">
          <Segmented<GoalPeriod>
            value={period.period}
            onChange={(v) => setPeriod(periodFrom(v, period.start <= today && period.end >= today ? today : period.start))}
            options={[
              { value: 'year', label: 'Year' },
              { value: 'quarter', label: 'Quarter' },
              { value: 'month', label: 'Month' },
            ]}
          />
          <Space.Compact>
            <Button icon={<LeftOutlined />} onClick={() => setPeriod(shiftPeriod(period, -1))} aria-label="Previous period" />
            <DatePicker
              picker={period.period}
              value={dayjs(period.start)}
              format={PICKER_FORMAT[period.period]}
              allowClear={false}
              onChange={(d) => d && setPeriod(periodFrom(period.period, d.format('YYYY-MM-DD')))}
              style={{ width: 120 }}
            />
            <Button icon={<RightOutlined />} onClick={() => setPeriod(shiftPeriod(period, 1))} aria-label="Next period" />
          </Space.Compact>
        </div>
      </div>

      <div className="k-kpis">
        <KpiTile label="Goals" value={kpi.count} icon={<AimOutlined />} accent="#4f46e5" loading={goals.isPending} hint={periodLabel(period.period, period.start)} />
        <KpiTile label="Average progress" value={kpi.progress} suffix="%" icon={<RiseOutlined />} accent="#16a34a" loading={goals.isPending} hint="of goals with key results" />
        <KpiTile label="Aligned" value={kpi.aligned} suffix="%" icon={<BranchesOutlined />} accent="#0891b2" loading={goals.isPending} hint="contribute to a goal above" />
      </div>

      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {goals.error ? (
          <QueryError error={goals.error} onRetry={() => void goals.refetch()} />
        ) : !goals.isPending && rows.length === 0 ? (
          <EmptyState
            title={scope === 'mine' ? 'No goals for this period yet' : scope === 'team' ? 'No team goals you manage in this period' : 'No visible goals in this period'}
            description={scope === 'mine' ? 'Set an objective and a few measurable key results — and align it to a team goal.' : undefined}
            action={
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setDialog({ period })}>
                New goal
              </Button>
            }
          />
        ) : (
          <GoalTable goals={rows} loading={goals.isPending} showParent expandAll={scope !== 'all'} />
        )}
      </Card>
      <GoalDialog target={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
