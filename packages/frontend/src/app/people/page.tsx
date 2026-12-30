import { ClockCircleOutlined, LogoutOutlined, PlusOutlined, SolutionOutlined, TeamOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Segmented, Table } from 'antd';
import type { TableProps } from 'antd';
import type { SorterResult } from 'antd/es/table/interface';
import { useMemo, useState } from 'react';
import { useMe } from '@/api/auth';
import { useHeadcountTimeline } from '@/api/headcount';
import { fetchPeopleExport, usePeopleKpis, usePeopleList, type PeopleSortField, type PersonListRow } from '@/api/people';
import { HeadcountChart } from '@/components/charts/HeadcountChart';
import { NewPersonDialog } from '@/components/people/NewPersonDialog';
import { PeopleMap } from '@/components/people/PeopleMap';
import { PeopleFilters } from '@/components/people/PeopleFilters';
import { KpiTile } from '@/components/ui/KpiTile';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { OutOfOfficeTag, StatusTag, WorkerTypeTag } from '@/components/ui/tags';
import { toCsv, downloadText } from '@/lib/csv';
import { fmtDate, fmtNumber, isoDate } from '@/lib/format';
import { toPeopleFilters, validatePeopleSearch, type PeopleSearch } from '@/lib/search-params';
import { useUrlChoice } from '@/lib/url-state';
import { peopleRoute } from '@/router';
import { tr } from '@/lib/i18n';

