import { CheckOutlined, CopyOutlined, DeleteOutlined, DesktopOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Popconfirm, Segmented, Select, Space, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import type { BonusGoal } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useMyDeadlines } from '@/api/deadlines';
import { useFeatures } from '@/api/features';
import { useAcknowledgeBonusGoals, useBonusGoals, useDeleteBonusGoal, useGoalPeriods, useGoalTalks, useNextGoalTalk, useOpenedPeriods, useOpenPeriod, useRemovePeriod } from '@/api/bonusGoals';
import { useReports } from '@/api/reporting';
import { AssignGoalDialog, BonusGoalDialog, BonusLimitDialog, type AssignGoalTarget, type BonusGoalTarget } from '@/components/goals/BonusGoalDialogs';
import { NewPeriodDialog } from '@/components/goals/NewPeriodDialog';
import { PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, fmtNumber, isoDate } from '@/lib/format';
import { CADENCE_META } from '@/lib/growth';
import { goalTalk, TALK_CADENCE, type GoalTalk } from '@/lib/goal-talk';
import { parsePeriodKey, periodFrom, periodLabel, type PeriodRef } from '@/lib/okrs';
import { validateGoalsSearch, type GoalsSearch } from '@/lib/search-params';
import { goalsRoute } from '@/router';

type Scope = 'mine' | NonNullable<GoalsSearch['scope']>;

/** The goals of one person and period: weights add up within a period only. */
interface Group {
  id: string;
  personId: string;
  personName: string;
  /** null: a report without goals in this period */
  first: BonusGoal | null;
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
    else groups.set(id, { id, personId: g.person_id, personName: g.person_name, first: g, children: [g] });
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
  const meeting = search.meeting;
  const scope: Scope = meeting ? 'team' : (search.scope ?? 'mine');
  const withGoals = useGoalPeriods();
  const opened = useOpenedPeriods();
  const periods = useMemo(() => {
    const rows = (withGoals.data ?? []).filter((g) => scope === 'all' || (scope === 'mine' ? g.person_id === me?.personId : g.can_edit));
    const all = [...rows, ...(scope === 'team' ? (opened.data ?? []) : [])].map((g) => periodFrom(g.period, g.period_start));
    return [...new Map(all.map((p) => [p.key, p])).values()].sort((a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end));
  }, [withGoals.data, opened.data, scope, me?.personId]);
  const today = isoDate();
  const linked = parsePeriodKey(search.period);
  // without a period in the URL: the longest current one, else the latest
  const period: PeriodRef | undefined = linked ?? periods.filter((p) => p.start <= today && p.end >= today).sort((a, b) => b.end.localeCompare(a.end))[0] ?? periods[0];
  const goals = useBonusGoals(period);
  const talksOn = useFeatures()('growth_talks') ?? false;
  const talks = useGoalTalks(period?.start.slice(0, 4), talksOn);
  const nextTalk = useNextGoalTalk(me?.personId, talksOn && scope === 'mine');
  const setBy = useMyDeadlines(scope === 'mine').data?.find((d) => d.about === 'me' && d.step === 'goals_set' && d.due_on >= today);
  const openPeriod = useOpenPeriod();
  const removePeriod = useRemovePeriod();
  const acknowledge = useAcknowledgeBonusGoals();
  const del = useDeleteBonusGoal();
  const [dialog, setDialog] = useState<BonusGoalTarget | null>(null);
  const [assign, setAssign] = useState<AssignGoalTarget | null>(null);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const [expanded, setExpanded] = useState<Partial<Record<Scope, string[]>>>({});

  const update = (patch: Partial<GoalsSearch>) =>
    void navigate({ to: '/goals', search: (prev) => validateGoalsSearch({ ...prev, ...patch }), replace: true });
  const run = (action: Promise<unknown>, done: string) =>
    action.then(
      () => void message.success(done),
      (e: unknown) => void message.error(e instanceof Error ? e.message : 'Could not save'),
    );

  const createPeriod = async (p: PeriodRef) => {
    try {
      if (!periods.some((x) => x.key === p.key)) await openPeriod.mutateAsync(p);
      setPeriodOpen(false);
      update({ period: p.key });
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save');
    }
  };

