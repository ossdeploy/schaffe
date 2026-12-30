import { CheckCircleOutlined, ClockCircleOutlined, DownloadOutlined, HourglassOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, Input, Row, Segmented, Select, Tag } from 'antd';
import { TRAINING_STATUSES, type TrainingComplianceRow, type TrainingRecord, type TrainingStatus } from '@schaffe/shared';
import { TRAINING_PAGE, useExportTrainingRecords, useTrainingCompliance, useTrainingRecords, useTrainingTrend } from '@/api/trainings';
import { TrainingTrendChart } from '@/components/charts/TrainingTrendChart';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { KpiTile } from '@/components/ui/KpiTile';
import { UrlTable } from '@/components/ui/UrlTable';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { downloadText, toCsv } from '@/lib/csv';
import { fmtDate, fmtNumber, isoDate, relativeDays } from '@/lib/format';
import type { TrainingsSearch } from '@/lib/search-params';
import { ATTEMPT_STATUS_META, TRAINING_STATUS_META } from '@/lib/trainings';
import { useUrlPage } from '@/lib/url-state';
import { useDebounced } from '@/lib/useDebounced';
import { tr } from '@/lib/i18n';

const percent = (part: number, all: number) => (all ? Math.floor((part / all) * 100) : 0);

/** Dashboard over everybody below the caller (HR: everybody). `except`: the manager, who is not part of their own team. */
export function ComplianceTab({ search, update, except }: { search: TrainingsSearch; update: (patch: Partial<TrainingsSearch>) => void; except?: string }) {
  const { message } = App.useApp();
  const { unit, training } = search;
  const isHr = !except;
  const weeks = search.weeks ?? 26;
  const status: TrainingStatus | 'all' = search.status ?? 'past_due';
  const q = useDebounced(search.q ?? '', 250);
  const filter = { unit, training, q: q || undefined, status: status === 'all' ? undefined : status, except };
  const page = useUrlPage('people'); // update() drops it when the filter changes

  const compliance = useTrainingCompliance(unit);
  const trend = useTrainingTrend(weeks, unit, training);
  const records = useTrainingRecords(filter, page);
  const exportRecords = useExportTrainingRecords();

  const all = compliance.data ?? [];
  const shown = training ? all.filter((r) => r.training_id === training) : all;
  const sum = (key: 'assigned' | 'completed' | 'pending' | 'past_due' | 'due_soon') => shown.reduce((n, r) => n + r[key], 0);
  const loading = compliance.isPending;
  const error = compliance.error ?? trend.error ?? records.error;
  if (error) return <QueryError error={error} onRetry={() => void Promise.all([compliance.refetch(), trend.refetch(), records.refetch()])} />;

  const download = () =>
    exportRecords.mutate(filter, {
      onSuccess: (rows) =>
        downloadText(
          `trainings-${isoDate()}.csv`,
          toCsv(rows as unknown as Record<string, unknown>[], [
            { key: 'person_name', title: tr('Person') },
            { key: 'primary_org_unit_name', title: tr('Unit') },
            { key: 'training_title', title: tr('Training') },
            { key: 'status', title: tr('Status') },
            { key: 'assigned_on', title: tr('Assigned') },
            { key: 'due_on', title: tr('Due') },
            { key: 'completed_on', title: tr('Completed') },
            ...(isHr ? [{ key: 'score', title: tr('Score (%)') }] : []),
          ]),
        ),
      onError: (e) => void message.error(e.message),
    });

  return (
    <div className="k-stack">
      <div className="k-toolbar-row">
        <OrgUnitTreeSelect value={unit} onChange={(v) => update({ unit: v })} placeholder={isHr ? tr('Whole organisation') : tr('All my reports')} style={{ width: 280 }} />
        <Select
          allowClear
          aria-label={tr('Training')}
          placeholder={tr('All trainings')}
          value={training}
          onChange={(v?: string) => update({ training: v })}
          options={all.map((r) => ({ value: r.training_id, label: r.title }))}
          style={{ width: 260 }}
        />
        <span className="k-muted">{isHr ? tr('Everybody with an assigned training') : tr('Your direct reports and everybody below them')}</span>
      </div>
      <div className="k-kpis">
        <KpiTile label={tr('Completed')} value={percent(sum('completed'), sum('assigned'))} suffix="%" hint={tr('{x} of {x2} assigned', { x: fmtNumber(sum('completed')), x2: fmtNumber(sum('assigned')) })} icon={<CheckCircleOutlined />} accent="#10b981" loading={loading} onClick={() => update({ status: 'completed' })} active={status === 'completed'} />
        <KpiTile label={tr('Pending')} value={sum('pending')} hint={tr('not completed, not yet due')} icon={<HourglassOutlined />} accent="#6366f1" loading={loading} onClick={() => update({ status: 'pending' })} active={status === 'pending'} />
        <KpiTile label={tr('Due soon')} value={sum('due_soon')} hint={tr('of these, within 14 days')} icon={<ClockCircleOutlined />} accent="#f59e0b" loading={loading} />
        <KpiTile label={tr('Past due')} value={sum('past_due')} hint={tr('{x} % of assigned', { x: percent(sum('past_due'), sum('assigned')) })} icon={<WarningOutlined />} accent="#f43f5e" loading={loading} onClick={() => update({ status: undefined })} active={status === 'past_due'} />
      </div>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Card
            className="k-card"
            title={tr('Open trainings over time')}
            extra={
              <Segmented
                size="small"
                value={weeks}
                onChange={(v) => update({ weeks: v === 52 ? 52 : undefined })}
                options={[
                  { value: 26, label: tr('6 mo') },
                  { value: 52, label: tr('12 mo') },
                ]}
              />
            }
          >
            {trend.data ? <TrainingTrendChart data={trend.data} height={300} /> : <CardSkeleton rows={8} />}
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card className="k-card" title={tr('By training')} extra={<span className="k-muted">{tr('click a row to filter')}</span>} styles={{ body: { padding: 0 } }}>
            <UrlTable<TrainingComplianceRow>
              rowKey="training_id"
              size="middle"
              loading={loading}
              dataSource={shown}
              pagination={{ pageSize: 6, hideOnSinglePage: true }}
              scroll={{ x: 560 }}
              rowClassName={() => 'k-row-click'}
              onRow={(r) => ({ onClick: () => update({ training: training ? undefined : r.training_id }) })}
              locale={{ emptyText: <EmptyState title={tr('No trainings assigned')} /> }}
              columns={[
                { title: tr('Training'), dataIndex: 'title' },
                { title: tr('Done'), key: 'done', align: 'right', width: 80, sorter: (a, b) => a.completed / a.assigned - b.completed / b.assigned, render: (_, r) => `${percent(r.completed, r.assigned)} %` },
                { title: tr('Pending'), dataIndex: 'pending', align: 'right', width: 90 },
                { title: tr('Past due'), dataIndex: 'past_due', align: 'right', width: 100, sorter: (a, b) => a.past_due - b.past_due, render: (n: number) => (n ? <Tag color="red" style={{ marginInlineEnd: 0 }}>{fmtNumber(n)}</Tag> : 0) },
                { title: tr('Next due'), dataIndex: 'next_due_on', width: 120, render: (d: string | null) => <span className="k-tabular">{fmtDate(d)}</span> },
              ]}
            />
          </Card>
        </Col>
      </Row>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        <div className="k-filterbar">
          <Input allowClear prefix={<SearchOutlined className="k-muted" />} placeholder={tr('Person…')} aria-label={tr('Filter people')} value={search.q ?? ''} onChange={(e) => update({ q: e.target.value || undefined })} style={{ width: 220 }} />
          <Segmented<TrainingStatus | 'all'>
            value={status}
            onChange={(v) => update({ status: v === 'past_due' ? undefined : v })}
            options={[...TRAINING_STATUSES.map((s) => ({ value: s, label: TRAINING_STATUS_META[s].label })), { value: 'all', label: tr('All') }]}
          />
          <div className="k-filterbar-right">
            <Button icon={<DownloadOutlined />} loading={exportRecords.isPending} onClick={download}>
              {tr('CSV')}
            </Button>
          </div>
        </div>
        <UrlTable<TrainingRecord> name="people"
          rowKey="id"
          size="middle"
          loading={records.isFetching}
          dataSource={records.data?.data ?? []}
          pagination={{ pageSize: TRAINING_PAGE, total: records.data?.total ?? 0, hideOnSinglePage: true, showTotal: (n) => fmtNumber(n) }}
          scroll={{ x: 900 }}
          locale={{ emptyText: <EmptyState title={status === 'past_due' ? tr('Nothing is past due') : tr('No one matches')} /> }}
          columns={[
            { title: tr('Person'), dataIndex: 'person_name', render: (n: string, r) => <PersonLink id={r.person_id} style={{ fontWeight: 550 }}>{n}</PersonLink> },
            { title: tr('Unit'), key: 'unit', ellipsis: true, render: (_, r) => (r.primary_org_unit_id ? <OrgUnitLink id={r.primary_org_unit_id}>{r.primary_org_unit_name}</OrgUnitLink> : '—') },
            { title: tr('Training'), dataIndex: 'training_title', ellipsis: true },
            { title: tr('Status'), dataIndex: 'status', width: 120, render: (_, r) => <Tag color={TRAINING_STATUS_META[r.status].color}>{TRAINING_STATUS_META[r.status].label}</Tag> },
            { title: tr('Due'), dataIndex: 'due_on', width: 210, render: (d: string, r) => <span className="k-tabular">{d} {r.status !== 'completed' && <span className="k-muted">· {relativeDays(d)}</span>}</span> },
            { title: tr('Completed'), dataIndex: 'completed_on', width: 120, render: (d: string | null) => <span className="k-tabular">{fmtDate(d)}</span> },
            ...(isHr ? [{ title: tr('Last result'), key: 'result', width: 160, render: (_: unknown, r: TrainingRecord) => (r.attempt_status ? `${ATTEMPT_STATUS_META[r.attempt_status].label}${r.score === null ? '' : ` · ${r.score} %`}` : '—') }] : []),
          ]}
        />
      </Card>
    </div>
  );
}
