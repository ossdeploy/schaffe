import { RightOutlined, StarFilled } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Input, Segmented, Skeleton, Space, Tabs, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import { ORG_UNIT_KINDS, type OrgUnit, type OrgUnitKind } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useFeatures } from '@/api/features';
import { useOrgUnitHistory } from '@/api/changeLog';
import { useHeadcountTimeline } from '@/api/headcount';
import { useUnitMembers, type UnitMember } from '@/api/memberships';
import { useOrgUnit, useOrgUnitDescendants, useOrgUnitEdges, useOrgUnitMap, usePatchOrgUnit } from '@/api/orgUnits';
import { HeadcountChart } from '@/components/charts/HeadcountChart';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { GraphLegend, OrgGraph } from '@/components/org/OrgGraph';
import { RemoveOrgUnitDialog } from '@/components/org/OrgUnitDialogs';
import { PeopleMap } from '@/components/people/PeopleMap';
import { UnitPositionsCard } from '@/components/positions/UnitPositionsCard';
import { AssignTrainingDialog } from '@/components/trainings/AssignTrainingDialog';
import { KindIcon } from '@/components/ui/KindIcon';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { UrlTable } from '@/components/ui/UrlTable';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { KindTag, MembershipRoleTag, StatusTag, WorkerTypeTag } from '@/components/ui/tags';
import { KIND_META } from '@/lib/colors';
import { fmtDate, fmtNumber } from '@/lib/format';
import { hasEnded, plannedChange } from '@/lib/org-tree';
import { validateOrgUnitSearch } from '@/lib/search-params';
import { useUrlChoice, useUrlParams } from '@/lib/url-state';
import { orgUnitRoute } from '@/router';
import { tr } from '@/lib/i18n';

export default function OrgUnitPage() {
  const { orgUnitId } = orgUnitRoute.useParams();
  const unit = useOrgUnit(orgUnitId);
  if (unit.isPending)
    return (
      <div className="k-page">
        <Card className="k-card">
          <Skeleton active paragraph={{ rows: 3 }} />
        </Card>
        <Card className="k-card">
          <CardSkeleton rows={10} />
        </Card>
      </div>
    );
  if (unit.isError) return <QueryError error={unit.error} onRetry={() => void unit.refetch()} />;
  if (!unit.data) return <NotFound what="Org unit" />;
  return <UnitDetail key={orgUnitId} u={unit.data} />;
}

