import type { ErasureRequest, RetentionPeriod, RetentionRun } from '@schaffe/shared';
import { Alert, App, Button, Card, Collapse, InputNumber, Modal, Popconfirm, Radio, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useErasePerson, useErasureRequests, useRetentionPeriods, useRetentionRuns, useSetRetentionPeriod, useWithdrawErasure } from '@/api/retention';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate } from '@/lib/format';
import { useUrlChoice } from '@/lib/url-state';
import { tr } from '@/lib/i18n';

type Kind = RetentionPeriod['kind'];
const KINDS: Record<Kind, { label: string; description: string }> = {
  people: { label: tr('Personal data'), description: tr('Profile, memberships, reporting lines and attributes') },
  growth_talks: { label: tr('Growth talks'), description: tr('Talks and private notes') },
  okrs: { label: tr('Personal OKRs'), description: tr('OKRs owned by the person') },
  bonus_goals: { label: tr('Goals'), description: tr('Goals tied to the bonus') },
};
const ORDER = Object.keys(KINDS) as Kind[];

const duration = (months: number) => {
  if (months > 0 && months % 12 === 0) return months === 12 ? tr('1 year') : tr('{n} years', { n: months / 12 });
  return months === 1 ? tr('1 month') : tr('{n} months', { n: months });
};
const start = (kind: Kind) => (kind === 'people' ? tr('the end of the year they left') : tr('their last day'));
const summary = ({ kind, months }: Pick<RetentionPeriod, 'kind' | 'months'>) =>
  months === null ? tr('Kept, never deleted') : months === 0 ? tr('Deleted after {start}', { start: start(kind) }) : tr('Deleted {duration} after {start}', { duration: duration(months), start: start(kind) });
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
    <Card title={tr('Erasure requests · {count}', { count: requests.data.length })} style={{ marginBottom: 16 }}>
      <div className="k-rows">
        {requests.data.map((r: ErasureRequest) => (
          <div key={r.id} className="k-row-item">
            <div>
              <div style={{ fontWeight: 550 }}>{r.person_name}</div>
              <div className="k-muted">
                {tr('Requested on {created_at}', { created_at: fmtDate(r.created_at) })}
                {r.is_mine && tr(' by you. Another person from HR must approve it.')}
              </div>
            </div>
            <Space>
              <Button type="text" loading={withdraw.isPending && withdraw.variables === r.id} onClick={() => withdraw.mutate(r.id, done(tr('Request withdrawn')))}>
                {tr('Withdraw')}
              </Button>
              {!r.is_mine && (
                <Popconfirm
                  title={tr('Erase {person_name} for good?', { person_name: r.person_name })}
                  description={tr('Also from the change log. This cannot be undone.')}
                  okText={tr('Erase')}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => erase.mutate(r.person_id, done(tr('Person erased')))}
                >
                  <Button danger loading={erase.isPending && erase.variables === r.person_id}>
                    {tr('Approve and erase')}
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
    <Card title={tr('When people leave')} style={{ marginBottom: 16 }}>
      <p className="k-muted">{tr('How long their data is kept before it is deleted automatically. To erase one person sooner, request it on their page.')}</p>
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
                  <Button aria-label={tr('Change {label}', { label: KINDS[p.kind].label })} onClick={() => setEditing(p)}>
                    {tr('Change')}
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
          void message.success(tr('Period saved'));
          onClose();
        },
        onError: (e) => void message.error(e.message),
      },
    );

  return (
    <Modal
      open
      title={tr('{label} of people who left', { label: KINDS[kind].label })}
      onCancel={onClose}
      onOk={save}
      okText={deletes ? tr('Save and delete automatically') : tr('Save')}
      okButtonProps={{ danger: deletes, disabled: incomplete || months === period.months, loading: setPeriod.isPending }}
    >
      <Radio.Group value={deletes} onChange={(e) => setDeletes(e.target.value as boolean)} style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: '16px 0' }}>
        <Radio value={false}>{tr('Keep, never delete')}</Radio>
        <Radio value={true}>{tr('Delete automatically')}</Radio>
      </Radio.Group>
      {deletes && (
        <>
          <Space wrap style={{ marginBottom: 16 }}>
            <InputNumber aria-label={tr('Months')} min={0} max={1200} precision={0} suffix={tr('months')} value={input} onChange={setInput} style={{ width: 150 }} />
            <span>{tr('after {kind}', { kind: start(kind) })}</span>
          </Space>
          {input !== null && (
            <Alert
              type="warning"
              showIcon
              title={tr('Somebody who leaves today: deleted on {kind}', { kind: fmtDate(exampleDate(kind, input)) })}
              description={tr('This also applies to everyone who has already left. Deletion starts one day after you save and cannot be undone.')}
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
          label: tr('What was deleted automatically'),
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
              locale={{ emptyText: <EmptyState title={tr('Nothing deleted yet')} /> }}
              columns={[
                { title: tr('Date'), dataIndex: 'run_on', render: (d: string) => fmtDate(d) },
                { title: tr('Data'), dataIndex: 'kind', render: (k: Kind) => KINDS[k].label },
                { title: tr('People'), dataIndex: 'people', align: 'right' },
                { title: tr('Records'), dataIndex: 'deleted_rows', align: 'right' },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