  const groups = useMemo(() => {
    const filled = groupGoals((goals.data ?? []).filter((g) => (!meeting || g.person_id === meeting) && (scope === 'all' || (scope === 'mine' ? g.person_id === me?.personId : g.can_edit))));
    if (scope !== 'team' || !goals.data) return filled;
    // reports without goals are listed too: their row is where the first goal is added
    const without = (reports.data ?? [])
      .filter((r) => r.line_type === 'solid' && (!meeting || r.person_id === meeting) && !filled.some((g) => g.personId === r.person_id))
      .map((r): Group => ({ id: r.person_id, personId: r.person_id, personName: r.person_name, first: null, children: [] }));
    return [...filled, ...without].sort((a, b) => a.personName.localeCompare(b.personName));
  }, [goals.data, reports.data, meeting, scope, me?.personId]);
  /** the same goal of other employees, as far as the caller sees them */
  const copiesOf = (g: BonusGoal) => (goals.data ?? []).filter((x) => x.shared_id === g.shared_id && x.id !== g.id);
  const editableCopiesOf = (g: BonusGoal) => copiesOf(g).filter((x) => x.can_edit);

  // one's own goals are open, the list of other people starts closed
  const open = meeting ? groups.map((g) => g.id) : expanded[scope] ?? (scope === 'mine' ? groups.map((g) => g.id) : []);
  const allOpen = groups.every((g) => !g.first || open.includes(g.id));

