import { CheckCircleOutlined, MessageOutlined, SmileOutlined, WarningOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Card, Col, Row, Segmented, Table, Tag } from 'antd';
import type { TableProps } from 'antd';
import { useMemo } from 'react';
import type { GrowthCoverageRow } from '@kollege/shared';
import { useCoverage, useGrowthStats } from '@/api/growth';
import { useOrgUnitMap } from '@/api/orgUnits';
import { CoverageByDivisionChart, type DivisionCoverage } from '@/components/charts/CoverageByDivisionChart';
import { GrowthStatsChart } from '@/components/charts/GrowthStatsChart';
import { CadenceTag } from '@/components/growth/GrowthTags';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { KpiTile } from '@/components/ui/KpiTile';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, fmtNumber } from '@/lib/format';
import { divisionOf } from '@/lib/growth';
import type { GrowthSearch } from '@/lib/search-params';

interface Props {
  search: GrowthSearch;
  update: (patch: Partial<GrowthSearch>) => void;
}

export function OrgTab({ search, update }: Props) {
  const navigate = useNavigate();
  const unit = search.unit ?? null;
  const months = search.months ?? 12;
  const coverage = useCoverage(unit);
  const stats = useGrowthStats(months, unit);
  const units = useOrgUnitMap();

  const rows = useMemo(() => coverage.data ?? [], [coverage.data]);
  const kpi = useMemo(() => {
    const total = rows.length;
    const covered = rows.filter((r) => r.has_series).length;
    const overdue = rows.filter((r) => r.is_overdue).length;
    const now = new Date();
    const qStart = `${now.getFullYear()}-${String(Math.floor(now.getMonth() / 3) * 3 + 1).padStart(2, '0')}-01`;
    const quarter = (stats.data ?? []).filter((s) => s.month >= qStart);
    const completedQ = quarter.reduce((a, s) => a + s.completed, 0);
    const scheduledQ = quarter.reduce((a, s) => a + s.scheduled, 0);
    const recent = (stats.data ?? []).slice(-3).filter((s) => s.avg_mood != null);
    const weight = recent.reduce((a, s) => a + s.completed, 0);
    const mood = weight ? recent.reduce((a, s) => a + Number(s.avg_mood) * s.completed, 0) / weight : null;
    return { total, covered, overdue, completedQ, scheduledQ, mood };
  }, [rows, stats.data]);

  const divisions = useMemo<DivisionCoverage[]>(() => {
    const by = new Map<string, DivisionCoverage>();
    for (const r of rows) {
      const d = divisionOf(r.primary_org_unit_id, units.map);
      const key = d?.id ?? 'none';
      let e = by.get(key);
      if (!e) by.set(key, (e = { id: d?.id ?? null, name: d?.name ?? 'No division', onTrack: 0, overdue: 0, noSeries: 0 }));
      if (!r.has_series) e.noSeries++;
      else if (r.is_overdue) e.overdue++;
      else e.onTrack++;
    }
    return [...by.values()];
  }, [rows, units.map]);

  const overdue = useMemo(
    () => rows.filter((r) => r.is_overdue).sort((a, b) => (a.next_scheduled_at ?? '').localeCompare(b.next_scheduled_at ?? '')),
    [rows],
  );

  const columns: TableProps<GrowthCoverageRow>['columns'] = [
    {
      title: 'Person',
      key: 'person',
      width: 240,
      render: (_, r) => (
        <div className="k-person-cell">
          <PersonAvatar name={r.display_name} size={28} />
          <div className="k-person-cell-text">
            <PersonLink id={r.person_id} style={{ fontWeight: 550 }}>
              {r.display_name}
            </PersonLink>
            <span className="k-muted k-ellipsis">{r.job_title ?? '—'}</span>
          </div>
        </div>
      ),
    },
    {
      title: 'Unit',
      key: 'unit',
      width: 170,
      ellipsis: true,
      render: (_, r) => (r.primary_org_unit_id ? <OrgUnitLink id={r.primary_org_unit_id}>{r.primary_org_unit_name}</OrgUnitLink> : '—'),
    },
    { title: 'Host', key: 'host', width: 160, ellipsis: true, render: (_, r) => (r.host_id ? <PersonLink id={r.host_id}>{r.host_name}</PersonLink> : '—') },
    { title: 'Cadence', key: 'cadence', width: 120, render: (_, r) => <CadenceTag cadence={r.cadence} /> },
    {
      title: 'Was due',
      key: 'due',
      width: 120,
      sorter: (a, b) => (a.next_scheduled_at ?? '').localeCompare(b.next_scheduled_at ?? ''),
      defaultSortOrder: 'ascend',
      render: (_, r) => <span className="k-tabular">{fmtDate(r.next_scheduled_at)}</span>,
    },
    {
      title: 'Last completed',
      key: 'last',
      width: 150,
      sorter: (a, b) => (a.days_since_last ?? 1e9) - (b.days_since_last ?? 1e9),
      render: (_, r) =>
        r.last_completed_at ? (
          <span className="k-tabular">
            {fmtDate(r.last_completed_at)} <span className="k-muted">· {r.days_since_last} d</span>
          </span>
        ) : (
          <Tag variant="filled">Never</Tag>
        ),
    },
  ];

  const error = coverage.error ?? stats.error;

  return (
    <div className="k-stack">
      <div className="k-toolbar-row">
        <OrgUnitTreeSelect value={search.unit} onChange={(v) => update({ unit: v })} placeholder="Whole organisation" style={{ width: 300 }} />
        <span className="k-muted">{search.unit ? 'People whose primary unit is in this subtree' : 'All current employees (contractors excluded)'}</span>
      </div>
      {error ? (
        <QueryError error={error} onRetry={() => void Promise.all([coverage.refetch(), stats.refetch()])} />
      ) : (
        <>
          <div className="k-kpis">
            <KpiTile
              label="Coverage"
              value={kpi.total ? Math.round((kpi.covered / kpi.total) * 100) : 0}
              hint={`${fmtNumber(kpi.covered)} of ${fmtNumber(kpi.total)} people have a series`}
              icon={<CheckCircleOutlined />}
              accent="#10b981"
              loading={coverage.isPending}
              suffix="%"
            />
            <KpiTile
              label="Overdue"
              value={kpi.overdue}
              hint={kpi.total ? `${((kpi.overdue / kpi.total) * 100).toFixed(1)} % · scheduled > 14 days ago` : undefined}
              icon={<WarningOutlined />}
              accent="#f43f5e"
              loading={coverage.isPending}
            />
            <KpiTile
              label="Talks this quarter"
              value={kpi.completedQ}
              hint={`completed · ${fmtNumber(kpi.scheduledQ)} still scheduled`}
              icon={<MessageOutlined />}
              accent="#6366f1"
              loading={stats.isPending}
            />
            <KpiTile
              label="Avg mood"
              value={kpi.mood == null ? undefined : Math.round(kpi.mood * 10) / 10}
              hint="of 5 · completed talks, last 3 months"
              icon={<SmileOutlined />}
              accent="#ec4899"
              loading={stats.isPending}
              decimals={1}
            />
          </div>
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={14}>
              <Card
                className="k-card"
                title="Talks per month"
                extra={
                  <Segmented
                    size="small"
                    value={months}
                    onChange={(v) => update({ months: v === 24 ? 24 : undefined })}
                    options={[
                      { value: 12, label: '12 mo' },
                      { value: 24, label: '24 mo' },
                    ]}
                  />
                }
              >
                {stats.isPending ? <CardSkeleton rows={8} /> : <GrowthStatsChart data={stats.data ?? []} height={320} />}
              </Card>
            </Col>
            <Col xs={24} xl={10}>
              <Card className="k-card" title="Coverage by division" extra={<span className="k-muted">click a bar to filter</span>}>
                {coverage.isPending || units.isPending ? (
                  <CardSkeleton rows={8} />
                ) : divisions.length === 0 ? (
                  <EmptyState title="No people in scope" />
                ) : (
                  <CoverageByDivisionChart data={divisions} onSelect={(id) => id && update({ unit: id })} />
                )}
              </Card>
            </Col>
          </Row>
          <Card className="k-card" title="Overdue talks" extra={<span className="k-muted">{overdue.length} people</span>} styles={{ body: { padding: 0 } }}>
            {coverage.isPending ? (
              <div style={{ padding: 16 }}>
                <CardSkeleton rows={6} />
              </div>
            ) : (
              <Table<GrowthCoverageRow>
                rowKey="person_id"
                size="middle"
                columns={columns}
                dataSource={overdue}
                pagination={overdue.length > 15 ? { pageSize: 15, showSizeChanger: false } : false}
                rowClassName={() => 'k-row-click'}
                onRow={(r) => ({ onClick: () => r.next_talk_id && void navigate({ to: '/growth-talks/$talkId', params: { talkId: r.next_talk_id } }) })}
                scroll={{ x: 900 }}
                locale={{ emptyText: <EmptyState title="Nothing overdue" description="Every scheduled talk in scope is on track." /> }}
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
