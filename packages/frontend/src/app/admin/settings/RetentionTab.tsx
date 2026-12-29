import type { ErasureRequest, RetentionPeriod, RetentionRun } from '@schaffe/shared';
import { Alert, App, Button, Card, Collapse, InputNumber, Modal, Popconfirm, Radio, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useErasePerson, useErasureRequests, useRetentionPeriods, useRetentionRuns, useSetRetentionPeriod, useWithdrawErasure } from '@/api/retention';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate } from '@/lib/format';
import { useUrlChoice } from '@/lib/url-state';

type Kind = RetentionPeriod['kind'];
const KINDS: Record<Kind, { label: string; description: string }> = {
  people: { label: 'Personal data', description: 'Profile, memberships, reporting lines and attributes' },
  growth_talks: { label: 'Growth talks', description: 'Talks and private notes' },
  okrs: { label: 'Personal OKRs', description: 'OKRs owned by the person' },
  bonus_goals: { label: 'Goals', description: 'Goals tied to the bonus' },
};
const ORDER = Object.keys(KINDS) as Kind[];

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const duration = (months: number) => (months > 0 && months % 12 === 0 ? plural(months / 12, 'year') : plural(months, 'month'));
const start = (kind: Kind) => (kind === 'people' ? 'the end of the year they left' : 'their last day');
const summary = ({ kind, months }: Pick<RetentionPeriod, 'kind' | 'months'>) =>
  months === null ? 'Kept, never deleted' : months === 0 ? `Deleted after ${start(kind)}` : `Deleted ${duration(months)} after ${start(kind)}`;
/** Same rule as schaffe.retention_due(), for somebody whose last day is today. */
const exampleDate = (kind: Kind, months: number) =>
  (kind === 'people' ? dayjs().add(1, 'year').startOf('year') : dayjs().add(1, 'day')).add(months, 'month').format('YYYY-MM-DD');

/** Top to bottom by job: decide on waiting erasures, set the periods, look up what was deleted. */
export function RetentionTab() {
  return (
    <>
      <ErasureRequests />
      <Periods />
      <DeletionLog />
    </>
  );
}

