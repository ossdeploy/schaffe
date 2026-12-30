import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Button, Card, DatePicker, Input, Tag } from 'antd';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useMemo, useState } from 'react';
import type { DirectoryAsOfRow } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { restAll } from '@/api/client';
import { qk } from '@/api/keys';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { downloadText, toCsv } from '@/lib/csv';
import { validatePointInTimeSearch, type PointInTimeSearch } from '@/lib/search-params';
import { pointInTimeRoute } from '@/router';
import { tr } from '@/lib/i18n';

dayjs.extend(utc);
const ISO = 'YYYY-MM-DDTHH:mm:ss[Z]';
const COLUMNS: Array<{ key: keyof DirectoryAsOfRow; title: string }> = [
  { key: 'employee_number', title: tr('Employee number') },
  { key: 'display_name', title: tr('Name') },
  { key: 'job_title', title: tr('Job title') },
  { key: 'worker_type', title: tr('Worker type') },
  { key: 'org_unit_name', title: tr('Unit') },
  { key: 'department_name', title: tr('Department') },
  { key: 'division_name', title: tr('Division') },
  { key: 'membership_role', title: tr('Role') },
  { key: 'is_primary', title: tr('Primary') },
  { key: 'allocation_percent', title: tr('Allocation %') },
  { key: 'manager_name', title: tr('Manager') },
];

/** HR: who worked where at an exact instant, rebuilt from the change log (`api.directory_as_of`). */
export default function PointInTimePage() {
  const search = pointInTimeRoute.useSearch();
  const navigate = useNavigate();
  const isHr = useMe().data?.role === 'schaffe_hr';
  const [opened] = useState(() => dayjs.utc().format(ISO));
  const at = search.at ?? opened;
  const state = useQuery({
    queryKey: qk.people.asOf(at),
    enabled: isHr,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      restAll<DirectoryAsOfRow>('rpc/directory_as_of', { as_of: at, order: 'display_name,person_id,is_primary.desc,org_unit_code' }, signal),
  });
  const update = (patch: PointInTimeSearch) =>
    void navigate({ to: '/admin/point-in-time', search: (prev) => validatePointInTimeSearch({ ...prev, ...patch }), replace: true });

  const rows = useMemo(() => {
    const term = search.q?.toLowerCase();
    return (state.data ?? []).filter(
      (r) => !term || [r.display_name, r.job_title, r.org_unit_name, r.department_name, r.division_name, r.manager_name].some((v) => v?.toLowerCase().includes(term)),
    );
  }, [state.data, search.q]);

  if (!isHr) return <NotFound what="Page" />;
  return (
    <div className="k-page">
      <PageHeader
        title={tr('Point in time')}
        subtitle={tr('Who worked where at an exact moment, as recorded then. Corrections made later are not included.')}
        extra={
          <Button
            icon={<DownloadOutlined />}
            disabled={!rows.length || state.isPlaceholderData}
            onClick={() => downloadText(`schaffe-directory-${at.replace(/:/g, '')}.csv`, toCsv(rows as unknown as Record<string, unknown>[], COLUMNS))}
          >
            {tr('Export CSV')}
          </Button>
        }
      />
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        <div className="k-filterbar">
          <DatePicker
            showTime
            allowClear={false}
            value={dayjs.utc(at)}
            format={ISO}
            maxDate={dayjs.utc()}
            onChange={(d) => d && update({ at: d.format(ISO) })}
            aria-label={tr('Point in time (UTC)')}
            style={{ width: 230 }}
          />
          <Input
            allowClear
            prefix={<SearchOutlined className="k-muted" />}
            placeholder={tr('Name, unit, department, manager…')}
            aria-label={tr('Filter')}
            value={search.q ?? ''}
            onChange={(e) => update({ q: e.target.value || undefined })}
            style={{ width: 280 }}
          />
          <div className="k-filterbar-right k-muted">{state.data && tr('{size} people', { size: new Set(rows.map((r) => r.person_id)).size })}</div>
        </div>
        {state.error ? (
          <QueryError error={state.error} onRetry={() => void state.refetch()} />
        ) : (
          <UrlTable<DirectoryAsOfRow>
            rowKey={(r) => `${r.person_id}:${r.org_unit_id}:${r.membership_role}`}
            size="middle"
            dataSource={rows}
            loading={state.isFetching}
            pagination={{ pageSize: 25 }}
            scroll={{ x: 1000 }}
            locale={{ emptyText: state.isPending ? ' ' : <EmptyState title={tr('Nobody was recorded at this moment')} /> }}
            columns={[
              { title: tr('Name'), key: 'name', render: (_, r) => <PersonLink id={r.person_id} style={{ fontWeight: 550 }}>{r.display_name}</PersonLink> },
              { title: tr('Job title'), key: 'title', render: (_, r) => r.job_title ?? '—' },
              {
                title: tr('Unit'),
                key: 'unit',
                render: (_, r) =>
                  r.org_unit_id ? (
                    <span className="k-inline-gap">
                      <OrgUnitLink id={r.org_unit_id}>{r.org_unit_name}</OrgUnitLink>
                      {r.membership_role !== 'member' && <Tag variant="filled">{r.membership_role}</Tag>}
                      {!r.is_primary && <Tag variant="filled">{tr('Secondary')}</Tag>}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              { title: tr('Department'), key: 'department', render: (_, r) => r.department_name ?? '—' },
              { title: tr('Division'), key: 'division', render: (_, r) => r.division_name ?? '—' },
              { title: tr('Manager'), key: 'manager', render: (_, r) => (r.manager_id ? <PersonLink id={r.manager_id}>{r.manager_name}</PersonLink> : '—') },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
