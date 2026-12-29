import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, App, Button, Card, Col, Descriptions, Popconfirm, Row, Space } from 'antd';
import { useState } from 'react';
import type { Position } from '@schaffe/shared';
import { usePositionHistory } from '@/api/changeLog';
import { useDeletePosition, usePosition } from '@/api/positions';
import { useFeatures } from '@/api/features';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { AdLinks, PositionStatusTag } from '@/components/positions/PositionBits';
import { PositionDialog } from '@/components/positions/PositionDialog';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { Markdown } from '@/components/ui/Markdown';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, NotFound, QueryError } from '@/components/ui/states';
import { WorkerTypeTag } from '@/components/ui/tags';
import { fmtDate } from '@/lib/format';
import { ANNOUNCED, POSITION_STATUS_META } from '@/lib/positions';
import { positionRoute } from '@/router';

export default function PositionPage() {
  const { positionId } = positionRoute.useParams();
  const position = usePosition(positionId);
  if (position.isPending) return <div className="k-page"><CardSkeleton rows={8} /></div>;
  if (position.error) return <div className="k-page"><QueryError error={position.error} onRetry={() => void position.refetch()} /></div>;
  if (!position.data) return <NotFound what="Position" />;
  return <PositionView p={position.data} />;
}

function PositionView({ p }: { p: Position }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const history = usePositionHistory(p.id);
  const del = useDeletePosition();
  const [editing, setEditing] = useState(false);
  const onCareerPage = useFeatures()('careers') && p.external && p.status === 'open';
  const closed = p.status === 'filled' || p.status === 'cancelled' || p.status === 'on_hold';

  const remove = async () => {
    try {
      await del.mutateAsync(p.id);
      message.success('Position deleted');
      void navigate({ to: '/positions' });
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not delete');
    }
  };

  return (
    <div className="k-page">
      <PageHeader
        breadcrumb={<Link to="/positions" className="k-link-muted">Open positions</Link>}
        title={p.title}
        subtitle={
          <span className="k-inline-gap">
            <OrgUnitLink id={p.org_unit_id}>{p.org_unit_name}</OrgUnitLink>
            <PositionStatusTag status={p.status} />
            <WorkerTypeTag type={p.worker_type} />
          </span>
        }
        extra={
          p.can_edit && (
            <Space>
              <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Popconfirm title="Delete this position?" description="To keep the record, set it to cancelled instead." okText="Delete" okButtonProps={{ danger: true }} onConfirm={remove}>
                <Button danger icon={<DeleteOutlined />}>
                  Delete
                </Button>
              </Popconfirm>
            </Space>
          )
        }
      />
      {closed && p.can_edit && p.ads.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={`This position is ${POSITION_STATUS_META[p.status].label.toLowerCase()}. Take the ads down, then remove them here.`}
          description={<AdLinks ads={p.ads} />}
        />
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <Card className="k-card" title="Description">
            {p.description ? (
              <Markdown>{p.description}</Markdown>
            ) : (
              <span className="k-muted">No description yet</span>
            )}
          </Card>
        </Col>
        <Col xs={24} xl={8}>
          <div className="k-stack">
            <Card className="k-card" title="Details">
              <Descriptions
                column={1}
                size="small"
                colon={false}
                className="k-desc"
                items={[
                  { key: 'manager', label: 'Hiring manager', children: p.hiring_manager_id ? <PersonLink id={p.hiring_manager_id}>{p.hiring_manager_name}</PersonLink> : '—' },
                  { key: 'location', label: 'Location', children: [p.location, p.country_code].filter(Boolean).join(', ') || '—' },
                  { key: 'start', label: 'Target start', children: <span className="k-tabular">{fmtDate(p.target_start_date)}</span> },
                  { key: 'opened', label: 'Opened', children: <span className="k-tabular">{fmtDate(p.opened_on)}</span> },
                  ...(p.filled_by_person_id ? [{ key: 'filled', label: 'Filled by', children: <PersonLink id={p.filled_by_person_id}>{p.filled_by_name}</PersonLink> }] : []),
                  {
                    key: 'external',
                    label: 'Announced',
                    children: (
                      <span className="k-inline-gap">
                        {ANNOUNCED[p.external ? 'external' : 'internal']}
                        {onCareerPage && <a href={`/careers/${p.id}`} target="_blank" rel="noreferrer">View career page</a>}
                      </span>
                    ),
                  },
                  { key: 'ads', label: 'Published on', children: <AdLinks ads={p.ads} /> },
                  ...(p.job_url ? [{ key: 'url', label: 'Apply at', children: <a href={p.job_url} target="_blank" rel="noreferrer">Open</a> }] : []),
                  ...(p.contact_email ? [{ key: 'contact', label: 'Contact', children: <a href={`mailto:${p.contact_email}`}>{p.contact_email}</a> }] : []),
                ]}
              />
            </Card>
            <Card className="k-card" title="History">
              <ChangeHistory
                subjectId=""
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
      <PositionDialog target={editing ? p : null} onClose={() => setEditing(false)} />
    </div>
  );
}