/** Shown only while there is something to decide. */
function ErasureRequests() {
  const requests = useErasureRequests(true);
  const erase = useErasePerson();
  const withdraw = useWithdrawErasure();
  const { message } = App.useApp();
  const done = (text: string) => ({ onSuccess: () => void message.success(text), onError: (e: Error) => void message.error(e.message) });

  if (requests.isError) return <QueryError error={requests.error} onRetry={() => void requests.refetch()} compact />;
  if (!requests.data?.length) return null;
  return (
    <Card title={`Erasure requests · ${requests.data.length}`} style={{ marginBottom: 16 }}>
      <div className="k-rows">
        {requests.data.map((r: ErasureRequest) => (
          <div key={r.id} className="k-row-item">
            <div>
              <div style={{ fontWeight: 550 }}>{r.person_name}</div>
              <div className="k-muted">
                Requested on {fmtDate(r.created_at)}
                {r.is_mine && ' by you. Another person from HR must approve it.'}
              </div>
            </div>
            <Space>
              <Button type="text" loading={withdraw.isPending && withdraw.variables === r.id} onClick={() => withdraw.mutate(r.id, done('Request withdrawn'))}>
                Withdraw
              </Button>
              {!r.is_mine && (
                <Popconfirm
                  title={`Erase ${r.person_name} for good?`}
                  description="Also from the change log. This cannot be undone."
                  okText="Erase"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => erase.mutate(r.person_id, done('Person erased'))}
                >
                  <Button danger loading={erase.isPending && erase.variables === r.person_id}>
                    Approve and erase
                  </Button>
                </Popconfirm>
              )}
            </Space>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Periods() {
  const periods = useRetentionPeriods(true);
  const [editing, setEditing] = useState<RetentionPeriod | null>(null);
  return (
    <Card title="When people leave" style={{ marginBottom: 16 }}>
      <p className="k-muted">How long their data is kept before it is deleted automatically. To erase one person sooner, request it on their page.</p>
      {periods.isError ? (
        <QueryError error={periods.error} onRetry={() => void periods.refetch()} compact />
      ) : periods.isPending ? (
        <CardSkeleton />
      ) : (
        <div className="k-rows">
          {[...periods.data]
            .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
            .map((p) => (
              <div key={p.kind} className="k-row-item">
                <div>
                  <div style={{ fontWeight: 550 }}>{KINDS[p.kind].label}</div>
                  <div className="k-muted">{KINDS[p.kind].description}</div>
                </div>
                <Space>
                  <span className={p.months === null ? 'k-muted' : undefined}>{summary(p)}</span>
                  <Button aria-label={`Change ${KINDS[p.kind].label}`} onClick={() => setEditing(p)}>
                    Change
                  </Button>
                </Space>
              </div>
            ))}
        </div>
      )}
      {editing && <PeriodDialog period={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function PeriodDialog({ period, onClose }: { period: RetentionPeriod; onClose: () => void }) {
  const { kind } = period;
  const setPeriod = useSetRetentionPeriod();
  const { message } = App.useApp();
  const [deletes, setDeletes] = useState(period.months !== null);
  const [input, setInput] = useState<number | null>(period.months);
  const months = deletes ? input : null;
  const incomplete = deletes && input === null;

  const save = () =>
    setPeriod.mutate(
      { kind, months },
      {
        onSuccess: () => {
          void message.success('Period saved');
          onClose();
        },
        onError: (e) => void message.error(e.message),
      },
    );

  return (
    <Modal
      open
      title={`${KINDS[kind].label} of people who left`}
      onCancel={onClose}
      onOk={save}
      okText={deletes ? 'Save and delete automatically' : 'Save'}
      okButtonProps={{ danger: deletes, disabled: incomplete || months === period.months, loading: setPeriod.isPending }}
    >
      <Radio.Group value={deletes} onChange={(e) => setDeletes(e.target.value as boolean)} style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: '16px 0' }}>
        <Radio value={false}>Keep, never delete</Radio>
        <Radio value={true}>Delete automatically</Radio>
      </Radio.Group>
      {deletes && (
        <>
          <Space wrap style={{ marginBottom: 16 }}>
            <InputNumber aria-label="Months" min={0} max={1200} precision={0} suffix="months" value={input} onChange={setInput} style={{ width: 150 }} />
            <span>after {start(kind)}</span>
          </Space>
          {input !== null && (
            <Alert
              type="warning"
              showIcon
              title={`Somebody who leaves today: deleted on ${fmtDate(exampleDate(kind, input))}`}
              description="This also applies to everyone who has already left. Deletion starts one day after you save and cannot be undone."
            />
          )}
        </>
      )}
    </Modal>
  );
}

function DeletionLog() {
  const runs = useRetentionRuns(true);
  const [open, setOpen] = useUrlChoice<'' | 'log'>('open', ['', 'log']);
  return (
    <Collapse
      activeKey={open}
      onChange={(keys) => setOpen(keys.length ? 'log' : '')}
      items={[
        {
          key: 'log',
          label: 'What was deleted automatically',
          children: runs.isError ? (
            <QueryError error={runs.error} onRetry={() => void runs.refetch()} compact />
          ) : (
            <UrlTable<RetentionRun>
              rowKey="id"
              size="middle"
              loading={runs.isPending}
              dataSource={runs.data}
              pagination={{ hideOnSinglePage: true }}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <EmptyState title="Nothing deleted yet" /> }}
              columns={[
                { title: 'Date', dataIndex: 'run_on', render: (d: string) => fmtDate(d) },
                { title: 'Data', dataIndex: 'kind', render: (k: Kind) => KINDS[k].label },
                { title: 'People', dataIndex: 'people', align: 'right' },
                { title: 'Records', dataIndex: 'deleted_rows', align: 'right' },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