export default function PeoplePage() {
  const search = peopleRoute.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const filters = useMemo(() => toPeopleFilters(search), [search]);
  const list = usePeopleList(filters);
  const kpis = usePeopleKpis();
  const isHr = useMe().data?.role === 'schaffe_hr';
  const [adding, setAdding] = useState(false);
  const [view, setView] = useUrlChoice<'headcount' | 'map'>('view', ['headcount', 'map']);
  const [months, setMonths] = useUrlChoice<number>('months', [24, 12, 36]);
  const timeline = useHeadcountTimeline(months);
  const [exporting, setExporting] = useState(false);

  const update = (patch: Partial<PeopleSearch>, keepPage = false) =>
    void navigate({
      to: '/people',
      search: (prev) => validatePeopleSearch({ ...prev, ...patch, ...(keepPage ? {} : { page: undefined }) }),
      replace: true,
    });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await fetchPeopleExport(qc, filters);
      const csv = toCsv(rows as unknown as Record<string, unknown>[], [
        { key: 'employee_number', title: tr('Employee number') },
        { key: 'display_name', title: tr('Name') },
        { key: 'email', title: tr('E-mail') },
        { key: 'job_title', title: tr('Job title') },
        { key: 'primary_org_unit_code', title: tr('Unit code') },
        { key: 'primary_org_unit_name', title: tr('Unit') },
        { key: 'manager_name', title: tr('Manager') },
        { key: 'worker_type', title: tr('Worker type') },
        { key: 'contractor_company', title: tr('Contractor company') },
        { key: 'status', title: tr('Status') },
        { key: 'start_date', title: tr('Start date') },
        { key: 'end_date', title: tr('End date') },
        { key: 'location', title: tr('Location') },
        { key: 'country_code', title: tr('Country') },
      ]);
      downloadText(`schaffe-people-${isoDate()}.csv`, csv);
      message.success(tr('Exported {count} people', { count: fmtNumber(rows.length) }));
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const sortOrder = (field: PeopleSortField) =>
    (search.sort ?? 'display_name') === field ? (search.desc ? ('descend' as const) : ('ascend' as const)) : null;

  const columns: TableProps<PersonListRow>['columns'] = [
    {
      title: tr('Name'),
      key: 'display_name',
      sorter: true,
      sortOrder: sortOrder('display_name'),
      fixed: 'left',
      width: 226,
      render: (_, p) => (
        <div className="k-person-cell">
          <PersonAvatar name={p.display_name} seed={p.id} src={p.avatar_url} size={32} dimmed={p.status === 'left'} />
          <div className="k-person-cell-text">
            <PersonLink id={p.id} style={{ fontWeight: 550 }}>
              {p.display_name}
            </PersonLink>
            <span className="k-muted k-ellipsis">{p.email}</span>
          </div>
        </div>
      ),
    },
    {
      title: tr('Job title'),
      key: 'job_title',
      dataIndex: 'job_title',
      sorter: true,
      sortOrder: sortOrder('job_title'),
      ellipsis: true,
      width: 190,
      render: (v: string | null) => v ?? <span className="k-muted">—</span>,
    },
    {
      title: tr('Primary unit'),
      key: 'primary_org_unit_name',
      sorter: true,
      sortOrder: sortOrder('primary_org_unit_name'),
      ellipsis: true,
      width: 145,
      render: (_, p) =>
        p.primary_org_unit_id ? (
          <OrgUnitLink id={p.primary_org_unit_id}>{p.primary_org_unit_name}</OrgUnitLink>
        ) : (
          <span className="k-muted">—</span>
        ),
    },
    {
      title: tr('Manager'),
      key: 'manager_name',
      sorter: true,
      sortOrder: sortOrder('manager_name'),
      ellipsis: true,
      width: 135,
      render: (_, p) => (p.manager_id ? <PersonLink id={p.manager_id}>{p.manager_name}</PersonLink> : <span className="k-muted">—</span>),
    },
    {
      title: tr('Type'),
      key: 'worker_type',
      sorter: true,
      sortOrder: sortOrder('worker_type'),
      width: 108,
      render: (_, p) => <WorkerTypeTag type={p.worker_type} company={p.contractor_company} />,
    },
    {
      title: tr('Status'),
      key: 'status',
      sorter: true,
      sortOrder: sortOrder('status'),
      width: 146,
      // one tag fits: a planned last day matters more
      render: (_, p) => (p.out_of_office && p.status === 'active' ? <OutOfOfficeTag /> : <StatusTag status={p.status} startDate={p.start_date} endDate={p.end_date} />),
    },
    {
      title: tr('Start'),
      key: 'start_date',
      dataIndex: 'start_date',
      sorter: true,
      sortOrder: sortOrder('start_date'),
      width: 100,
      className: 'k-tabular',
      render: fmtDate,
    },
    {
      title: tr('End'),
      key: 'end_date',
      dataIndex: 'end_date',
      sorter: true,
      sortOrder: sortOrder('end_date'),
      width: 100,
      // the status tag already shows "Leaves / Left YYYY-MM-DD" — the column only appears on wide screens
      responsive: ['xxl'],
      className: 'k-tabular',
      render: (v: string | null) => (v ? fmtDate(v) : <span className="k-muted">—</span>),
    },
    {
      title: tr('Location'),
      key: 'location',
      sorter: true,
      sortOrder: sortOrder('location'),
      width: 108,
      render: (_, p) => (
        <span>
          {p.location ?? '—'}
          {p.country_code && p.location !== 'Remote' && <span className="k-muted k-cc">{p.country_code}</span>}
        </span>
      ),
    },
  ];

  const onTableChange: TableProps<PersonListRow>['onChange'] = (pagination, _f, sorter, extra) => {
    if (extra.action === 'sort') {
      const s = (Array.isArray(sorter) ? sorter[0] : sorter) as SorterResult<PersonListRow> | undefined;
      const field = s?.order ? (s.columnKey as PeopleSortField) : undefined;
      update({ sort: field, desc: s?.order === 'descend' ? 1 : undefined });
    } else if (extra.action === 'paginate') {
      update({ page: pagination.current, size: pagination.pageSize }, true);
    }
  };

  const total = list.data?.total ?? 0;
  const status = search.status ?? 'current';

  return (
    <div className="k-page">
      <PageHeader
        title={tr('People')}
        subtitle={tr('Everyone at Black Forest Sensors — employees, contractors, interns and working students.')}
        extra={
          isHr && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
              {tr('New person')}
            </Button>
          )
        }
      />
      {adding && <NewPersonDialog onClose={() => setAdding(false)} />}

      <div className="k-kpis">
        <KpiTile
          label={tr('Active headcount')}
          value={kpis.data?.active}
          loading={kpis.isPending}
          icon={<TeamOutlined />}
          accent="#6366f1"
          hint={kpis.data ? tr('{alumni} alumni', { alumni: fmtNumber(kpis.data.alumni) }) : undefined}
          onClick={() => update({ status: 'active', type: undefined })}
          active={status === 'active' && !search.type}
        />
        <KpiTile
          label={tr('Contractors')}
          value={kpis.data?.contractors}
          loading={kpis.isPending}
          icon={<SolutionOutlined />}
          accent="#a78bfa"
          hint={kpis.data && kpis.data.active ? tr('{contractors} % of headcount', { contractors: Math.round((kpis.data.contractors / kpis.data.active) * 100) }) : undefined}
          onClick={() => update({ type: 'contractor', status: 'active' })}
          active={search.type === 'contractor'}
        />
        <KpiTile
          label={tr('Starting soon')}
          value={kpis.data?.preboarding}
          loading={kpis.isPending}
          icon={<ClockCircleOutlined />}
          accent="#3b82f6"
          hint={tr('Preboarding, next 60 days')}
          onClick={() => update({ status: 'preboarding', type: undefined, sort: 'start_date', desc: undefined })}
          active={status === 'preboarding'}
        />
        {/* only HR and line managers get planned last days */}
        {!!kpis.data?.leaving && (
          <KpiTile
            label={tr('Leaving')}
            value={kpis.data.leaving}
            loading={false}
            icon={<LogoutOutlined />}
            accent="#f59e0b"
            hint={tr('Notice given, next 90 days')}
            onClick={() => update({ status: 'leaving', type: undefined, sort: 'end_date', desc: undefined })}
            active={status === 'leaving'}
          />
        )}
      </div>

      <Card
        className="k-card"
        title={
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'headcount', label: tr('Headcount') },
              { value: 'map', label: tr('Map') },
            ]}
          />
        }
        extra={view === 'headcount' && (
          <Segmented
            size="small"
            value={months}
            onChange={(v) => setMonths(v)}
            options={[
              { value: 12, label: tr('12 mo') },
              { value: 24, label: tr('24 mo') },
              { value: 36, label: tr('36 mo') },
            ]}
          />
        )}
      >
        {view === 'map' ? (
          <PeopleMap filters={filters} />
        ) : timeline.isPending ? (
          <CardSkeleton rows={6} />
        ) : timeline.isError ? (
          <QueryError error={timeline.error} onRetry={() => void timeline.refetch()} compact />
        ) : (
          <HeadcountChart data={timeline.data} height={250} />
        )}
      </Card>

      <Card className="k-card k-card-table" styles={{ body: { padding: 0 } }}>
        <PeopleFilters
          search={search}
          onChange={(p) => update(p)}
          onReset={() => void navigate({ to: '/people', search: {}, replace: true })}
          onExport={() => void exportCsv()}
          exporting={exporting}
          summary={list.data ? `${fmtNumber(total)} ${total === 1 ? tr('person') : tr('people')}` : ''}
        />
        {list.isError ? (
          <QueryError error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <Table<PersonListRow>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={list.data?.data}
            loading={list.isFetching && !list.isPending ? { delay: 150 } : list.isPending}
            onChange={onTableChange}
            showSorterTooltip={false}
            scroll={{ x: 1100 }}
            rowClassName={(p) => (p.status === 'left' ? 'k-row-dim' : '')}
            onRow={(p) => ({
              onClick: () => void navigate({ to: '/people/$personId', params: { personId: p.id } }),
              style: { cursor: 'pointer' },
            })}
            locale={{
              emptyText: list.isPending ? (
                <CardSkeleton rows={8} />
              ) : (
                <EmptyState title={tr('No people match these filters')} description={tr('Try removing a filter or searching for something else.')} />
              ),
            }}
            pagination={{
              current: filters.page,
              pageSize: filters.pageSize,
              total,
              showSizeChanger: true,
              pageSizeOptions: [10, 25, 50, 100],
              showTotal: (t, [a, b]) => tr('{a}–{b} of {t}', { a: fmtNumber(a), b: fmtNumber(b), t: fmtNumber(t) }),
              style: { padding: '0 16px' },
            }}
          />
        )}
      </Card>
    </div>
  );
}
