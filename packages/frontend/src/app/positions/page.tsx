import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Input, Segmented, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { JOB_BOARDS, type Position } from '@schaffe/shared';
import { useOrgUnitDescendants } from '@/api/orgUnits';
import { usePositionRights, usePositions } from '@/api/positions';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { BoardTags, PositionStatusTag } from '@/components/positions/PositionBits';
import { PositionDialog } from '@/components/positions/PositionDialog';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, QueryError } from '@/components/ui/states';
import { WorkerTypeTag } from '@/components/ui/tags';
import { fmtDate } from '@/lib/format';
import { JOB_BOARD_LABEL } from '@/lib/positions';
import { validatePositionsSearch, type PositionsSearch } from '@/lib/search-params';
import { positionsRoute } from '@/router';

export default function PositionsPage() {
  const search = positionsRoute.useSearch();
  const navigate = useNavigate();
  const positions = usePositions();
  const { isHr, canCreate } = usePositionRights();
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
        title="Open positions"
        subtitle="Jobs we want to fill, and where they are published"
        extra={
          canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              New position
            </Button>
          )
        }
      />
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        <div className="k-filterbar">
          <Input
            allowClear
            prefix={<SearchOutlined className="k-muted" />}
            placeholder="Title, unit, location…"
            aria-label="Filter positions"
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
                  { value: 'open', label: 'Open' },
                  { value: 'all', label: 'All, incl. drafts and closed' },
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
            scroll={{ x: 1000 }}
            locale={{ emptyText: loading ? ' ' : <EmptyState title="No positions found" /> }}
            columns={[
              {
                title: 'Title',
                key: 'title',
                render: (_, p) => (
                  <Link to="/positions/$positionId" params={{ positionId: p.id }} className="k-link" style={{ fontWeight: 550 }}>
                    {p.title}
                  </Link>
                ),
              },
              { title: 'Unit', key: 'unit', width: 190, render: (_, p) => <OrgUnitLink id={p.org_unit_id}>{p.org_unit_name}</OrgUnitLink> },
              {
                title: 'Hiring manager',
                key: 'manager',
                width: 170,
                render: (_, p) => (p.hiring_manager_id ? <PersonLink id={p.hiring_manager_id}>{p.hiring_manager_name}</PersonLink> : <span className="k-muted">—</span>),
              },
              { title: 'Type', key: 'type', width: 120, render: (_, p) => <WorkerTypeTag type={p.worker_type} /> },
              { title: 'Location', key: 'location', width: 110, render: (_, p) => p.location ?? <span className="k-muted">—</span> },
              { title: 'Opened', key: 'opened', width: 110, render: (_, p) => <span className="k-tabular">{fmtDate(p.opened_on)}</span> },
              { title: 'Job boards', key: 'boards', width: 220, render: (_, p) => <BoardTags boards={p.boards} /> },
              { title: 'Status', key: 'status', width: 100, render: (_, p) => <PositionStatusTag status={p.status} /> },
            ]}
          />
        )}
      </Card>
      {isHr && <Feeds />}
      <PositionDialog target={creating ? 'new' : null} onClose={() => setCreating(false)} />
    </div>
  );
}

/** HR: the URLs to register with the job boards. */
function Feeds() {
  return (
    <Card className="k-card" title="Job board feeds">
      <p className="k-muted" style={{ marginTop: 0 }}>
        Register each URL once with the board. It then picks up new positions and removes closed ones on its own schedule. The feeds are public and list only
        open positions selected for that board. For LinkedIn, add your company page id as <code>?companyId=…</code>
      </p>
      <div className="k-rows">
        {JOB_BOARDS.map((b) => (
          <div key={b} className="k-row-item">
            <span>{JOB_BOARD_LABEL[b]}</span>
            <Typography.Text copyable className="k-mono">
              {`${window.location.origin}/api/jobs/feed/${b}.xml`}
            </Typography.Text>
          </div>
        ))}
      </div>
    </Card>
  );
}