  const newPeriodButton = (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => setPeriodOpen(true)}>
      New reporting period
    </Button>
  );
  const error = withGoals.error ?? opened.error ?? goals.error;
  const loading = withGoals.isPending || opened.isPending || (Boolean(period) && goals.isPending);

  return (
    <div className="k-page">
      <PageHeader
        title={meeting ? `Goals of ${(reports.data ?? []).find((r) => r.person_id === meeting)?.person_name ?? '…'}` : 'Goals'}
        subtitle="Goals tied to the bonus: set by the line manager, acknowledged by the employee"
        extra={
          <Space>
            {meeting && (
              <Popconfirm
                title="End the meeting?"
                description="The goals of all your reports appear. Stop sharing your screen first."
                okText="End"
                onConfirm={() => update({ meeting: undefined, scope: 'team' })}
              >
                <Button>End meeting</Button>
              </Popconfirm>
            )}
            {scope === 'team' && !meeting && newPeriodButton}
            {isHr && !meeting && <Button onClick={() => setLimitOpen(true)}>Achievement range</Button>}
          </Space>
        }
      />
      <div className="k-filterbar k-goal-bar">
        {(isManager || isHr) && !meeting && (
          <Segmented<Scope>
            value={scope}
            onChange={(v) => update({ scope: v === 'mine' ? undefined : v, period: undefined })}
            options={[
              { value: 'mine', label: 'My goals' },
              ...(isManager ? [{ value: 'team' as const, label: 'My reports' }] : []),
              ...(isHr ? [{ value: 'all' as const, label: 'Everyone' }] : []),
            ]}
          />
        )}
        {period && (
          <Select
            aria-label="Reporting period"
            value={period.key}
            onChange={(key) => update({ period: key })}
            options={(periods.some((p) => p.key === period.key) ? periods : [period, ...periods]).map((p) => ({ value: p.key, label: periodLabel(p.period, p.start) }))}
            style={{ minWidth: 120 }}
          />
        )}
        {scope === 'team' && !meeting && period && goals.data && groups.every((g) => !g.first) && opened.data?.some((p) => periodFrom(p.period, p.period_start).key === period.key) && (
          <Button onClick={() => void run(removePeriod.mutateAsync(period).then(() => update({ period: undefined })), 'Period removed')}>Remove {periodLabel(period.period, period.start)}</Button>
        )}
        {scope !== 'mine' && !meeting && groups.some((g) => g.first) && (
          <Button onClick={() => setExpanded((e) => ({ ...e, [scope]: allOpen ? [] : groups.map((g) => g.id) }))}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>
        )}
      </div>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {error ? (
          <QueryError error={error} onRetry={() => void Promise.all([withGoals.refetch(), opened.refetch(), ...(period ? [goals.refetch()] : [])])} />
        ) : !loading && !period && scope === 'team' ? (
          <EmptyState title="No reporting period yet" description="Create one, for example 2026 or Q1 2026, and set the goals of your reports in it." action={newPeriodButton} />
        ) : !loading && (!period || groups.length === 0) ? (
          scope === 'mine' ? (
            <EmptyState
              title="No goals yet"
              description={
                <>
                  Your line manager has not set your goals yet. They will appear here once that is done.
                  {setBy ? (
                    <div>
                      The goals for {setBy.period} are due by {fmtDate(setBy.due_on)}.
                    </div>
                  ) : nextTalk.data && (
                    <div>
                      Your {CADENCE_META[nextTalk.data.cadence!].label.toLowerCase()} talk is planned for{' '}
                      <Link to="/growth-talks/$talkId" params={{ talkId: nextTalk.data.id }} className="k-link">
                        {fmtDate(nextTalk.data.scheduled_at)}
                      </Link>
                      .
                    </div>
                  )}
                </>
              }
            />
          ) : (
            <EmptyState title="No goals in this period" />
          )
        ) : (
          <UrlTable<TableRow>
            rowKey="id"
            rowClassName={(r) => (isGroup(r) && !r.first ? 'k-no-children' : '')}
            size="middle"
            dataSource={groups}
            loading={loading}
            expandable={{ expandedRowKeys: open, onExpandedRowsChange: (keys) => setExpanded((e) => ({ ...e, [scope]: keys.map(String) })), indentSize: 12, ...(meeting && { expandIcon: () => null }) }}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
            scroll={{ x: 1000 }}
            columns={[
              {
                title: 'Goal',
                key: 'goal',
                render: (_, r) =>
                  isGroup(r) ? (
                    <span className="k-goal-title">
                      {meeting ? <b>{r.personName}</b> : <PersonLink id={r.personId}>{r.personName}</PersonLink>}
                      {!r.first && <span className="k-muted">No goals yet</span>}
                      {r.first && totalWeight(r.children) !== 100 && (
                        <Tooltip title="The weights must add up to 100 % before the goals can be acknowledged and rated">
                          <Tag color="red">Weights: {pct(totalWeight(r.children))} of 100 %</Tag>
                        </Tooltip>
                      )}
                    </span>
                  ) : (
                    <GoalText goal={r} copies={copiesOf(r)} meeting={Boolean(meeting)} original={(goals.data ?? []).find((x) => x.shared_id === r.forked_from)} />
                  ),
              },
              {
                title: 'Achievement',
                key: 'achievement',
                width: 320,
                render: (_, r) =>
                  isGroup(r) ? r.first && <AchievementRange value={totalAchievement(r.children)} goal={r.first} strong /> : <AchievementRange value={r.achievement} goal={r} />,
              },
              {
                title: 'Status',
                key: 'status',
                width: 210,
                render: (_, r) => {
                  if (!isGroup(r)) return null;
                  if (!period) return null;
                  const talk = goalTalk(talks.data ?? [], r.personId, period.period, period.start, period.end);
                  const complete = totalWeight(r.children) === 100;
                  return (
                    <Space direction="vertical" size={2}>
                      {r.first && <GoalsStatus goals={r.children} talkHeld={!talksOn || talk?.status === 'completed'} />}
                      {talks.data && <TalkLine talk={talk} name={CADENCE_META[TALK_CADENCE[period.period]].label} link={!meeting} />}
                      {r.personId === me?.personId && r.children.some((g) => !g.acknowledged_at) && (
                        <Button
                          size="small"
                          type="primary"
                          disabled={!complete}
                          title={complete ? undefined : 'The weights do not add up to 100 % yet'}
                          icon={<CheckOutlined />}
                          loading={acknowledge.isPending}
                          onClick={() => void run(acknowledge.mutateAsync(r.children), 'Goals acknowledged')}
                        >
                          Acknowledge all
                        </Button>
                      )}
                    </Space>
                  );
                },
              },
              {
                key: 'actions',
                width: 190,
                align: 'right',
                render: (_, r) => {
                  if (isGroup(r))
                    return (
                      (r.first?.can_edit ?? true) && (
                        <span className="k-row-actions">
                          {!meeting && (
                            <Button
                              size="small"
                              icon={<DesktopOutlined />}
                              title="Shows only this person's goals, so you can share your screen"
                              aria-label={`Start meeting with ${r.personName}`}
                              onClick={() => void navigate({ to: '/goals', search: { period: period?.key, meeting: r.personId } })}
                            >
                              Start meeting
                            </Button>
                          )}
                          <Button
                            type="text"
                            size="small"
                            icon={<PlusOutlined />}
                            aria-label={`New goal for ${r.personName}`}
                            onClick={() => period && setDialog({ period, personId: r.personId })}
                          />
                        </span>
                      )
                    );
                  return (
                    r.can_edit && (
                      <span className="k-row-actions">
                        {!meeting && <Button type="text" size="small" icon={<CopyOutlined />} title="Give this goal to others" aria-label={`Give ${r.title} to others`} onClick={() => setAssign({ goal: r, copies: editableCopiesOf(r) })} />}
                        <Button type="text" size="small" icon={<EditOutlined />} aria-label={`Edit ${r.title}`} onClick={() => setDialog({ goal: r, copies: editableCopiesOf(r) })} />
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
      <BonusGoalDialog target={dialog} meeting={Boolean(meeting)} onClose={() => setDialog(null)} />
      <AssignGoalDialog target={assign} onClose={() => setAssign(null)} />
      <NewPeriodDialog open={periodOpen} saving={openPeriod.isPending} onClose={() => setPeriodOpen(false)} onCreate={(p) => void createPeriod(p)} />
      <BonusLimitDialog open={limitOpen} onClose={() => setLimitOpen(false)} />
    </div>
  );
}

/** Where the achievement lies between the lowest and the highest one of the employee; the tick is 100 %. */
function AchievementRange({ value, goal: { min_percent: min, max_percent: max }, strong }: { value: number | null; goal: BonusGoal; strong?: boolean }) {
  // a range changed later leaves past results alone, so a value may lie outside
  const at = (n: number) => `${Math.min(100, Math.max(0, ((n - min) / (max - min)) * 100))}%`;
  return (
    <span className="k-range k-tabular">
      <span className="k-range-value" style={strong ? { fontWeight: 600 } : undefined}>
        {value == null ? '—' : pct(value)}
      </span>
      <span className="k-muted">{pct(min)}</span>
      <span className="k-range-track" aria-hidden>
        {value != null && <span className="k-range-fill" style={{ width: at(value) }} />}
        {min < 100 && max > 100 && <span className="k-range-tick" style={{ left: at(100) }} />}
        {value != null && <span className="k-range-dot" style={{ left: at(value) }} />}
      </span>
      <span className="k-muted">{pct(max)}</span>
    </span>
  );
}

/** Where the goals of a period stand: to be discussed, to be acknowledged, acknowledged. */
function GoalsStatus({ goals, talkHeld }: { goals: BonusGoal[]; talkHeld: boolean }) {
  if (goals.every((g) => g.acknowledged_at)) {
    const last = goals.map((g) => g.acknowledged_at!).sort().at(-1);
    return <Tag color="green">Acknowledged {fmtDate(last)}</Tag>;
  }
  return talkHeld ? <Tag color="orange">Not acknowledged yet</Tag> : <Tag>To be discussed</Tag>;
}

function TalkLine({ talk, name, link }: { talk?: GoalTalk; name: string; link: boolean }) {
  if (!talk) return <span className="k-muted">No {name.toLowerCase()} talk planned</span>;
  const text =
    talk.status === 'completed' ? `${name} talk held ${fmtDate(talk.completed_at)}` : `${name} talk ${talk.status === 'missed' ? 'missed' : 'planned for'} ${fmtDate(talk.scheduled_at)}`;
  return link ? (
    <Link to="/growth-talks/$talkId" params={{ talkId: talk.id }} className="k-link">
      {text}
    </Link>
  ) : (
    <span className="k-muted">{text}</span>
  );
}

/** `meeting`: names nobody else and links nowhere. */
function GoalText({ goal, copies, original, meeting }: { goal: BonusGoal; copies: BonusGoal[]; original?: BonusGoal; meeting: boolean }) {
  const isOn = useFeatures();
  return (
    <div style={{ display: 'inline-block', verticalAlign: 'top', maxWidth: 'calc(100% - 48px)' }}>
      <div>
        <span style={{ fontWeight: 550 }}>{goal.title}</span> <span className="k-muted k-tabular">· Weight {pct(goal.weight)}</span>
      </div>
      {goal.description && (
        <div className="k-muted" style={{ whiteSpace: 'pre-wrap' }}>
          {goal.description}
        </div>
      )}
      {copies.length > 0 && <div className="k-muted">{meeting ? 'Shared goal' : `Shared with ${copies.map((c) => c.person_name).join(', ')}`}</div>}
      {goal.forked_from && <div className="k-muted">Changed version of {original && !meeting ? `the shared goal “${original.title}”` : 'a shared goal'}</div>}
      {isOn('okrs') && goal.okrs.length > 0 && (
        <Space size={8} wrap>
          {goal.okrs.map((o) => meeting ? <span key={o.id} className="k-muted k-mono">{o.key}</span> : (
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