function UnitDetail({ u }: { u: OrgUnit }) {
  const units = useOrgUnitMap();
  const edges = useOrgUnitEdges();
  const descendants = useOrgUnitDescendants(u.id);
  const [memberScope, setMemberScope] = useUrlChoice<'direct' | 'subtree'>('members', ['direct', 'subtree']);
  const members = useUnitMembers(u.id);
  const subtreeIds = useMemo(() => (descendants.data ?? []).map((d) => d.id), [descendants.data]);
  const subtreeMembers = useUnitMembers(u.id, memberScope === 'subtree' ? subtreeIds : undefined);
  const shownMembers = memberScope === 'subtree' ? subtreeMembers : members;
  const { tab = 'overview' } = validateOrgUnitSearch({ ...orgUnitRoute.useSearch() });
  const meta = KIND_META[u.kind];
  const isHr = useMe().data?.role === 'schaffe_hr';
  const isOn = useFeatures();
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState(false);
  const patch = usePatchOrgUnit();
  const navigate = useNavigate();
  const { message } = App.useApp();

  // primary path (breadcrumb): walk primary parents
  const path: OrgUnit[] = [];
  for (let p = u.primary_parent_id ? units.map.get(u.primary_parent_id) : undefined; p && path.length < 20; p = p.primary_parent_id ? units.map.get(p.primary_parent_id) : undefined)
    path.unshift(p);

  const subUnits = useMemo(() => {
    // the direct parents too, matrix ones included: the breadcrumb only has the primary path
    const below = new Set((descendants.data ?? []).map((d) => d.id));
    const shown = (edges.data ?? []).filter((e) => e.child_id === u.id || below.has(e.parent_id));
    const ids = new Set([...below, ...shown.map((e) => e.parent_id)]);
    const list = [...ids].map((id) => units.map.get(id)).filter((x): x is OrgUnit => x !== undefined && (x.id === u.id || !hasEnded(x)));
    const visible = new Set(list.map((x) => x.id));
    return { units: list, edges: shown.filter((e) => visible.has(e.parent_id) && visible.has(e.child_id)) };
  }, [descendants.data, edges.data, units.map, u.id]);
  const subKinds = ORG_UNIT_KINDS.filter((k) => subUnits.units.some((x) => x.kind === k)) as OrgUnitKind[];

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/org-units" className="k-link-muted">
          {tr('Org units')}
        </Link>
        {path.map((p) => (
          <span key={p.id} className="k-breadcrumb-part">
            <RightOutlined className="k-breadcrumb-sep" />
            <OrgUnitLink id={p.id} style={{ color: 'inherit' }}>
              {p.name}
            </OrgUnitLink>
          </span>
        ))}
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{u.name}</span>
      </div>

      <Card className="k-card k-profile-head">
        <div className="k-profile-head-inner">
          <span className="k-unit-badge" style={{ background: meta.color }}>
            <KindIcon kind={u.kind} />
          </span>
          <div className="k-profile-head-main">
            <div className="k-profile-name-row">
              <h1 className="k-profile-name">{u.name}</h1>
              <KindTag kind={u.kind} />
              <Tag variant="filled" className="k-mono" style={{ marginInlineEnd: 0 }}>
                {u.code}
              </Tag>
              {hasEnded(u) && <Tag variant="filled">{tr('Removed, last day {valid_to}', { valid_to: fmtDate(u.valid_to) })}</Tag>}
              {plannedChange(u) && <Tag color="blue">{plannedChange(u)}</Tag>}
              {isHr && u.valid_to && !hasEnded(u) && (
                <Button size="small" loading={patch.isPending} onClick={() => patch.mutate({ id: u.id, valid_to: null }, { onError: (e) => void message.error(e.message) })}>
                  {tr('Keep unit')}
                </Button>
              )}
              {isHr && isOn('trainings') && (
                <Button size="small" onClick={() => setAssigning(true)}>
                  {tr('Assign training')}
                </Button>
              )}
              {isHr && !hasEnded(u) && (
                <Button size="small" danger onClick={() => setRemoving(true)}>
                  {tr('Remove')}
                </Button>
              )}
            </div>
            {u.description && <div className="k-profile-title">{u.description}</div>}
            <div className="k-unit-facts">
              <Fact label={tr('Lead')}>
                {u.lead_person_id ? (
                  <PersonLink id={u.lead_person_id}>
                    <PersonAvatar name={u.lead_name ?? '?'} seed={u.lead_person_id} size={20} /> {u.lead_name}
                  </PersonLink>
                ) : (
                  <span className="k-muted">—</span>
                )}
              </Fact>
              <Fact label={tr('Cost center')}>{u.cost_center ? <span className="k-mono">{u.cost_center}</span> : '—'}</Fact>
              <Fact label={tr('Direct members')}>{fmtNumber(u.member_count)}</Fact>
              <Fact label={tr('Total headcount')}>{fmtNumber(u.total_headcount)}</Fact>
              <Fact label={tr('Sub-units')}>{fmtNumber(Math.max(0, (descendants.data?.length ?? 1) - 1))}</Fact>
              <Fact label={tr('Valid from')}>
                <span className="k-tabular">{fmtDate(u.valid_from)}</span>
              </Fact>
            </div>
          </div>
        </div>
      </Card>
      {removing && <RemoveOrgUnitDialog unit={u} onClose={() => setRemoving(false)} onRemoved={() => void navigate({ to: '/org-units' })} />}
      <AssignTrainingDialog target={assigning ? { unitId: u.id } : null} onClose={() => setAssigning(false)} />

      <PurposeCard key={u.purpose} unit={u} canEdit={isHr} />

      <Tabs
        activeKey={tab}
        onChange={(k) => void navigate({ to: '/org-units/$orgUnitId', params: { orgUnitId: u.id }, search: validateOrgUnitSearch({ tab: k }), resetScroll: false })}
        items={[
          { key: 'overview', label: tr('Overview') },
          { key: 'people', label: tr('People') },
          { key: 'statistics', label: tr('Statistics') },
          { key: 'history', label: tr('History') },
        ]}
        className="k-growth-tabs"
      />
      {tab === 'overview' && isOn('positions') && <UnitPositionsCard unitIds={subtreeIds} />}
      {tab === 'overview' && subUnits.units.length > 1 && (
        <Card className="k-card" title={tr('Structure')} styles={{ body: { padding: 0 } }}>
          <div className="k-graph-toolbar">
            <GraphLegend kinds={subKinds} />
          </div>
          <OrgGraph units={subUnits.units} edges={subUnits.edges} focusId={u.id} minHeight={240} />
        </Card>
      )}

      {tab === 'people' && (
        <Card
          className="k-card"
          title={tr('Members')}
          styles={{ body: { padding: 0 } }}
          extra={
            subtreeIds.length > 1 && (
              <Segmented
                size="small"
                value={memberScope}
                onChange={setMemberScope}
                options={[
                  { value: 'direct', label: tr('Direct ({count})', { count: members.data?.length ?? '…' }) },
                  { value: 'subtree', label: tr('Incl. sub-units') },
                ]}
              />
            )
          }
        >
          <Members
            rows={shownMembers.data}
            loading={shownMembers.isPending}
            error={shownMembers.error}
            showUnit={memberScope === 'subtree'}
          />
        </Card>
      )}
      {tab === 'statistics' && <StatisticsTab unitId={u.id} />}
      {tab === 'history' && <HistoryTab unitId={u.id} />}
    </div>
  );
}

