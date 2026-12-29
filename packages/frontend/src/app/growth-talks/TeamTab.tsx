import { CalendarOutlined, CheckCircleOutlined, ClockCircleOutlined, PlusOutlined, SearchOutlined, SettingOutlined, TeamOutlined, WarningOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Input, Segmented, Space, Tooltip } from 'antd';
import type { TableProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type { GrowthCoverageRow, GrowthTalkSeries } from '@schaffe/shared';
import { rest } from '@/api/client';
import { qk } from '@/api/keys';
import { CadenceTag, TalkStatusTag } from '@/components/growth/GrowthTags';
import { RescheduleDialog, type RescheduleTarget } from '@/components/growth/RescheduleDialog';
import { SeriesDialog, type SeriesDialogTarget } from '@/components/growth/SeriesDialog';
import { KpiTile } from '@/components/ui/KpiTile';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { UrlTable } from '@/components/ui/UrlTable';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate } from '@/lib/format';
import { dayDiff, fmtTime, relativeTalk } from '@/lib/growth';
import type { GrowthSearch, GrowthTeamFilter } from '@/lib/search-params';
import { useDebounced } from '@/lib/useDebounced';

interface Props {
  rows: GrowthCoverageRow[];
  loading: boolean;
  error: unknown;
  search: GrowthSearch;
  update: (patch: Partial<GrowthSearch>) => void;
}

const soon = (r: GrowthCoverageRow) => !r.is_overdue && r.next_scheduled_at != null && dayDiff(r.next_scheduled_at) <= 7;

