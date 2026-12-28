import { CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Popconfirm, Segmented, Space, Table, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import type { BonusGoal } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useAcknowledgeBonusGoal, useBonusGoals, useDeleteBonusGoal } from '@/api/bonusGoals';
import { useReports } from '@/api/reporting';
import { BonusGoalDialog, BonusLimitDialog, type BonusGoalTarget } from '@/components/goals/BonusGoalDialogs';
import { PeriodPicker } from '@/components/goals/PeriodPicker';
import { PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, fmtNumber } from '@/lib/format';
import { currentPeriod, parsePeriodKey, periodLabel, type PeriodRef } from '@/lib/okrs';
import { validateGoalsSearch, type GoalsSearch } from '@/lib/search-params';
import { goalsRoute } from '@/router';

type Scope = 'mine' | NonNullable<GoalsSearch['scope']>;

/** The goals of one person and period: weights add up within a period only. */
interface Group {
  id: string;
  first: BonusGoal;
  children: BonusGoal[];
}
type TableRow = Group | BonusGoal;
const isGroup = (r: TableRow): r is Group => 'children' in r;

function groupGoals(goals: BonusGoal[]): Group[] {
  const groups = new Map<string, Group>();
  for (const g of goals) {
    const id = `${g.person_id}:${g.period}:${g.period_start}`;
    const group = groups.get(id);
    if (group) group.children.push(g);
    else groups.set(id, { id, first: g, children: [g] });
  }
  return [...groups.values()];
}

const pct = (n: number) => `${fmtNumber(n)} %`;
/** rounded: 33.33 + 33.33 + 33.34 is 100, also in floating point */
const totalWeight = (goals: BonusGoal[]) => Math.round(goals.reduce((s, g) => s + g.weight, 0) * 1e6) / 1e6;
/** weighted average; null until the weights add up to 100 % and every goal is rated */
const totalAchievement = (goals: BonusGoal[]) =>
  totalWeight(goals) === 100 && goals.every((g) => g.achievement != null) ? goals.reduce((s, g) => s + g.weight * g.achievement!, 0) / 100 : null;