function StatisticsTab({ unitId }: { unitId: string }) {
  const [months, setMonths] = useUrlChoice<number>('months', [24, 12]);
  const timeline = useHeadcountTimeline(months, unitId);
  return (
    <>
      <Card
        className="k-card"
        title={tr('Headcount (incl. sub-units)')}
        extra={
          <Segmented
            size="small"
            value={months}
            onChange={(v) => setMonths(v)}
            options={[
              { value: 12, label: tr('12 mo') },
              { value: 24, label: tr('24 mo') },
            ]}
          />
        }
      >
        {timeline.isPending ? (
          <CardSkeleton rows={5} />
        ) : timeline.isError ? (
          <QueryError error={timeline.error} compact />
        ) : (
          <HeadcountChart data={timeline.data} height={240} />
        )}
      </Card>
      <Card className="k-card" title={tr('Where people work (incl. sub-units)')}>
        <PeopleMap filters={{ orgUnit: unitId }} />
      </Card>
    </>
  );
}

function HistoryTab({ unitId }: { unitId: string }) {
  const history = useOrgUnitHistory(unitId);
  return (
    <Card className="k-card" title={tr('Change history')}>
      <ChangeHistory
        subjectId={unitId}
        pages={history.data?.pages}
        isPending={history.isPending}
        error={history.error}
        onRetry={() => void history.refetch()}
        hasNextPage={history.hasNextPage}
        fetchNextPage={() => void history.fetchNextPage()}
        isFetchingNextPage={history.isFetchingNextPage}
      />
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="k-fact">
      <span className="k-fact-label">{label}</span>
      <span className="k-fact-value">{children}</span>
    </div>
  );
}

