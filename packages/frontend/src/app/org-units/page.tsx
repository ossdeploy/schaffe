import { ApartmentOutlined, DeleteOutlined, NodeIndexOutlined, PlusOutlined, SearchOutlined, TableOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Alert, Button, Card, DatePicker, Input, Segmented, Space, Tabs, Tag, Tree } from 'antd';
import type { TableProps } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { ORG_UNIT_KINDS, type OrgUnit, type OrgUnitKind } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useOrgUnitEdges, useOrgUnits, useOrgUnitsOn } from '@/api/orgUnits';
import { GraphLegend, OrgGraph } from '@/components/org/OrgGraph';
import { AddOrgUnitDialog, RemoveOrgUnitDialog } from '@/components/org/OrgUnitDialogs';
import { KindIcon } from '@/components/ui/KindIcon';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { KindTag } from '@/components/ui/tags';
import { KIND_META } from '@/lib/colors';
import { fmtNumber } from '@/lib/format';
import { buildPrimaryTree, hasEnded, plannedChange, type OrgTreeNode } from '@/lib/org-tree';
import { splitList, validateOrgUnitsSearch, type OrgUnitsSearch } from '@/lib/search-params';
import { useDebounced } from '@/lib/useDebounced';
import { orgUnitsRoute } from '@/router';
import { tr } from '@/lib/i18n';

export default function OrgUnitsPage() {
  const search = orgUnitsRoute.useSearch();
  const navigate = useNavigate();
  const isHr = useMe().data?.role === 'schaffe_hr';
  const on = isHr ? search.on : undefined;
  const live = useOrgUnits();
  const liveEdges = useOrgUnitEdges();
  const past = useOrgUnitsOn(on);
  const units = on ? past : live;
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState(search.q ?? '');
  const debouncedQ = useDebounced(q, 150);

  const update = (patch: Partial<OrgUnitsSearch>) =>
    void navigate({ to: '/org-units', search: (prev) => validateOrgUnitsSearch({ ...prev, ...patch }), replace: true });

  const hidden = useMemo(() => new Set(splitList(search.hide) as OrgUnitKind[]), [search.hide]);
  const toggleKind = (k: OrgUnitKind) => {
    const next = new Set(hidden);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    update({ hide: next.size ? [...next].join(',') : undefined });
  };

  const tab = search.tab === 'list' || search.tab === 'tree' ? 'list' : 'graph';
  const all = useMemo(() => (units.data ?? []).filter((u) => on || !hasEnded(u)), [units.data, on]);
  const edges = useMemo(() => {
    if (on) return all.flatMap((u) => u.parent_ids.map((p) => ({ parent_id: p, child_id: u.id, edge_type: p === u.primary_parent_id ? ('primary' as const) : ('secondary' as const) })));
    const ids = new Set(all.map((u) => u.id));
    return (liveEdges.data ?? []).filter((e) => ids.has(e.parent_id) && ids.has(e.child_id));
  }, [on, all, liveEdges.data]);
  const counts = useMemo(() => {
    const c = new Map<OrgUnitKind, number>();
    for (const u of all) c.set(u.kind, (c.get(u.kind) ?? 0) + 1);
    return c;
  }, [all]);
  const multiParent = all.filter((u) => u.parent_ids.length > 1).length;

  const loading = units.isPending || (!on && liveEdges.isPending);
  const error = units.error ?? (on ? null : liveEdges.error);

  return (
    <div className="k-page">
      <PageHeader
        title={tr('Org units')}
        subtitle={
          units.data
            ? tr('{count} units · {count2} edges · {multiParent} with multiple parents (matrix)', { count: fmtNumber(all.length), count2: fmtNumber(edges.length), multiParent })
            : tr('Company structure as a directed acyclic graph')
        }
        extra={
          isHr &&
          !on && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
              {tr('New org unit')}
            </Button>
          )
        }
      />
      <AddOrgUnitDialog open={adding} onClose={() => setAdding(false)} />
      {on && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={
            <Space wrap>
              {tr('Structure at the end of')}
              <DatePicker allowClear={false} maxDate={dayjs()} value={dayjs(on)} onChange={(d) => d && update({ on: d.format('YYYY-MM-DD') })} aria-label={tr('Show the structure of this day')} />
            </Space>
          }
          description={tr('As recorded then. A unit you open is shown as it is today.')}
          action={<Button onClick={() => update({ on: undefined })}>{tr('Back to today')}</Button>}
        />
      )}
      <Tabs
        activeKey={tab}
        onChange={(k) => update({ tab: k === 'list' ? 'list' : undefined })}
        items={[
          { key: 'graph', label: <span><NodeIndexOutlined />{' '}{tr('Graph')}</span> },
          { key: 'list', label: <span><TableOutlined />{' '}{tr('List')}</span> },
        ]}
        tabBarExtraContent={
          <Input
            allowClear
            size="middle"
            prefix={<SearchOutlined className="k-muted" />}
            placeholder={tab === 'graph' ? tr('Highlight units…') : tr('Filter units…')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              update({ q: e.target.value || undefined });
            }}
            style={{ width: 240 }}
            aria-label={tr('Filter org units')}
          />
        }
      />
      {error ? (
        <QueryError error={error} onRetry={() => void Promise.all([units.refetch(), liveEdges.refetch()])} />
      ) : tab === 'graph' ? (
        <Card className="k-card" styles={{ body: { padding: 0 } }}>
          <div className="k-graph-toolbar">
            <GraphLegend kinds={ORG_UNIT_KINDS.filter((k) => counts.has(k))} hidden={hidden} onToggle={toggleKind} />
          </div>
          {loading ? (
            <div style={{ padding: 24 }}>
              <CardSkeleton rows={12} />
            </div>
          ) : (
            <OrgGraph units={all} edges={edges} hiddenKinds={hidden} highlight={debouncedQ} minHeight={560} />
          )}
          <div className="k-graph-hint">{tr('Scroll to zoom · drag to pan · hover to focus neighbours · click a unit to open it')}</div>
        </Card>
      ) : (
        <ListTab units={all} canRemove={isHr && !on} loading={loading} q={debouncedQ} view={search.tab === 'tree' ? 'tree' : 'table'} onView={(v) => update({ tab: v === 'tree' ? 'tree' : 'list' })} />
      )}
    </div>
  );
}

