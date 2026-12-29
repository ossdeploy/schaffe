import type { ErasureRequest, RetentionPeriod, RetentionRun } from '@schaffe/shared';
import { App, Button, Card, Form, InputNumber, Popconfirm, Space, Table } from 'antd';
import { useMe } from '@/api/auth';
import { useErasePerson, useErasureRequests, useRetentionPeriods, useRetentionRuns, useSetRetentionPeriod, useWithdrawErasure } from '@/api/retention';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, NotFound, QueryError } from '@/components/ui/states';

const KINDS: Record<RetentionPeriod['kind'], { label: string; from: string }> = {
  people: { label: 'Person, memberships, reporting lines, attributes', from: 'after the end of the year they left' },
  growth_talks: { label: 'Growth talks and private notes', from: 'after the last day' },
  okrs: { label: 'Personal OKRs', from: 'after the last day' },
  bonus_goals: { label: 'Goals', from: 'after the last day' },
};

/** Retention periods, what the scheduled deletion removed, and erasure of single people (HR). */
export default function RetentionPage() {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const periods = useRetentionPeriods(isHr);
  const runs = useRetentionRuns(isHr);
  const requests = useErasureRequests(isHr);
  const erase = useErasePerson();
  const withdraw = useWithdrawErasure();
  const { message } = App.useApp();
  if (!isHr) return <NotFound what="Page" />;

  const done = (text: string) => ({ onSuccess: () => void message.success(text), onError: (e: Error) => void message.error(e.message) });

  return (
    <div className="k-page">
      <PageHeader title="Retention" subtitle="How long data of people who left is kept, and erasure of single people" />
      <Card title="Erasure requests" style={{ marginBottom: 16 }}>
        {requests.isError ? (
          <QueryError error={requests.error} onRetry={() => void requests.refetch()} compact />
        ) : (
          <Table<ErasureRequest>
            rowKey="id"
            size="middle"
            loading={requests.isPending}
            dataSource={requests.data}
            pagination={{ hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <EmptyState title="No open requests" description="Request an erasure on the page of a person who has left. A second person from HR approves it here." /> }}
            columns={[
              { title: 'Person', dataIndex: 'person_name' },
              { title: 'Requested', dataIndex: 'created_at', render: (d: string) => d.slice(0, 10) },
              {
                key: 'actions',
                align: 'right',
                render: (_, r) => (
                  <Space>
                    <Button size="small" type="text" loading={withdraw.isPending} onClick={() => withdraw.mutate(r.id, done('Request withdrawn'))}>
                      Withdraw
                    </Button>
                    {r.is_mine ? (
                      <span className="k-muted">Another person from HR must approve</span>
                    ) : (
                      <Popconfirm
                        title={`Erase ${r.person_name} for good?`}
                        description="Also from the change log. This cannot be undone."
                        okText="Erase"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => erase.mutate(r.person_id, done('Person erased'))}
                      >
                        <Button size="small" danger loading={erase.isPending}>
                          Approve and erase
                        </Button>
                      </Popconfirm>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        )}
      </Card>
      <Card title="Retention periods" style={{ marginBottom: 16 }}>
        <p className="k-muted">Data past its period is deleted automatically, change log included. A new period takes effect after one day. Without a period nothing is deleted.</p>
        {periods.isError ? (
          <QueryError error={periods.error} onRetry={() => void periods.refetch()} compact />
        ) : (
          periods.data?.map((p) => <PeriodForm key={`${p.kind}${p.updated_at}`} period={p} />)
        )}
      </Card>
      <Card title="Deleted automatically">
        {runs.isError ? (
          <QueryError error={runs.error} onRetry={() => void runs.refetch()} compact />
        ) : (
          <Table<RetentionRun>
            rowKey="id"
            size="middle"
            loading={runs.isPending}
            dataSource={runs.data}
            pagination={{ hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <EmptyState title="Nothing deleted yet" /> }}
            columns={[
              { title: 'Date', dataIndex: 'run_on' },
              { title: 'Data', dataIndex: 'kind', render: (k: RetentionPeriod['kind']) => KINDS[k].label },
              { title: 'People', dataIndex: 'people', align: 'right' },
              { title: 'Records', dataIndex: 'deleted_rows', align: 'right' },
            ]}
          />
        )}
      </Card>
    </div>
  );
}

function PeriodForm({ period }: { period: RetentionPeriod }) {
  const setPeriod = useSetRetentionPeriod();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ months: number | null }>();
  const months = Form.useWatch('months', form) ?? null;
  const { label, from } = KINDS[period.kind];
  const save = () =>
    setPeriod.mutate({ kind: period.kind, months }, { onSuccess: () => void message.success('Period saved'), onError: (e) => void message.error(e.message) });

  return (
    <Form form={form} layout="inline" initialValues={{ months: period.months }} style={{ marginBottom: 12 }}>
      <Form.Item name="months" label={label} extra={from}>
        <InputNumber min={0} max={1200} precision={0} suffix="months" placeholder="Keep" style={{ width: 150 }} />
      </Form.Item>
      <Popconfirm
        title={months === null ? 'Stop deleting this data?' : `Delete this data ${months} months ${from}?`}
        description={months === null ? undefined : 'Applies to everyone who has left, from tomorrow on. Deleted data cannot be restored.'}
        okText="Save"
        onConfirm={save}
      >
        <Button disabled={months === period.months} loading={setPeriod.isPending}>
          Save
        </Button>
      </Popconfirm>
    </Form>
  );
}
