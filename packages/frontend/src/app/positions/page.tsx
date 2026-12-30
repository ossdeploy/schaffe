import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Input, Segmented } from 'antd';
import { useMemo, useState } from 'react';
import type { Position } from '@schaffe/shared';
import { useOrgUnitDescendants } from '@/api/orgUnits';
import { usePositionRights, usePositions } from '@/api/positions';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { AdLinks, PositionStatusTag } from '@/components/positions/PositionBits';
import { PositionDialog } from '@/components/positions/PositionDialog';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, QueryError } from '@/components/ui/states';
import { WorkerTypeTag } from '@/components/ui/tags';
import { fmtDate } from '@/lib/format';
import { ANNOUNCED } from '@/lib/positions';
import { validatePositionsSearch, type PositionsSearch } from '@/lib/search-params';
import { positionsRoute } from '@/router';
import { tr } from '@/lib/i18n';

export default function PositionsPage() {
  const search = positionsRoute.useSearch();
  const navigate = useNavigate();
  const positions = usePositions();
  const { canCreate } = usePositionRights();
  const subtree = useOrgUnitDescendants(search.unit);
  const [creating, setCreating] = useState(false);

  const update = (patch: Partial<PositionsSearch>) =>
    void navigate({ to: '/positions', search: (prev) => validatePositionsSearch({ ...prev, ...patch }), replace: true });

  const rows = useMemo(() => {
    const term = search.q?.toLowerCase();
    const units = search.unit ? new Set((subtree.data ?? []).map((u) => u.id)) : null;
    return (positions.data ?? []).filter(
      (p) =>
        (search.status === 'all' || p.status === 'open') &&
        (!units || units.has(p.org_unit_id)) &&
        (!term || `${p.title} ${p.org_unit_name} ${p.location ?? ''}`.toLowerCase().includes(term)),
    );
  }, [positions.data, subtree.data, search.q, search.status, search.unit]);
  const error = positions.error ?? subtree.error;
  const loading = positions.isPending || (Boolean(search.unit) && subtree.isPending);

  return (
    <div className="k-page">
      <PageHeader
        title={tr('Open positions')}
        subtitle={tr('Jobs we want to fill, and where they are published')}
        extra={
          canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              {tr('New position')}
            </Button>
          )
        }
      />
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        <div className="k-filterbar">
          <Input
            allowClear
            prefix={<SearchOutlined className="k-muted" />}
            placeholder={tr('Title, unit, location…')}
            aria-label={tr('Filter positions')}
            value={search.q ?? ''}
            onChange={(e) => update({ q: e.target.value || undefined })}
            style={{ width: 240 }}
          />
          <OrgUnitTreeSelect value={search.unit} onChange={(unit) => update({ unit })} style={{ width: 220 }} />
          {canCreate && (
            <div className="k-filterbar-right">
              <Segmented
                value={search.status ?? 'open'}
                onChange={(v) => update({ status: v === 'all' ? 'all' : undefined })}
                options={[
                  { value: 'open', label: tr('Open') },
                  { value: 'all', label: tr('All, incl. drafts and closed') },
                ]}
              />
            </div>
          )}
        </div>
        {error ? (
          <QueryError error={error} onRetry={() => void (positions.error ? positions : subtree).refetch()} />
        ) : (
          <UrlTable<Position>
            rowKey="id"
            size="middle"
            dataSource={rows}
            loading={loading}
            pagination={{ pageSize: 25, hideOnSinglePage: true }}
            scroll={{ x: 1120 }}
            locale={{ emptyText: loading ? ' ' : <EmptyState title={tr('No positions found')} /> }}
            columns={[
              {
                title: tr('Title'),
                key: 'title',
                render: (_, p) => (
                  <Link to="/positions/$positionId" params={{ positionId: p.id }} className="k-link" style={{ fontWeight: 550 }}>
                    {p.title}
                  </Link>
                ),
              },
              { title: tr('Unit'), key: 'unit', width: 160, render: (_, p) => <OrgUnitLink id={p.org_unit_id}>{p.org_unit_name}</OrgUnitLink> },
              {
                title: tr('Hiring manager'),
                key: 'manager',
                width: 140,
                render: (_, p) => (p.hiring_manager_id ? <PersonLink id={p.hiring_manager_id}>{p.hiring_manager_name}</PersonLink> : <span className="k-muted">—</span>),
              },
              { title: tr('Type'), key: 'type', width: 110, render: (_, p) => <WorkerTypeTag type={p.worker_type} /> },
              { title: tr('Location'), key: 'location', width: 110, render: (_, p) => p.location ?? <span className="k-muted">—</span> },
              { title: tr('Opened'), key: 'opened', width: 110, render: (_, p) => <span className="k-tabular">{fmtDate(p.opened_on)}</span> },
              { title: tr('Announced'), key: 'external', width: 160, render: (_, p) => ANNOUNCED[p.external ? 'external' : 'internal'] },
              { title: tr('Published on'), key: 'ads', width: 150, render: (_, p) => <AdLinks ads={p.ads} short /> },
              { title: tr('Status'), key: 'status', width: 90, render: (_, p) => <PositionStatusTag status={p.status} /> },
            ]}
          />
        )}
      </Card>
      <PositionDialog target={creating ? 'new' : null} onClose={() => setCreating(false)} />
    </div>
  );
}
