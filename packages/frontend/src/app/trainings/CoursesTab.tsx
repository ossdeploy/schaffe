import { Link } from '@tanstack/react-router';
import { App, Button, Card, Popconfirm, Space } from 'antd';
import { useState } from 'react';
import type { Training, TrainingAssignment } from '@schaffe/shared';
import { useDeleteAssignment, useDeleteTraining, useTrainingAssignments, useTrainings } from '@/api/trainings';
import { AssignTrainingDialog, type AssignTarget } from '@/components/trainings/AssignTrainingDialog';
import { TrainingDialog } from '@/components/trainings/TrainingDialog';
import { OrgUnitLink } from '@/components/ui/links';
import { EmptyState, QueryError } from '@/components/ui/states';
import { ApiError } from '@/api/client';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate } from '@/lib/format';
import { tr } from '@/lib/i18n';

/** Courses and to whom they are assigned (HR). */
export function CoursesTab() {
  const { message } = App.useApp();
  const trainings = useTrainings();
  const assignments = useTrainingAssignments();
  const removeTraining = useDeleteTraining();
  const removeAssignment = useDeleteAssignment();
  const [editing, setEditing] = useState<Training | null>(null);
  const [assigning, setAssigning] = useState<AssignTarget | null>(null);
  const failed = (e: Error) => void message.error(e instanceof ApiError && e.status === 409 ? tr('People have results in this training. Withdraw its assignments instead.') : e.message);

  const error = trainings.error ?? assignments.error;
  if (error) return <QueryError error={error} onRetry={() => void Promise.all([trainings.refetch(), assignments.refetch()])} />;
  return (
    <div className="k-stack">
      <Card
        className="k-card"
        title={tr('Courses')}
        styles={{ body: { padding: 0 } }}
      >
        <UrlTable<Training>
          rowKey="id"
          size="middle"
          loading={trainings.isPending}
          dataSource={trainings.data ?? []}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          scroll={{ x: 800 }}
          locale={{ emptyText: <EmptyState title={tr('No trainings yet')} description={tr('Export a course from your authoring tool as SCORM 1.2 or 2004 and add it here.')} /> }}
          columns={[
            {
              title: tr('Training'),
              key: 'title',
              render: (_, t) => (
                <>
                  <strong>{t.title}</strong>
                  {t.description && <div className="k-muted">{t.description}</div>}
                </>
              ),
            },
            { title: tr('Course'), key: 'package', render: (_, t) => (t.package_name ? <Link to="/trainings/$trainingId" params={{ trainingId: t.id }} className="k-link">{t.package_name}</Link> : <span className="k-muted">{tr('None yet')}</span>) },
            { title: tr('Uploaded'), dataIndex: 'package_uploaded_at', width: 120, render: (d: string | null) => <span className="k-tabular">{fmtDate(d)}</span> },
            {
              key: 'actions',
              align: 'right',
              render: (_, t) => (
                <Space>
                  <Button size="small" type="primary" ghost onClick={() => setAssigning({ trainingId: t.id })}>
                    {tr('Assign')}
                  </Button>
                  <Button size="small" onClick={() => setEditing(t)}>
                    {tr('Edit')}
                  </Button>
                  <Popconfirm title={tr('Delete {title}?', { title: t.title })} description={tr('With its course and assignments.')} okText={tr('Delete')} okButtonProps={{ danger: true }} onConfirm={() => removeTraining.mutate(t.id, { onError: failed })}>
                    <Button size="small" type="text" danger>
                      {tr('Delete')}
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Card className="k-card" title={tr('Assignments')} styles={{ body: { padding: 0 } }}>
        <UrlTable<TrainingAssignment> name="assignments"
          rowKey="id"
          size="middle"
          loading={assignments.isPending}
          dataSource={assignments.data ?? []}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          scroll={{ x: 900 }}
          locale={{ emptyText: <EmptyState title={tr('Nothing assigned yet')} /> }}
          columns={[
            { title: tr('Training'), dataIndex: 'training_title' },
            { title: tr('Assigned to'), key: 'unit', render: (_, a) => <><OrgUnitLink id={a.org_unit_id}>{a.org_unit_name}</OrgUnitLink> <span className="k-muted">{a.include_subunits ? tr('and units below') : tr('only this unit')}</span></> },
            { title: tr('Assigned'), dataIndex: 'assigned_on', width: 120, render: (d: string) => <span className="k-tabular">{d}</span> },
            { title: tr('Due'), dataIndex: 'due_on', width: 120, render: (d: string) => <span className="k-tabular">{d}</span> },
            { title: tr('Completed'), key: 'completed', align: 'right', width: 130, render: (_, a) => tr('{completed} of {people}', { completed: a.completed, people: a.people }) },
            {
              key: 'actions',
              align: 'right',
              render: (_, a) => (
                <Space>
                  <Button size="small" onClick={() => setAssigning({ assignment: a })}>
                    {tr('Edit')}
                  </Button>
                  <Popconfirm
                    title={tr('Withdraw this assignment?')}
                    description={tr('It disappears from the dashboard, its past included. Results of people are kept.')}
                    okText={tr('Withdraw')}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => removeAssignment.mutate(a.id, { onError: failed })}
                  >
                    <Button size="small" type="text" danger>
                      {tr('Withdraw')}
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <TrainingDialog target={editing} onClose={() => setEditing(null)} />
      <AssignTrainingDialog target={assigning} onClose={() => setAssigning(null)} />
    </div>
  );
}
