import { useNavigate } from '@tanstack/react-router';
import { Button, Card, Tag } from 'antd';
import type { TrainingRecord } from '@schaffe/shared';
import { useMyTrainings } from '@/api/trainings';
import { EmptyState, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate, relativeDays } from '@/lib/format';
import { ATTEMPT_STATUS_META, TRAINING_STATUS_META } from '@/lib/trainings';
import { tr } from '@/lib/i18n';

const ACTION = { in_progress: tr('Continue'), failed: tr('Try again'), passed: tr('Open again') };

export function MyTrainingsTab({ personId }: { personId: string | null }) {
  const navigate = useNavigate();
  const records = useMyTrainings(personId);
  if (records.isError) return <QueryError error={records.error} onRetry={() => void records.refetch()} />;
  return (
    <Card className="k-card" styles={{ body: { padding: 0 } }}>
      <UrlTable<TrainingRecord>
        rowKey="id"
        size="middle"
        loading={Boolean(personId) && records.isPending}
        dataSource={records.data ?? []}
        pagination={{ pageSize: 25, hideOnSinglePage: true }}
        scroll={{ x: 760 }}
        locale={{ emptyText: <EmptyState title={tr('Nothing to do')} description={tr('No training is assigned to you.')} /> }}
        columns={[
          { title: tr('Training'), dataIndex: 'training_title', render: (t: string) => <strong>{t}</strong> },
          { title: tr('Status'), dataIndex: 'status', width: 120, render: (_, r) => <Tag color={TRAINING_STATUS_META[r.status].color}>{TRAINING_STATUS_META[r.status].label}</Tag> },
          {
            title: tr('Due'),
            dataIndex: 'due_on',
            width: 210,
            render: (_, r) => (
              <span className="k-tabular">
                {fmtDate(r.due_on)} {r.status !== 'completed' && <span className="k-muted">· {relativeDays(r.due_on)}</span>}
              </span>
            ),
          },
          { title: tr('Completed'), dataIndex: 'completed_on', width: 120, render: (d: string | null) => <span className="k-tabular">{fmtDate(d)}</span> },
          {
            title: tr('Last result'),
            key: 'result',
            width: 170,
            render: (_, r) => (r.attempt_status ? `${ATTEMPT_STATUS_META[r.attempt_status].label}${r.score === null ? '' : ` · ${r.score} %`}` : <span className="k-muted">{tr('Not started')}</span>),
          },
          {
            key: 'open',
            align: 'right',
            width: 140,
            render: (_, r) =>
              r.has_course ? (
                <Button type={r.status === 'completed' ? 'default' : 'primary'} size="small" onClick={() => void navigate({ to: '/trainings/$trainingId', params: { trainingId: r.training_id } })}>
                  {r.attempt_status ? ACTION[r.attempt_status] : r.status === 'completed' ? tr('Open again') : tr('Start')}
                </Button>
              ) : (
                <span className="k-muted">{tr('No course yet')}</span>
              ),
          },
        ]}
      />
    </Card>
  );
}
