import { RightOutlined, StarFilled } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Col, Input, Row, Segmented, Skeleton, Table, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import { ORG_UNIT_KINDS, type OrgUnit, type OrgUnitKind } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useOrgUnitHistory } from '@/api/changeLog';
import { useHeadcountTimeline } from '@/api/headcount';
import { useUnitMembers, type UnitMember } from '@/api/memberships';
import { useOrgUnit, useOrgUnitAncestors, useOrgUnitDescendants, useOrgUnitEdges, useOrgUnitMap } from '@/api/orgUnits';
import { HeadcountChart } from '@/components/charts/HeadcountChart';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { GraphLegend, OrgGraph } from '@/components/org/OrgGraph';
import { UnitPositionsCard } from '@/components/positions/UnitPositionsCard';
import { AssignTrainingDialog } from '@/components/trainings/AssignTrainingDialog';
import { KindIcon } from '@/components/ui/KindIcon';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { KindTag, MembershipRoleTag, StatusTag, WorkerTypeTag } from '@/components/ui/tags';
import { KIND_META } from '@/lib/colors';
import { fmtDate, fmtNumber } from '@/lib/format';
import { orgUnitRoute } from '@/router';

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
  const ancestors = useOrgUnitAncestors(u.id);
  const descendants = useOrgUnitDescendants(u.id);
  const [memberScope, setMemberScope] = useState<'direct' | 'subtree'>('direct');
  const members = useUnitMembers(u.id);
  const subtreeIds = useMemo(() => (descendants.data ?? []).map((d) => d.id), [descendants.data]);
  const subtreeMembers = useUnitMembers(u.id, memberScope === 'subtree' ? subtreeIds : undefined);
  const shownMembers = memberScope === 'subtree' ? subtreeMembers : members;
  const [months, setMonths] = useState(24);
  const timeline = useHeadcountTimeline(months, u.id);
  const history = useOrgUnitHistory(u.id);
  const meta = KIND_META[u.kind];
  const isHr = useMe().data?.role === 'schaffe_hr';
  const [assigning, setAssigning] = useState(false);

  const parentEdges = (edges.data ?? []).filter((e) => e.child_id === u.id).sort((a) => (a.edge_type === 'primary' ? -1 : 1));
  const childEdges = (edges.data ?? []).filter((e) => e.parent_id === u.id);
  const children = childEdges
    .map((e) => ({ edge: e, unit: units.map.get(e.child_id) }))
    .filter((c): c is { edge: typeof c.edge; unit: OrgUnit } => Boolean(c.unit))
    .sort((a, b) => ORG_UNIT_KINDS.indexOf(a.unit.kind) - ORG_UNIT_KINDS.indexOf(b.unit.kind) || a.unit.name.localeCompare(b.unit.name));

  // primary path (breadcrumb): walk primary parents
  const path: OrgUnit[] = [];
  for (let p = u.primary_parent_id ? units.map.get(u.primary_parent_id) : undefined; p && path.length < 20; p = p.primary_parent_id ? units.map.get(p.primary_parent_id) : undefined)
    path.unshift(p);

  const subUnits = useMemo(() => {
    const ids = new Set((descendants.data ?? []).map((d) => d.id));
    return {
      units: [...ids].map((id) => units.map.get(id)).filter((x): x is OrgUnit => Boolean(x)),
      edges: (edges.data ?? []).filter((e) => ids.has(e.parent_id) && ids.has(e.child_id)),
    };
  }, [descendants.data, edges.data, units.map]);
  const subKinds = ORG_UNIT_KINDS.filter((k) => subUnits.units.some((x) => x.kind === k)) as OrgUnitKind[];

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/org-units" className="k-link-muted">
          Org units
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
              {u.valid_to && (
                <Tag color="default" variant="filled">
                  Valid until {fmtDate(u.valid_to)}
                </Tag>
              )}
              {isHr && (
                <Button size="small" onClick={() => setAssigning(true)}>
                  Assign training
                </Button>
              )}
            </div>
            {u.description && <div className="k-profile-title">{u.description}</div>}
            <div className="k-unit-facts">
              <Fact label="Lead">
                {u.lead_person_id ? (
                  <PersonLink id={u.lead_person_id}>
                    <PersonAvatar name={u.lead_name ?? '?'} seed={u.lead_person_id} size={20} /> {u.lead_name}
                  </PersonLink>
                ) : (
                  <span className="k-muted">—</span>
                )}
              </Fact>
              <Fact label="Cost center">{u.cost_center ? <span className="k-mono">{u.cost_center}</span> : '—'}</Fact>
              <Fact label="Direct members">{fmtNumber(u.member_count)}</Fact>
              <Fact label="Total headcount">{fmtNumber(u.total_headcount)}</Fact>
              <Fact label="Sub-units">{fmtNumber(Math.max(0, (descendants.data?.length ?? 1) - 1))}</Fact>
              <Fact label="Valid from">
                <span className="k-tabular">{fmtDate(u.valid_from)}</span>
              </Fact>
            </div>
          </div>
        </div>
      </Card>
      <AssignTrainingDialog target={assigning ? { unitId: u.id } : null} onClose={() => setAssigning(false)} />

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card className="k-card" title={`Parents · ${parentEdges.length}`}>
            {parentEdges.length === 0 ? (
              <span className="k-muted">Top-level unit</span>
            ) : (
              <div className="k-unit-chips">
                {parentEdges.map((e) => {
                  const p = units.map.get(e.parent_id);
                  return <UnitChip key={e.parent_id} unit={p} id={e.parent_id} secondary={e.edge_type === 'secondary'} />;
                })}
              </div>
            )}
            {(ancestors.data?.length ?? 0) > parentEdges.length + 1 && (
              <div className="k-muted" style={{ marginTop: 10, fontSize: 12 }}>
                {ancestors.data!.length - 1} ancestors in total (all paths)
              </div>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card className="k-card" title={`Children · ${children.length}`}>
            {children.length === 0 ? (
              <span className="k-muted">No sub-units</span>
            ) : (
              <div className="k-unit-chips">
                {children.map((c) => (
                  <UnitChip key={c.unit.id} unit={c.unit} id={c.unit.id} secondary={c.edge.edge_type === 'secondary'} />
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>

      {subUnits.units.length > 1 && (
        <Card className="k-card" title="Structure" styles={{ body: { padding: 0 } }}>
          <div className="k-graph-toolbar">
            <GraphLegend kinds={subKinds} />
          </div>
          <OrgGraph units={subUnits.units} edges={subUnits.edges} focusId={u.id} minHeight={240} />
        </Card>
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card
            className="k-card"
            title="Members"
            styles={{ body: { padding: 0 } }}
            extra={
              subtreeIds.length > 1 && (
                <Segmented
                  size="small"
                  value={memberScope}
                  onChange={(v) => setMemberScope(v as 'direct' | 'subtree')}
                  options={[
                    { value: 'direct', label: `Direct (${members.data?.length ?? '…'})` },
                    { value: 'subtree', label: 'Incl. sub-units' },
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
        </Col>
        <Col xs={24} xl={10}>
          <div className="k-stack">
            <UnitPositionsCard unitIds={subtreeIds} />
            <Card
              className="k-card"
              title="Headcount (incl. sub-units)"
              extra={
                <Segmented
                  size="small"
                  value={months}
                  onChange={(v) => setMonths(Number(v))}
                  options={[
                    { value: 12, label: '12 mo' },
                    { value: 24, label: '24 mo' },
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
            <Card className="k-card" title="Change history">
              <ChangeHistory
                subjectId={u.id}
                pages={history.data?.pages}
                isPending={history.isPending}
                error={history.error}
                onRetry={() => void history.refetch()}
                hasNextPage={history.hasNextPage}
                fetchNextPage={() => void history.fetchNextPage()}
                isFetchingNextPage={history.isFetchingNextPage}
              />
            </Card>
          </div>
        </Col>
      </Row>
    </div>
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

function UnitChip({ unit, id, secondary }: { unit: OrgUnit | undefined; id: string; secondary: boolean }) {
  const kind = unit?.kind ?? 'team';
  return (
    <Link to="/org-units/$orgUnitId" params={{ orgUnitId: id }} className={`k-unit-chip${secondary ? ' is-secondary' : ''}`}>
      <span className="k-kind-dot is-sm" style={{ background: KIND_META[kind].color }}>
        <KindIcon kind={kind} />
      </span>
      <span className="k-unit-chip-text">
        <span className="k-unit-chip-name">{unit?.name ?? '…'}</span>
        <span className="k-muted">
          {KIND_META[kind].label} · {fmtNumber(unit?.total_headcount)} people
        </span>
      </span>
      <Tooltip title={secondary ? 'Secondary (matrix) edge' : 'Primary edge'}>
        <Tag variant="filled" color={secondary ? 'purple' : 'default'} style={{ marginInlineEnd: 0 }}>
          {secondary ? 'Secondary' : 'Primary'}
        </Tag>
      </Tooltip>
    </Link>
  );
}

function Members({ rows, loading, error, showUnit }: { rows: UnitMember[] | undefined; loading: boolean; error: unknown; showUnit: boolean }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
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
        <Input allowClear size="small" placeholder="Filter members…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        <span className="k-muted">{showUnit ? `${fmtNumber(data.length)} current memberships in the subtree` : 'Direct, current memberships'}</span>
      </div>
      <Table<UnitMember>
        rowKey="id"
        size="small"
        dataSource={data}
        pagination={{ pageSize: 15, hideOnSinglePage: true, showSizeChanger: false, size: 'small', style: { padding: '0 16px' } }}
        scroll={{ x: showUnit ? 800 : 640 }}
        onRow={(m) => ({ onClick: () => void navigate({ to: '/people/$personId', params: { personId: m.person_id } }), style: { cursor: 'pointer' } })}
        locale={{ emptyText: <EmptyState title="No direct members" description="People may be members of sub-units instead." /> }}
        columns={[
          {
            title: 'Name',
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
                  title: 'Unit',
                  key: 'unit',
                  width: 170,
                  ellipsis: true,
                  render: (_: unknown, m: UnitMember) => <OrgUnitLink id={m.org_unit_id}>{m.org_unit_name}</OrgUnitLink>,
                },
              ]
            : []),
          {
            title: 'Role',
            key: 'role',
            width: 110,
            render: (_, m) => (
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <MembershipRoleTag role={m.role} />
                {m.is_primary && (
                  <Tooltip title="Primary membership">
                    <StarFilled style={{ color: '#f59e0b', fontSize: 11 }} />
                  </Tooltip>
                )}
              </span>
            ),
          },
          {
            title: 'Type',
            key: 'type',
            width: 120,
            render: (_, m) => (m.person ? <WorkerTypeTag type={m.person.worker_type} /> : null),
          },
          {
            title: 'Status',
            key: 'status',
            width: 110,
            render: (_, m) => (m.person ? <StatusTag status={m.person.status} /> : null),
          },
          { title: 'Alloc.', key: 'alloc', width: 70, align: 'right', render: (_, m) => <span className="k-tabular">{m.allocation_percent} %</span> },
          { title: 'Since', key: 'since', width: 105, render: (_, m) => <span className="k-tabular">{fmtDate(m.valid_from)}</span> },
        ]}
      />
    </>
  );
}