/** Why the unit exists. HR edits it; without a purpose only HR sees the card. */
function PurposeCard({ unit, canEdit }: { unit: OrgUnit; canEdit: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const patch = usePatchOrgUnit();
  const { message } = App.useApp();
  if (!unit.purpose && !canEdit) return null;
  const save = () =>
    patch.mutate({ id: unit.id, purpose: draft?.trim() || null }, { onSuccess: () => setDraft(null), onError: (e) => void message.error(e.message) });
  return (
    <Card
      className="k-card"
      title={tr('Purpose')}
      extra={
        canEdit &&
        draft === null && (
          <Button size="small" onClick={() => setDraft(unit.purpose ?? '')}>
            {unit.purpose ? tr('Edit') : tr('Add')}
          </Button>
        )
      }
    >
      {draft === null ? (
        <div className={unit.purpose ? undefined : 'k-muted'} style={{ whiteSpace: 'pre-wrap', fontSize: unit.purpose ? 16 : undefined }}>
          {unit.purpose ?? tr('Why does this unit exist, and what is it responsible for?')}
        </div>
      ) : (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Input.TextArea
            autoFocus
            aria-label={tr('Purpose')}
            autoSize={{ minRows: 3, maxRows: 12 }}
            placeholder={tr('Why does this unit exist, and what is it responsible for?')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Space>
            <Button type="primary" loading={patch.isPending} onClick={save}>
              {tr('Save')}
            </Button>
            <Button onClick={() => setDraft(null)}>{tr('Cancel')}</Button>
          </Space>
        </Space>
      )}
    </Card>
  );
}

function Members({ rows, loading, error, showUnit }: { rows: UnitMember[] | undefined; loading: boolean; error: unknown; showUnit: boolean }) {
  const navigate = useNavigate();
  const [params, setParams] = useUrlParams();
  const q = String(params.q ?? '');
  if (loading) return <div style={{ padding: 16 }}><CardSkeleton rows={6} /></div>;
  if (error) return <QueryError error={error} compact />;
  const term = q.trim().toLowerCase();
  const data = (rows ?? []).filter(
    (m) =>
      !term ||
      m.person_name.toLowerCase().includes(term) ||
      (m.person?.job_title ?? '').toLowerCase().includes(term) ||
      m.org_unit_name.toLowerCase().includes(term),
  );
  const roleRank = { lead: 0, deputy: 1, member: 2 } as const;
  data.sort((a, b) => roleRank[a.role] - roleRank[b.role] || a.person_name.localeCompare(b.person_name));
  return (
    <>
      <div className="k-card-toolbar">
        <Input allowClear size="small" placeholder={tr('Filter members…')} value={q} onChange={(e) => setParams({ q: e.target.value || undefined, page: undefined })} style={{ width: 220 }} />
        <span className="k-muted">{showUnit ? tr('{count} current memberships in the subtree', { count: fmtNumber(data.length) }) : tr('Direct, current memberships')}</span>
      </div>
      <UrlTable<UnitMember>
        rowKey="id"
        size="small"
        dataSource={data}
        pagination={{ pageSize: 15, hideOnSinglePage: true, size: 'small', style: { padding: '0 16px' } }}
        scroll={{ x: showUnit ? 800 : 640 }}
        onRow={(m) => ({ onClick: () => void navigate({ to: '/people/$personId', params: { personId: m.person_id } }), style: { cursor: 'pointer' } })}
        locale={{ emptyText: <EmptyState title={tr('No direct members')} description={tr('People may be members of sub-units instead.')} /> }}
        columns={[
          {
            title: tr('Name'),
            key: 'name',
            render: (_, m) => (
              <div className="k-person-cell">
                <PersonAvatar name={m.person_name} seed={m.person_id} size={26} />
                <div className="k-person-cell-text">
                  <PersonLink id={m.person_id} style={{ fontWeight: 550 }}>
                    {m.person_name}
                  </PersonLink>
                  <span className="k-muted k-ellipsis">{m.person?.job_title ?? ''}</span>
                </div>
              </div>
            ),
          },
          ...(showUnit
            ? [
                {
                  title: tr('Unit'),
                  key: 'unit',
                  width: 170,
                  ellipsis: true,
                  render: (_: unknown, m: UnitMember) => <OrgUnitLink id={m.org_unit_id}>{m.org_unit_name}</OrgUnitLink>,
                },
              ]
            : []),
          {
            title: tr('Role'),
            key: 'role',
            width: 110,
            render: (_, m) => (
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <MembershipRoleTag role={m.role} />
                {m.is_primary && (
                  <Tooltip title={tr('Primary membership')}>
                    <StarFilled style={{ color: '#f59e0b', fontSize: 11 }} />
                  </Tooltip>
                )}
              </span>
            ),
          },
          {
            title: tr('Type'),
            key: 'type',
            width: 120,
            render: (_, m) => (m.person ? <WorkerTypeTag type={m.person.worker_type} /> : null),
          },
          {
            title: tr('Status'),
            key: 'status',
            width: 110,
            render: (_, m) => (m.person ? <StatusTag status={m.person.status} /> : null),
          },
          { title: tr('Alloc.'), key: 'alloc', width: 70, align: 'right', render: (_, m) => <span className="k-tabular">{m.allocation_percent} %</span> },
          { title: tr('Since'), key: 'since', width: 105, render: (_, m) => <span className="k-tabular">{fmtDate(m.valid_from)}</span> },
        ]}
      />
    </>
  );
}