function ListTab({
  units,
  canRemove,
  loading,
  q,
  view,
  onView,
}: {
  units: OrgUnit[];
  canRemove: boolean;
  loading: boolean;
  q: string;
  view: 'table' | 'tree';
  onView: (v: 'table' | 'tree') => void;
}) {
  const navigate = useNavigate();
  const [removing, setRemoving] = useState<OrgUnit | null>(null);
  const byId = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const term = q.trim().toLowerCase();
  const filtered = term
    ? units.filter((u) => u.name.toLowerCase().includes(term) || u.code.toLowerCase().includes(term) || (u.lead_name ?? '').toLowerCase().includes(term))
    : units;

  const columns: TableProps<OrgUnit>['columns'] = [
    {
      title: tr('Code'),
      dataIndex: 'code',
      width: 130,
      sorter: (a, b) => a.code.localeCompare(b.code),
      render: (v: string) => <span className="k-mono">{v}</span>,
    },
    {
      title: tr('Name'),
      key: 'name',
      sorter: (a, b) => a.name.localeCompare(b.name),
      defaultSortOrder: 'ascend',
      render: (_, u) => (
        <span className="k-inline-gap">
          <OrgUnitLink id={u.id} style={{ fontWeight: 550 }}>
            {u.name}
          </OrgUnitLink>
          {plannedChange(u) && <Tag color="blue">{plannedChange(u)}</Tag>}
        </span>
      ),
    },
    {
      title: tr('Kind'),
      key: 'kind',
      width: 130,
      filters: ORG_UNIT_KINDS.map((k) => ({ text: KIND_META[k].label, value: k })),
      onFilter: (v, u) => u.kind === v,
      sorter: (a, b) => ORG_UNIT_KINDS.indexOf(a.kind) - ORG_UNIT_KINDS.indexOf(b.kind),
      render: (_, u) => <KindTag kind={u.kind} />,
    },
    {
      title: tr('Parents'),
      key: 'parents',
      render: (_, u) =>
        u.parent_ids.length === 0 ? (
          <span className="k-muted">—</span>
        ) : (
          <span className="k-parents">
            {u.parent_ids.map((pid, i) => (
              <span key={pid} className={i === 0 ? 'k-parent is-primary' : 'k-parent'}>
                <OrgUnitLink id={pid}>{byId.get(pid)?.name ?? '…'}</OrgUnitLink>
              </span>
            ))}
          </span>
        ),
    },
    {
      title: tr('Lead'),
      key: 'lead',
      width: 180,
      sorter: (a, b) => (a.lead_name ?? '').localeCompare(b.lead_name ?? ''),
      render: (_, u) => (u.lead_person_id ? <PersonLink id={u.lead_person_id}>{u.lead_name}</PersonLink> : <span className="k-muted">—</span>),
    },
    {
      title: tr('Members'),
      dataIndex: 'member_count',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.member_count - b.member_count,
      render: (v: number) => <span className="k-tabular">{fmtNumber(v)}</span>,
    },
    {
      title: tr('Headcount'),
      dataIndex: 'total_headcount',
      width: 140,
      align: 'right',
      sorter: (a, b) => a.total_headcount - b.total_headcount,
      render: (v: number) => <HeadcountBar value={v} max={Math.max(...units.map((u) => u.total_headcount), 1)} />,
    },
    ...(canRemove
      ? [
          {
            key: 'actions',
            width: 60,
            render: (_: unknown, u: OrgUnit) => (
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label={tr('Remove {name}', { name: u.name })}
                onClick={(e) => {
                  e.stopPropagation(); // the row opens the unit
                  setRemoving(u);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <Card className="k-card" styles={{ body: { padding: 0 } }}>
      {removing && <RemoveOrgUnitDialog unit={removing} onClose={() => setRemoving(null)} />}
      <div className="k-card-toolbar">
        <Segmented
          size="small"
          value={view}
          onChange={(v) => onView(v as 'table' | 'tree')}
          options={[
            { value: 'table', label: tr('Table'), icon: <TableOutlined /> },
            { value: 'tree', label: tr('Tree (primary)'), icon: <ApartmentOutlined /> },
          ]}
        />
        <span className="k-muted">{tr('{count} units', { count: fmtNumber(filtered.length) })}</span>
      </div>
      {loading ? (
        <div style={{ padding: 16 }}>
          <CardSkeleton rows={10} />
        </div>
      ) : view === 'table' ? (
        <UrlTable<OrgUnit>
          rowKey="id"
          size="middle"
          dataSource={filtered}
          columns={columns}
          showSorterTooltip={false}
          pagination={{ pageSize: 50, hideOnSinglePage: true, style: { padding: '0 16px' } }}
          scroll={{ x: 1000 }}
          onRow={(u) => ({ onClick: () => void navigate({ to: '/org-units/$orgUnitId', params: { orgUnitId: u.id } }), style: { cursor: 'pointer' } })}
          locale={{ emptyText: <EmptyState title={tr('No org units match')} /> }}
        />
      ) : (
        <OrgTree units={units} term={term} />
      )}
    </Card>
  );
}

function HeadcountBar({ value, max }: { value: number; max: number }) {
  return (
    <span className="k-hc-bar">
      <span className="k-hc-bar-track">
        <span className="k-hc-bar-fill" style={{ width: `${Math.max(2, Math.sqrt(value / max) * 100)}%` }} />
      </span>
      <span className="k-tabular">{fmtNumber(value)}</span>
    </span>
  );
}

interface TreeItem {
  key: string;
  title: React.ReactNode;
  children: TreeItem[];
}

function OrgTree({ units, term }: { units: OrgUnit[]; term: string }) {
  const navigate = useNavigate();
  const roots = useMemo(() => buildPrimaryTree(units), [units]);
  const { data, expanded } = useMemo(() => {
    const expanded: string[] = [];
    const matches = (u: OrgUnit) => !term || u.name.toLowerCase().includes(term) || u.code.toLowerCase().includes(term);
    const map = (n: OrgTreeNode, depth: number): TreeItem | null => {
      const kids = n.children.map((c) => map(c, depth + 1)).filter((x): x is TreeItem => x !== null);
      if (!matches(n.unit) && kids.length === 0) return null;
      if (term ? kids.length > 0 : depth < 2) expanded.push(n.unit.id);
      const u = n.unit;
      return {
        key: u.id,
        title: (
          <span className={`k-tree-row${term && matches(u) ? ' is-match' : ''}`}>
            <span className="k-kind-dot is-sm" style={{ background: KIND_META[u.kind].color }}>
              <KindIcon kind={u.kind} />
            </span>
            <span className="k-tree-name">{u.name}</span>
            {plannedChange(u) && <Tag color="blue">{plannedChange(u)}</Tag>}
            <span className="k-muted k-mono">{u.code}</span>
            {u.parent_ids.length > 1 && <span className="k-tree-matrix">{tr('+{count} secondary', { count: u.parent_ids.length - 1 })}</span>}
            <span className="k-tree-spacer" />
            {u.lead_name && <span className="k-muted k-tree-lead">{u.lead_name}</span>}
            <span className="k-tree-hc k-tabular">{fmtNumber(u.total_headcount)}</span>
          </span>
        ),
        children: kids,
      };
    };
    return { data: roots.map((r) => map(r, 0)).filter((x): x is TreeItem => x !== null), expanded };
  }, [roots, term]);
  const [userExpanded, setUserExpanded] = useState<string[] | null>(null);

  if (data.length === 0) return <EmptyState title={tr('No org units match')} />;
  return (
    <div className="k-tree-wrap">
      <Tree
        key={term}
        blockNode
        showLine={{ showLeafIcon: false }}
        treeData={data}
        expandedKeys={term ? expanded : (userExpanded ?? expanded)}
        onExpand={(keys) => setUserExpanded(keys as string[])}
        onSelect={(keys) => keys[0] && void navigate({ to: '/org-units/$orgUnitId', params: { orgUnitId: String(keys[0]) } })}
        selectable
      />
    </div>
  );
}