export default function GoalsPage() {
  const search = goalsRoute.useSearch();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const me = useMe().data;
  const reports = useReports(me?.personId ?? '');
  const isManager = (reports.data ?? []).some((r) => r.line_type === 'solid');
  const isHr = me?.role === 'schaffe_hr';
  const scope: Scope = search.scope ?? 'mine';
  const period = parsePeriodKey(search.period) ?? currentPeriod('year');
  const goals = useBonusGoals(period.start, period.end);
  const acknowledge = useAcknowledgeBonusGoal();
  const del = useDeleteBonusGoal();
  const [dialog, setDialog] = useState<BonusGoalTarget | null>(null);
  const [limitOpen, setLimitOpen] = useState(false);

  const update = (patch: Partial<GoalsSearch>) =>
    void navigate({ to: '/goals', search: (prev) => validateGoalsSearch({ ...prev, ...patch }), replace: true });
  const setPeriod = (p: PeriodRef) => update({ period: p.key === currentPeriod('year').key ? undefined : p.key });
  const run = (action: Promise<unknown>, done: string) =>
    action.then(
      () => void message.success(done),
      (e: unknown) => void message.error(e instanceof Error ? e.message : 'Could not save'),
    );

  const groups = useMemo(
    () => groupGoals((goals.data ?? []).filter((g) => scope === 'all' || (scope === 'mine' ? g.person_id === me?.personId : g.can_edit))),
    [goals.data, scope, me?.personId],
  );
  const newButton = isManager && (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => setDialog({ period })}>
      New goal
    </Button>
  );

  return (
    <div className="k-page">
      <PageHeader
        title="Goals"
        subtitle="Goals tied to the bonus: set by the line manager, acknowledged by the employee"
        extra={
          <Space>
            {isHr && <Button onClick={() => setLimitOpen(true)}>Maximum achievement</Button>}
            {newButton}
          </Space>
        }
      />
      <div className="k-filterbar k-goal-bar">
        {(isManager || isHr) && (
          <Segmented<Scope>
            value={scope}
            onChange={(v) => update({ scope: v === 'mine' ? undefined : v })}
            options={[
              { value: 'mine', label: 'My goals' },
              ...(isManager ? [{ value: 'team' as const, label: 'My reports' }] : []),
              ...(isHr ? [{ value: 'all' as const, label: 'Everyone' }] : []),
            ]}
          />
        )}
        <PeriodPicker period={period} onChange={setPeriod} />
      </div>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {goals.error ? (
          <QueryError error={goals.error} onRetry={() => void goals.refetch()} />
        ) : !goals.isPending && groups.length === 0 ? (
          <EmptyState
            title="No goals in this period"
            description={scope === 'mine' ? 'Your line manager sets your goals. They appear here for you to acknowledge.' : undefined}
            action={scope === 'team' && newButton}
          />
        ) : (
          <Table<TableRow>
            key={`${scope}:${period.key}:${groups.length}`} // re-apply the default expansion when the data changes
            rowKey="id"
            size="middle"
            dataSource={groups}
            loading={goals.isPending}
            expandable={{ defaultExpandAllRows: true, indentSize: 12 }}
            pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
            scroll={{ x: 860 }}
            columns={[
              {
                title: 'Goal',
                key: 'goal',
                render: (_, r) =>
                  isGroup(r) ? (
                    <span className="k-goal-title">
                      <PersonLink id={r.first.person_id}>{r.first.person_name}</PersonLink>
                      <Tag variant="filled">{periodLabel(r.first.period, r.first.period_start)}</Tag>
                    </span>
                  ) : (
                    <GoalText goal={r} />
                  ),
              },
              {
                title: 'Weight',
                key: 'weight',
                width: 140,
                render: (_, r) => {
                  if (!isGroup(r)) return <span className="k-tabular">{pct(r.weight)}</span>;
                  const total = totalWeight(r.children);
                  return total === 100 ? (
                    <b className="k-tabular">{pct(total)}</b>
                  ) : (
                    <Tooltip title="The weights must add up to 100 % before the goals can be acknowledged and rated">
                      <Tag color="red">{pct(total)} of 100 %</Tag>
                    </Tooltip>
                  );
                },
              },
              {
                title: 'Achievement',
                key: 'achievement',
                width: 170,
                render: (_, r) => {
                  const value = isGroup(r) ? totalAchievement(r.children) : r.achievement;
                  return (
                    <span className="k-tabular" style={isGroup(r) ? { fontWeight: 600 } : undefined}>
                      {value == null ? '—' : pct(value)} {isGroup(r) && <span className="k-muted">of max. {pct(r.first.max_percent)}</span>}
                    </span>
                  );
                },
              },
              {
                title: 'Acknowledged',
                key: 'ack',
                width: 170,
                render: (_, r) => {
                  if (isGroup(r)) return null;
                  if (r.acknowledged_at) return <span className="k-tabular">{fmtDate(r.acknowledged_at)}</span>;
                  if (r.person_id !== me?.personId) return <Tag color="orange">Waiting</Tag>;
                  const complete = groups.some((x) => x.children.includes(r) && totalWeight(x.children) === 100);
                  return (
                    <Button
                      size="small"
                      type="primary"
                      disabled={!complete}
                      title={complete ? undefined : 'The weights do not add up to 100 % yet'}
                      icon={<CheckOutlined />}
                      loading={acknowledge.isPending && acknowledge.variables?.id === r.id}
                      onClick={() => void run(acknowledge.mutateAsync(r), 'Goal acknowledged')}
                    >
                      Acknowledge
                    </Button>
                  );
                },
              },
              {
                key: 'actions',
                width: 110,
                align: 'right',
                render: (_, r) => {
                  if (isGroup(r))
                    return (
                      r.first.can_edit && (
                        <Button
                          type="text"
                          size="small"
                          icon={<PlusOutlined />}
                          aria-label={`New goal for ${r.first.person_name}`}
                          onClick={() => setDialog({ period, personId: r.first.person_id })}
                        />
                      )
                    );
                  return (
                    r.can_edit && (
                      <span className="k-row-actions">
                        <Button type="text" size="small" icon={<EditOutlined />} aria-label={`Edit ${r.title}`} onClick={() => setDialog({ goal: r })} />
                        <Popconfirm
                          title="Delete this goal?"
                          description={r.acknowledged_at ? `${r.person_name} has already acknowledged it.` : undefined}
                          okText="Delete"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => run(del.mutateAsync(r.id), 'Goal deleted')}
                        >
                          <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`Delete ${r.title}`} />
                        </Popconfirm>
                      </span>
                    )
                  );
                },
              },
            ]}
          />
        )}
      </Card>
      <BonusGoalDialog target={dialog} onClose={() => setDialog(null)} />
      <BonusLimitDialog open={limitOpen} onClose={() => setLimitOpen(false)} />
    </div>
  );
}

function GoalText({ goal }: { goal: BonusGoal }) {
  return (
    <div style={{ display: 'inline-block', verticalAlign: 'top', maxWidth: 'calc(100% - 48px)' }}>
      <div style={{ fontWeight: 550 }}>{goal.title}</div>
      {goal.description && (
        <div className="k-muted" style={{ whiteSpace: 'pre-wrap' }}>
          {goal.description}
        </div>
      )}
      {goal.okrs.length > 0 && (
        <Space size={8} wrap>
          {goal.okrs.map((o) => (
            <Tooltip key={o.id} title={o.title}>
              <Link to="/okrs/$okrId" params={{ okrId: o.id }} className="k-link k-mono">
                {o.key}
              </Link>
            </Tooltip>
          ))}
        </Space>
      )}
    </div>
  );
}
