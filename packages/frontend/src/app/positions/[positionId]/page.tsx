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
import { tr } from '@/lib/i18n';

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
      message.success(tr('Position deleted'));
      void navigate({ to: '/positions' });
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not delete'));
    }
  };

  return (
    <div className="k-page">
      <PageHeader
        breadcrumb={<Link to="/positions" className="k-link-muted">{tr('Open positions')}</Link>}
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
                {tr('Edit')}
              </Button>
              <Popconfirm title={tr('Delete this position?')} description={tr('To keep the record, set it to cancelled instead.')} okText={tr('Delete')} okButtonProps={{ danger: true }} onConfirm={remove}>
                <Button danger icon={<DeleteOutlined />}>
                  {tr('Delete')}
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
          title={tr('This position is {status}. Take the ads down, then remove them here.', { status: POSITION_STATUS_META[p.status].label.toLowerCase() })}
          description={<AdLinks ads={p.ads} />}
        />
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <Card className="k-card" title={tr('Description')}>
            {p.description ? (
              <Markdown>{p.description}</Markdown>
            ) : (
              <span className="k-muted">{tr('No description yet')}</span>
            )}
          </Card>
        </Col>
        <Col xs={24} xl={8}>
          <div className="k-stack">
            <Card className="k-card" title={tr('Details')}>
              <Descriptions
                column={1}
                size="small"
                colon={false}
                className="k-desc"
                items={[
                  { key: 'manager', label: tr('Hiring manager'), children: p.hiring_manager_id ? <PersonLink id={p.hiring_manager_id}>{p.hiring_manager_name}</PersonLink> : '—' },
                  { key: 'location', label: tr('Location'), children: [p.location, p.country_code].filter(Boolean).join(', ') || '—' },
                  { key: 'start', label: tr('Target start'), children: <span className="k-tabular">{fmtDate(p.target_start_date)}</span> },
                  { key: 'opened', label: tr('Opened'), children: <span className="k-tabular">{fmtDate(p.opened_on)}</span> },
                  ...(p.filled_by_person_id ? [{ key: 'filled', label: tr('Filled by'), children: <PersonLink id={p.filled_by_person_id}>{p.filled_by_name}</PersonLink> }] : []),
                  {
                    key: 'external',
                    label: tr('Announced'),
                    children: (
                      <span className="k-inline-gap">
                        {ANNOUNCED[p.external ? 'external' : 'internal']}
                        {onCareerPage && <a href={`/careers/${p.id}`} target="_blank" rel="noreferrer">{tr('View career page')}</a>}
                      </span>
                    ),
                  },
                  { key: 'ads', label: tr('Published on'), children: <AdLinks ads={p.ads} /> },
                  ...(p.job_url ? [{ key: 'url', label: tr('Apply at'), children: <a href={p.job_url} target="_blank" rel="noreferrer">{tr('Open page')}</a> }] : []),
                  ...(p.contact_email ? [{ key: 'contact', label: tr('Contact'), children: <a href={`mailto:${p.contact_email}`}>{p.contact_email}</a> }] : []),
                ]}
              />
            </Card>
            <Card className="k-card" title={tr('History')}>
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
