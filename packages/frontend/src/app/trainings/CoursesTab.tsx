import { PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Space, Upload } from 'antd';
import { useState } from 'react';
import { MAX_SCORM_PACKAGE_MB, type Training, type TrainingAssignment } from '@schaffe/shared';
import { useDeleteAssignment, useDeleteTraining, useSaveTraining, useTrainingAssignments, useTrainings } from '@/api/trainings';
import { AssignTrainingDialog, type AssignTarget } from '@/components/trainings/AssignTrainingDialog';
import { OrgUnitLink } from '@/components/ui/links';
import { EmptyState, QueryError } from '@/components/ui/states';
import { ApiError } from '@/api/client';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate } from '@/lib/format';

/** Courses and to whom they are assigned (HR). */
export function CoursesTab() {
  const { message } = App.useApp();
  const trainings = useTrainings();
  const assignments = useTrainingAssignments();
  const removeTraining = useDeleteTraining();
  const removeAssignment = useDeleteAssignment();
  const [editing, setEditing] = useState<Training | 'new' | null>(null);
  const [assigning, setAssigning] = useState<AssignTarget | null>(null);
  const failed = (e: Error) => void message.error(e instanceof ApiError && e.status === 409 ? 'People have results in this training. Withdraw its assignments instead.' : e.message);

  const error = trainings.error ?? assignments.error;
  if (error) return <QueryError error={error} onRetry={() => void Promise.all([trainings.refetch(), assignments.refetch()])} />;
  return (
    <div className="k-stack">
      <Card
        className="k-card"
        title="Courses"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            New training
          </Button>
        }
        styles={{ body: { padding: 0 } }}
      >
        <UrlTable<Training>
          rowKey="id"
          size="middle"
          loading={trainings.isPending}
          dataSource={trainings.data ?? []}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          scroll={{ x: 800 }}
          locale={{ emptyText: <EmptyState title="No trainings yet" description="Export a course from your authoring tool as SCORM 1.2 or 2004 and add it here." /> }}
          columns={[
            {
              title: 'Training',
              key: 'title',
              render: (_, t) => (
                <>
                  <strong>{t.title}</strong>
                  {t.description && <div className="k-muted">{t.description}</div>}
                </>
              ),
            },
            { title: 'Course', key: 'package', render: (_, t) => (t.package_name ? <Link to="/trainings/$trainingId" params={{ trainingId: t.id }} className="k-link">{t.package_name}</Link> : <span className="k-muted">None yet</span>) },
            { title: 'Uploaded', dataIndex: 'package_uploaded_at', width: 120, render: (d: string | null) => <span className="k-tabular">{fmtDate(d)}</span> },
            {
              key: 'actions',
              align: 'right',
              render: (_, t) => (
                <Space>
                  <Button size="small" type="primary" ghost onClick={() => setAssigning({ trainingId: t.id })}>
                    Assign
                  </Button>
                  <Button size="small" onClick={() => setEditing(t)}>
                    Edit
                  </Button>
                  <Popconfirm title={`Delete ${t.title}?`} description="With its course and assignments." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => removeTraining.mutate(t.id, { onError: failed })}>
                    <Button size="small" type="text" danger>
                      Delete
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Card className="k-card" title="Assignments" styles={{ body: { padding: 0 } }}>
        <UrlTable<TrainingAssignment> name="assignments"
          rowKey="id"
          size="middle"
          loading={assignments.isPending}
          dataSource={assignments.data ?? []}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          scroll={{ x: 900 }}
          locale={{ emptyText: <EmptyState title="Nothing assigned yet" /> }}
          columns={[
            { title: 'Training', dataIndex: 'training_title' },
            { title: 'Assigned to', key: 'unit', render: (_, a) => <><OrgUnitLink id={a.org_unit_id}>{a.org_unit_name}</OrgUnitLink> <span className="k-muted">{a.include_subunits ? 'and units below' : 'only this unit'}</span></> },
            { title: 'Assigned', dataIndex: 'assigned_on', width: 120, render: (d: string) => <span className="k-tabular">{d}</span> },
            { title: 'Due', dataIndex: 'due_on', width: 120, render: (d: string) => <span className="k-tabular">{d}</span> },
            { title: 'Completed', key: 'completed', align: 'right', width: 130, render: (_, a) => `${a.completed} of ${a.people}` },
            {
              key: 'actions',
              align: 'right',
              render: (_, a) => (
                <Space>
                  <Button size="small" onClick={() => setAssigning({ assignment: a })}>
                    Edit
                  </Button>
                  <Popconfirm
                    title="Withdraw this assignment?"
                    description="It disappears from the dashboard, its past included. Results of people are kept."
                    okText="Withdraw"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => removeAssignment.mutate(a.id, { onError: failed })}
                  >
                    <Button size="small" type="text" danger>
                      Withdraw
                    </Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Modal open={Boolean(editing)} onCancel={() => setEditing(null)} footer={null} destroyOnHidden width={520} title={editing === 'new' ? 'New training' : 'Edit training'}>
        {editing && <TrainingForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      </Modal>
      <AssignTrainingDialog target={assigning} onClose={() => setAssigning(null)} />
    </div>
  );
}

function TrainingForm({ initial, onClose }: { initial: Training | null; onClose: () => void }) {
  const { message } = App.useApp();
  const save = useSaveTraining();
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string | null>(null);
  // set once created, so that a second try after a bad file does not create it twice
  const [id, setId] = useState(initial?.id);

  const submit = async (v: { title: string; description?: string }) => {
    setError(null);
    try {
      const saved = await save.mutateAsync({ id, values: { title: v.title.trim(), description: v.description?.trim() || null }, file });
      setId(saved.id);
      if (saved.uploadError) return setError(`Saved, but the course was not accepted: ${saved.uploadError.message}`);
      void message.success('Training saved');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Form layout="vertical" requiredMark={false} onFinish={submit} initialValues={{ title: initial?.title, description: initial?.description ?? undefined }}>
      <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Which training?' }]}>
        <Input maxLength={200} autoFocus />
      </Form.Item>
      <Form.Item name="description" label="Description">
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={2000} />
      </Form.Item>
      <Form.Item
        label={initial?.package_name ? 'Replace the course' : 'Course'}
        extra={`SCORM 1.2 or 2004, one zip file up to ${MAX_SCORM_PACKAGE_MB} MB.${initial?.package_name ? ' People in the middle of it start again; results are kept.' : ''}`}
      >
        <Upload accept=".zip" maxCount={1} beforeUpload={(f) => { setFile(f); return false; }} onRemove={() => setFile(undefined)}>
          <Button icon={<UploadOutlined />}>Choose file</Button>
        </Upload>
      </Form.Item>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </Form>
  );
}