export function TeamTab({ rows, loading, error, search, update }: Props) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState(search.q ?? '');
  const debounced = useDebounced(q, 200);
  const [seriesTarget, setSeriesTarget] = useState<SeriesDialogTarget | null>(null);
  const [reschedule, setReschedule] = useState<RescheduleTarget | null>(null);
  useEffect(() => {
    if ((debounced || undefined) !== search.q) update({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const hasIndirect = rows.some((r) => (r.depth ?? 1) > 1);
  const scoped = useMemo(() => (search.scope === 'all' || !hasIndirect ? rows : rows.filter((r) => r.depth === 1)), [rows, search.scope, hasIndirect]);
  const filter: GrowthTeamFilter = search.f ?? 'all';
  const shown = useMemo(() => {
    const term = (search.q ?? '').trim().toLowerCase();
    return scoped
      .filter((r) => (filter === 'overdue' ? r.is_overdue : filter === 'none' ? !r.has_series : filter === 'soon' ? soon(r) : true))
      .filter((r) => !term || `${r.display_name} ${r.job_title ?? ''} ${r.primary_org_unit_name ?? ''}`.toLowerCase().includes(term))
      .sort((a, b) => Number(b.is_overdue) - Number(a.is_overdue) || (a.next_scheduled_at ?? '9').localeCompare(b.next_scheduled_at ?? '9'));
  }, [scoped, filter, search.q]);

  const kpi = useMemo(
    () => ({
      total: scoped.length,
      covered: scoped.filter((r) => r.has_series).length,
      overdue: scoped.filter((r) => r.is_overdue).length,
      soon: scoped.filter(soon).length,
      none: scoped.filter((r) => !r.has_series).length,
    }),
    [scoped],
  );

  const openSeries = async (r: GrowthCoverageRow) => {
    if (!r.has_series) {
      setSeriesTarget({ person: { id: r.person_id, name: r.display_name } });
      return;
    }
    const { data } = await rest<GrowthTalkSeries[]>('growth_talk_series', {
      params: { person_id: `eq.${r.person_id}`, active: 'eq.true', order: 'starts_on.desc', limit: 1 },
    });
    setSeriesTarget({ person: { id: r.person_id, name: r.display_name }, series: data[0] ?? null });
  };

  const columns: TableProps<GrowthCoverageRow>['columns'] = [
    {
      title: 'Person',
      key: 'person',
      width: 240,
      fixed: 'left',
      render: (_, r) => (
        <div className="k-person-cell">
          <PersonAvatar name={r.display_name} size={30} />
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
      width: 130,
      ellipsis: true,
      responsive: ['lg'],
      render: (_, r) => (r.primary_org_unit_id ? <OrgUnitLink id={r.primary_org_unit_id}>{r.primary_org_unit_name}</OrgUnitLink> : '—'),
    },
    ...(hasIndirect && search.scope === 'all'
      ? [
          {
            title: 'Manager',
            key: 'manager',
            width: 150,
            ellipsis: true,
            render: (_: unknown, r: GrowthCoverageRow) => (r.manager_id ? <PersonLink id={r.manager_id}>{r.manager_name}</PersonLink> : '—'),
          },
        ]
      : []),
    {
      title: 'Cadence',
      key: 'cadence',
      width: 115,
      render: (_, r) => (r.has_series ? <CadenceTag cadence={r.cadence} /> : <span className="k-muted">No series</span>),
    },
    {
      title: 'Last talk',
      key: 'last',
      width: 120,
      sorter: (a, b) => (a.last_completed_at ?? '').localeCompare(b.last_completed_at ?? ''),
      render: (_, r) =>
        r.last_completed_at ? (
          <div className="k-two-line">
            <span className="k-tabular">{fmtDate(r.last_completed_at)}</span>
            <span className={`k-muted${(r.days_since_last ?? 0) > 120 ? ' is-warn' : ''}`}>{r.days_since_last} days ago</span>
          </div>
        ) : (
          <span className="k-muted">Never</span>
        ),
    },
    {
      title: 'Next talk',
      key: 'next',
      width: 150,
      sorter: (a, b) => (a.next_scheduled_at ?? '9').localeCompare(b.next_scheduled_at ?? '9'),
      render: (_, r) =>
        r.next_scheduled_at && r.next_talk_id ? (
          <div className="k-two-line">
            <Link to="/growth-talks/$talkId" params={{ talkId: r.next_talk_id }} className="k-link k-tabular">
              {fmtDate(r.next_scheduled_at)} {fmtTime(r.next_scheduled_at)}
            </Link>
            {r.is_overdue ? (
              <span>
                <TalkStatusTag status="scheduled" overdue />
              </span>
            ) : (
              <span className={`k-muted${dayDiff(r.next_scheduled_at) < 0 ? ' is-warn' : ''}`}>
                {dayDiff(r.next_scheduled_at) < 0 ? `due ${relativeTalk(r.next_scheduled_at)}` : relativeTalk(r.next_scheduled_at)}
              </span>
            )}
          </div>
        ) : (
          <span className="k-muted">—</span>
        ),
    },
    {
      title: 'Host',
      key: 'host',
      width: 135,
      ellipsis: true,
      responsive: ['xl'],
      render: (_, r) => (r.host_id ? <PersonLink id={r.host_id}>{r.host_name}</PersonLink> : <span className="k-muted">—</span>),
    },
    {
      title: '',
      key: 'actions',
      width: 176,
      align: 'right',
      fixed: 'right',
      render: (_, r) => {
        const direct = r.depth === 1;
        return (
          <Space size={4} onClick={(e) => e.stopPropagation()}>
            {!r.has_series && direct && (
              <Button size="small" type="primary" ghost icon={<PlusOutlined />} onClick={() => void openSeries(r)}>
                Start series
              </Button>
            )}
            {r.next_talk_id && r.is_overdue && (
              <Button
                size="small"
                type="primary"
                icon={<CalendarOutlined />}
                onClick={() => setReschedule({ talkId: r.next_talk_id!, personName: r.display_name, scheduledAt: r.next_scheduled_at })}
              >
                Schedule now
              </Button>
            )}
            {r.next_talk_id && !r.is_overdue && (
              <Tooltip title="Reschedule the next talk">
                <Button
                  size="small"
                  icon={<CalendarOutlined />}
                  aria-label="Reschedule"
                  onClick={() => setReschedule({ talkId: r.next_talk_id!, personName: r.display_name, scheduledAt: r.next_scheduled_at })}
                />
              </Tooltip>
            )}
            {r.has_series && direct && (
              <Tooltip title="Series settings">
                <Button size="small" icon={<SettingOutlined />} aria-label="Series settings" onClick={() => void openSeries(r)} />
              </Tooltip>
            )}
          </Space>
        );
      },
    },
  ];

  if (error) return <QueryError error={error} />;

  return (
    <div className="k-stack">
      <div className="k-kpis">
        <KpiTile label="Reports" value={kpi.total} icon={<TeamOutlined />} accent="#6366f1" loading={loading} hint={hasIndirect ? (search.scope === 'all' ? 'direct and indirect' : 'direct') : 'direct reports'} onClick={() => update({ f: undefined })} active={filter === 'all'} />
        <KpiTile
          label="With a series"
          value={kpi.covered}
          icon={<CheckCircleOutlined />}
          accent="#10b981"
          loading={loading}
          hint={kpi.total ? `${Math.round((kpi.covered / kpi.total) * 100)} % coverage · ${kpi.none} without` : undefined}
          onClick={() => update({ f: filter === 'none' ? undefined : 'none' })}
          active={filter === 'none'}
        />
        <KpiTile label="Overdue" value={kpi.overdue} icon={<WarningOutlined />} accent="#f43f5e" loading={loading} hint="scheduled > 14 days ago" onClick={() => update({ f: filter === 'overdue' ? undefined : 'overdue' })} active={filter === 'overdue'} />
        <KpiTile label="Next 7 days" value={kpi.soon} icon={<ClockCircleOutlined />} accent="#0891b2" loading={loading} hint="upcoming talks" onClick={() => update({ f: filter === 'soon' ? undefined : 'soon' })} active={filter === 'soon'} />
      </div>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        <div className="k-filterbar">
          <Input
            allowClear
            prefix={<SearchOutlined className="k-muted" />}
            placeholder="Filter by name, title, unit…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: 280 }}
            aria-label="Filter team"
          />
          <Segmented
            value={filter}
            onChange={(v) => update({ f: v === 'all' ? undefined : (v as GrowthSearch['f']) })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'overdue', label: `Overdue${kpi.overdue ? ` · ${kpi.overdue}` : ''}` },
              { value: 'soon', label: 'Next 7 days' },
              { value: 'none', label: 'No series' },
            ]}
          />
          <span style={{ flex: 1 }} />
          {hasIndirect && (
            <Segmented
              value={search.scope === 'all' ? 'all' : 'direct'}
              onChange={(v) => update({ scope: v === 'all' ? 'all' : undefined })}
              options={[
                { value: 'direct', label: 'Direct reports' },
                { value: 'all', label: 'All reports' },
              ]}
            />
          )}
        </div>
        {loading ? (
          <div style={{ padding: 16 }}>
            <CardSkeleton rows={8} />
          </div>
        ) : (
          <UrlTable<GrowthCoverageRow>
            rowKey="person_id"
            size="middle"
            columns={columns}
            dataSource={shown}
            pagination={shown.length > 50 ? { pageSize: 50 } : false}
            rowClassName={(r) => (r.next_talk_id ? 'k-row-click' : '')}
            onRow={(r) => ({
              onClick: () => r.next_talk_id && void navigate({ to: '/growth-talks/$talkId', params: { talkId: r.next_talk_id } }),
            })}
            scroll={{ x: 900 }}
            locale={{ emptyText: <EmptyState title="No one matches" description="Try another filter." /> }}
          />
        )}
      </Card>
      <SeriesDialog
        target={seriesTarget}
        onClose={() => setSeriesTarget(null)}
        onDone={() => void qc.invalidateQueries({ queryKey: qk.growth.all })}
      />
      <RescheduleDialog target={reschedule} onClose={() => setReschedule(null)} />
    </div>
  );
}
