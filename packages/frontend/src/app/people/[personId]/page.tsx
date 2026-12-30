import {
  ClockCircleOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  MailOutlined,
  PhoneOutlined,
  RightOutlined,
  StarFilled,
} from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Col, Row, Popconfirm, Segmented, Skeleton, Table, Tabs, Tag, Tooltip } from 'antd';
import { useMemo, type ReactNode } from 'react';
import type { Membership, Person, PersonAttribute, ReportingLine } from '@schaffe/shared';
import { usePersonAttributes } from '@/api/attributes';
import { usePersonHistory } from '@/api/changeLog';
import { useFeatures } from '@/api/features';
import { usePersonSeries, usePersonTalks } from '@/api/growth';
import { usePersonMemberships } from '@/api/memberships';
import { usePersonOkrs } from '@/api/okrs';
import { usePerson } from '@/api/people';
import { useImpersonate, useMe } from '@/api/auth';
import { useErasureRequests, useRequestErasure } from '@/api/retention';
import { useManagementChain, useManagers, useReports } from '@/api/reporting';
import { LayeredGraph, type GraphEdge, type GraphNode } from '@/components/charts/LayeredGraph';
import { OkrsProfileCard } from '@/components/okrs/OkrsProfileCard';
import { GrowthProfileCard } from '@/components/growth/GrowthProfileCard';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { JobTab } from '@/components/people/JobTab';
import { PersonTimeline } from '@/components/people/PersonTimeline';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { KindTag, MembershipRoleTag, OutOfOfficeTag, StatusTag, WorkerTypeTag } from '@/components/ui/tags';
import { avatarColor } from '@/lib/colors';
import { fmtDate, fmtTenure, humanize, isoDate } from '@/lib/format';
import { validatePersonSearch, type PersonSearch } from '@/lib/search-params';
import { useUrlChoice } from '@/lib/url-state';
import { personRoute } from '@/router';
import { tr } from '@/lib/i18n';

const DOTTED = '#8b5cf6';

export default function PersonPage() {
  const { personId } = personRoute.useParams();
  const person = usePerson(personId);

  if (person.isPending) {
    return (
      <div className="k-page">
        <Card className="k-card">
          <Skeleton avatar={{ size: 64 }} active paragraph={{ rows: 2 }} />
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={8}>
            <Card className="k-card">
              <CardSkeleton rows={8} />
            </Card>
          </Col>
          <Col xs={24} lg={16}>
            <Card className="k-card">
              <CardSkeleton rows={8} />
            </Card>
          </Col>
        </Row>
      </div>
    );
  }
  if (person.isError) return <QueryError error={person.error} onRetry={() => void person.refetch()} />;
  if (!person.data) return <NotFound what="Person" />;
  return <Profile key={personId} p={person.data} />;
}

/** HR asks for the erasure here; a second person approves it in the settings. */
function RequestErasure({ p }: { p: Person }) {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const requests = useErasureRequests(isHr);
  const request = useRequestErasure();
  const { message } = App.useApp();
  if (!isHr) return null;
  if (requests.data?.some((r) => r.person_id === p.id)) return <Link to="/admin/settings" search={{ tab: 'retention' }}>{tr('Erasure requested')}</Link>;
  return (
    <Popconfirm
      title={tr('Request the erasure of {display_name}?', { display_name: p.display_name })}
      description={tr('Another person from HR must approve it.')}
      okText={tr('Request')}
      onConfirm={() => request.mutate(p.id, { onSuccess: () => void message.success(tr('Erasure requested')), onError: (e) => void message.error(e.message) })}
    >
      <Button danger loading={request.isPending}>
        {tr('Request erasure')}
      </Button>
    </Popconfirm>
  );
}

/** HR sees what this person sees, for example to answer "why can I not find this?" */
function ViewAs({ p }: { p: Person }) {
  const { data: me } = useMe();
  const start = useImpersonate();
  const { message } = App.useApp();
  if (me?.role !== 'schaffe_hr' || me.personId === p.id) return null;
  return (
    <Popconfirm
      title={tr('View Schaffe as {display_name}?', { display_name: p.display_name })}
      description={tr('For 30 minutes, and you can change nothing. It is recorded, and the person can see that.')}
      okText={tr('View')}
      onConfirm={() => start.mutate(p.id, { onError: (e) => void message.error(e.message) })}
    >
      <Button icon={<EyeOutlined />} loading={start.isPending}>
        {tr('View as')}
      </Button>
    </Popconfirm>
  );
}

function Profile({ p }: { p: Person }) {
  // the router merges raw params back in, so an unknown tab still arrives here
  const { tab: requested = 'organisation' } = validatePersonSearch({ ...personRoute.useSearch() });
  const isOn = useFeatures();
  const growthLabel = [isOn('growth_talks') && tr('Growth'), isOn('okrs') && 'OKRs'].filter(Boolean).join(' & ');
  const tab = requested === 'growth' && !growthLabel ? 'organisation' : requested;
  const navigate = useNavigate();

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/people" className="k-link-muted">
          {tr('People')}
        </Link>
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{p.display_name}</span>
      </div>

      <Card className="k-card k-profile-head">
        <div className="k-profile-head-inner">
          <PersonAvatar name={p.display_name} seed={p.id} src={p.avatar_url} size={72} dimmed={p.status === 'left'} />
          <div className="k-profile-head-main">
            <div className="k-profile-name-row">
              <h1 className="k-profile-name">{p.display_name}</h1>
              <StatusTag status={p.status} startDate={p.start_date} endDate={p.end_date} />
              {p.out_of_office && <OutOfOfficeTag />}
              <WorkerTypeTag type={p.worker_type} />
              {p.contractor_company && (
                <Tag variant="filled" color="purple" style={{ marginInlineEnd: 0 }}>
                  {tr('via {contractor_company}', { contractor_company: p.contractor_company })}
                </Tag>
              )}
            </div>
            <div className="k-profile-title">
              {p.job_title && isOn('job_titles') ? (
                <Link to="/job-titles" search={{ q: p.job_title }} className="k-link-muted" title={tr('What the job entails')}>
                  {p.job_title}
                </Link>
              ) : (
                (p.job_title ?? tr('No job title'))
              )}
              {p.primary_org_unit_id && (
                <>
                  <span className="k-dot-sep">·</span>
                  <OrgUnitLink id={p.primary_org_unit_id}>{p.primary_org_unit_name}</OrgUnitLink>
                </>
              )}
              {p.manager_id && (
                <>
                  <span className="k-dot-sep">·</span>
                  <span className="k-muted">{tr('Reports to')}{' '}</span>
                  <PersonLink id={p.manager_id}>{p.manager_name}</PersonLink>
                </>
              )}
            </div>
            <div className="k-profile-contact">
              <a href={`mailto:${p.email}`} className="k-contact">
                <MailOutlined /> {p.email}
              </a>
              {p.phone && (
                <a href={`tel:${p.phone.replace(/\s/g, '')}`} className="k-contact">
                  <PhoneOutlined /> {p.phone}
                </a>
              )}
              {(p.location || p.country_code) && (
                <span className="k-contact">
                  <EnvironmentOutlined /> {[p.location, p.country_code].filter(Boolean).join(', ')}
                </span>
              )}
              {p.timezone && (
                <span className="k-contact">
                  <ClockCircleOutlined /> <LocalTime tz={p.timezone} />
                </span>
              )}
            </div>
          </div>
          {p.status !== 'left' && <ViewAs p={p} />}
          {p.status === 'left' && !p.email.endsWith('@erased.invalid') && <RequestErasure p={p} />}
        </div>
      </Card>

      <Tabs
        activeKey={tab}
        onChange={(k) =>
          void navigate({
            to: '/people/$personId',
            params: { personId: p.id },
            search: k === 'organisation' ? {} : { tab: k as PersonSearch['tab'] },
            resetScroll: false,
          })
        }
        items={[
          { key: 'organisation', label: tr('Organisation') },
          { key: 'job', label: tr('Job') },
          { key: 'timeline', label: tr('Timeline') },
          ...(growthLabel ? [{ key: 'growth', label: growthLabel }] : []),
          { key: 'employment', label: tr('Employment') },
          { key: 'history', label: tr('History') },
        ]}
        className="k-growth-tabs"
      />
      {tab === 'organisation' && <OrganisationTab p={p} />}
      {tab === 'job' && <JobTab p={p} />}
      {tab === 'timeline' && <PersonTimeline p={p} />}
      {tab === 'growth' && <GrowthTab personId={p.id} />}
      {tab === 'employment' && <EmploymentTab p={p} />}
      {tab === 'history' && <HistoryTab personId={p.id} />}
    </div>
  );
}

function GrowthTab({ personId }: { personId: string }) {
  // same queries as the two cards, which render nothing if the viewer may not see any rows
  const series = usePersonSeries(personId);
  const talks = usePersonTalks(personId);
  const okrs = usePersonOkrs(personId);
  const isOn = useFeatures();
  const talksOn = isOn('growth_talks');
  const okrsOn = isOn('okrs');

  if (series.isPending || talks.isPending || okrs.isPending)
    return (
      <Card className="k-card">
        <CardSkeleton rows={4} />
      </Card>
    );

  const error = series.error ?? talks.error ?? okrs.error;
  if (error) return <QueryError error={error} onRetry={() => void Promise.all([series.refetch(), talks.refetch(), okrs.refetch()])} />;
  if (!(talksOn && (series.data?.length || talks.data?.length)) && !(okrsOn && okrs.data?.length))
    return (
      <Card className="k-card">
        <EmptyState title={tr('No {x} to show', { x: [talksOn && tr('growth talks'), okrsOn && 'OKRs'].filter(Boolean).join(` ${tr('or')} `) })} />
      </Card>
    );

  return (
    <div className="k-profile-cards">
      {talksOn && <GrowthProfileCard personId={personId} />}
      {okrsOn && <OkrsProfileCard personId={personId} />}
    </div>
  );
}

function ReportsCard({ title, lines }: { title: string; lines: ReportingLine[] }) {
  if (lines.length === 0) return null;
  return (
    <Card className="k-card" title={`${title} · ${lines.length}`}>
      <div className="k-line-list">
        {lines.map((r) => (
          <LineCard key={r.id} line={r} side="report" />
        ))}
      </div>
    </Card>
  );
}

function OrganisationTab({ p }: { p: Person }) {
  const memberships = usePersonMemberships(p.id);
  const reports = useReports(p.id);
  return (
    <>
      <Reporting person={p} />
      <ReportsCard title={tr('Direct reports')} lines={(reports.data ?? []).filter((l) => l.line_type === 'solid')} />
      <ReportsCard title={tr('Dotted-line reports')} lines={(reports.data ?? []).filter((l) => l.line_type === 'dotted')} />
      <Card className="k-card" title={tr('Org memberships')} styles={{ body: { padding: 0 } }}>
        <Memberships rows={memberships.data} loading={memberships.isPending} error={memberships.error} />
      </Card>
    </>
  );
}

function HistoryTab({ personId }: { personId: string }) {
  const history = usePersonHistory(personId);
  return (
    <Card className="k-card" title={tr('Change history')}>
      <ChangeHistory
        subjectId={personId}
        pages={history.data?.pages}
        isPending={history.isPending}
        error={history.error}
        onRetry={() => void history.refetch()}
        hasNextPage={history.hasNextPage}
        fetchNextPage={() => void history.fetchNextPage()}
        isFetchingNextPage={history.isFetchingNextPage}
      />
    </Card>
  );
}

function LocalTime({ tz }: { tz: string }) {
  try {
    const t = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date());
    return (
      <span>
        {tr('{t} local time', { t })}{' '}<span className="k-muted">({tz})</span>
      </span>
    );
  } catch {
    return <span>{tz}</span>;
  }
}

function EmploymentTab({ p }: { p: Person }) {
  const attrs = usePersonAttributes(p.id);
  const [past, setPast] = useUrlChoice('past', [0, 1]);
  const showPast = past === 1;
  // planned values are on the timeline, the job description on its own tab
  const rows = (attrs.data ?? []).filter((a) => a.valid_from <= isoDate() && a.attribute_key !== 'job_description');
  const pastCount = rows.filter((r) => !r.is_current).length;
  return (
    <Card className="k-card k-profile-employment" title={tr('Employment')}>
      <div className="k-attr-list">
        <Fact label={tr('Employee no.')}>
          <span className="k-mono">{p.employee_number}</span>
        </Fact>
        {p.contractor_company && <Fact label={tr('Contractor company')}>{p.contractor_company}</Fact>}
        <Fact label={tr('Start date')}>
          <span className="k-tabular">{fmtDate(p.start_date)}</span>
        </Fact>
        {p.end_date && (
          <Fact label={tr('End date')}>
            <span className="k-tabular">
              {fmtDate(p.end_date)}
              {p.end_reason && <span className="k-muted"> · {p.end_reason}</span>}
            </span>
          </Fact>
        )}
        <Fact label={tr('Tenure')}>{p.status === 'preboarding' ? tr('Not started yet') : fmtTenure(p.tenure_days)}</Fact>
        {rows
          .filter((a) => showPast || a.is_current)
          .map((a) => (
            <Fact key={a.id} label={tr(a.label)} past={!a.is_current}>
              <AttrValue a={a} />
              {!a.is_current && (
                <span className="k-muted k-attr-range">
                  {fmtDate(a.valid_from)} – {fmtDate(a.valid_to)}
                </span>
              )}
            </Fact>
          ))}
      </div>
      {attrs.isPending && <CardSkeleton rows={4} />}
      {attrs.error && <QueryError error={attrs.error} compact />}
      {pastCount > 0 && (
        <button type="button" className="k-text-btn" onClick={() => setPast(showPast ? 0 : 1)}>
          {showPast ? tr('Hide history') : pastCount === 1 ? tr('Show 1 past value') : tr('Show {pastCount} past values', { pastCount })}
        </button>
      )}
    </Card>
  );
}

function Fact({ label, past, children }: { label: string; past?: boolean; children: ReactNode }) {
  return (
    <div className={`k-attr${past ? ' is-past' : ''}`}>
      <span className="k-attr-label">{label}</span>
      <span className="k-attr-value">{children}</span>
    </div>
  );
}

function AttrValue({ a }: { a: PersonAttribute }) {
  const v = a.value;
  if (v === null || v === undefined) return <span className="k-muted">—</span>;
  switch (a.value_type) {
    case 'boolean':
      return v ? <Tag color="green" variant="filled">{tr('Yes')}</Tag> : <Tag variant="filled">{tr('No')}</Tag>;
    case 'enum':
      return <Tag variant="filled">{humanize(String(v))}</Tag>;
    case 'number':
      return <span className="k-tabular">{a.attribute_key === 'employment_level' ? `${String(v)} %` : String(v)}</span>;
    case 'date':
      return <span className="k-tabular">{fmtDate(String(v))}</span>;
    default:
      return <span>{Array.isArray(v) ? v.join(', ') : String(v)}</span>;
  }
}

function Reporting({ person }: { person: Person }) {
  const navigate = useNavigate();
  const managersQuery = useManagers(person.id);
  const reports = useReports(person.id);
  const chain = useManagementChain(person.id);

  const managers = useMemo(() => (managersQuery.data ?? []).filter((l) => l.is_current), [managersQuery.data]);
  const dottedManagers = managers.filter((m) => m.line_type === 'dotted');

  const graph = useMemo(() => {
    const solidManager = managers.find((m) => m.line_type === 'solid');
    const dottedManagers = managers.filter((m) => m.line_type === 'dotted');
    const solidReports = (reports.data ?? []).filter((l) => l.line_type === 'solid');
    const dottedReports = (reports.data ?? []).filter((l) => l.line_type === 'dotted');
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const ids = new Set<string>();
    const add = (id: string, label: string, title: string | null, extra: Partial<GraphNode> = {}) => {
      if (ids.has(id)) return false;
      ids.add(id);
      nodes.push({
        id,
        label,
        color: avatarColor(label),
        size: 13,
        tooltip: `<b>${label}</b>${title ? `<div style="opacity:.75">${title}</div>` : ''}`,
        ...extra,
      });
      return true;
    };
    // neighbourhood: managers (solid + dotted) → person → reports. The full chain is the breadcrumb above.
    add(person.id, person.display_name, person.job_title, { size: 22, ring: true, bold: true });
    if (solidManager) {
      add(solidManager.manager_id, solidManager.manager_name, solidManager.manager_job_title, { sortKey: 'a' });
      edges.push({ source: solidManager.manager_id, target: person.id, primary: true });
    }
    for (const m of dottedManagers) {
      add(m.manager_id, m.manager_name, m.manager_job_title, { sortKey: `z${m.manager_name}` });
      edges.push({ source: m.manager_id, target: person.id, primary: false, color: DOTTED });
    }
    const MAX = 30;
    for (const r of solidReports.slice(0, MAX)) {
      if (add(r.person_id, r.person_name, r.person_job_title, { sortKey: `a${r.person_name}` })) edges.push({ source: person.id, target: r.person_id, primary: true });
    }
    for (const r of dottedReports.slice(0, MAX)) {
      if (add(r.person_id, r.person_name, r.person_job_title, { sortKey: `z${r.person_name}` }))
        edges.push({ source: person.id, target: r.person_id, primary: false, color: DOTTED });
    }
    return { nodes, edges };
  }, [person.id, person.display_name, person.job_title, managers, reports.data]);

  const layoutOpts = useMemo(() => ({ layerGap: 240, nodeGap: 8 }), []);

  const error = managersQuery.error ?? reports.error ?? chain.error;
  const loading = managersQuery.isPending || reports.isPending || chain.isPending;
  const chainAbove = (chain.data ?? []).filter((c) => c.id !== person.id);
  // a lone solid manager is already in the chain
  const showGraph = !loading && !error && (dottedManagers.length > 0 || !!reports.data?.length);

  return (
    <Card
      className="k-card"
      title={tr('Reporting')}
      extra={
        showGraph && (
          <span className="k-line-legend">
            <span>
              <span className="k-legend-line" />{' '}{tr('Solid line')}
            </span>
            <span>
              <span className="k-legend-line is-dashed" style={{ borderColor: DOTTED }} />{' '}{tr('Dotted line')}
            </span>
          </span>
        )
      }
    >
      {error ? (
        <QueryError error={error} onRetry={() => void Promise.all([managersQuery.refetch(), reports.refetch(), chain.refetch()])} compact />
      ) : loading ? (
        <CardSkeleton rows={6} />
      ) : (
        <div className="k-reporting">
          <div className="k-chain" aria-label={tr('Management chain')}>
            {chainAbove.length === 0 ? (
              <span className="k-muted">{tr('Top of the reporting tree')}</span>
            ) : (
              chainAbove.map((c) => (
                <span key={c.id} className="k-chain-item">
                  <PersonLink id={c.id}>
                    <PersonAvatar name={c.display_name} seed={c.id} size={20} /> {c.display_name}
                  </PersonLink>
                  <RightOutlined className="k-chain-sep" />
                </span>
              ))
            )}
            {chainAbove.length > 0 && <span className="k-chain-self">{person.display_name}</span>}
          </div>
          {dottedManagers.length > 0 && (
            <div className="k-line-list">
              {dottedManagers.map((m) => (
                <LineCard key={m.id} line={m} side="manager" />
              ))}
            </div>
          )}
          {showGraph && (
            <LayeredGraph
              nodes={graph.nodes}
              edges={graph.edges}
              layout={layoutOpts}
              minHeight={150}
              maxHeight={720}
              labelSpace={170}
              secondaryColor={DOTTED}
              ariaLabel={tr('Reporting neighbourhood')}
              onNodeClick={(id) =>
                id !== person.id && void navigate({ to: '/people/$personId', params: { personId: id } })
              }
            />
          )}
        </div>
      )}
    </Card>
  );
}

function LineCard({ line, side }: { line: ReportingLine; side: 'manager' | 'report' }) {
  const id = side === 'manager' ? line.manager_id : line.person_id;
  const name = side === 'manager' ? line.manager_name : line.person_name;
  const title = side === 'manager' ? line.manager_job_title : line.person_job_title;
  const dotted = line.line_type === 'dotted';
  return (
    <Link to="/people/$personId" params={{ personId: id }} className={`k-line-card${dotted ? ' is-dotted' : ''}`}>
      <PersonAvatar name={name} seed={id} size={30} />
      <span className="k-line-card-text">
        <span className="k-line-card-name">{name}</span>
        <span className="k-muted k-ellipsis">{title ?? '—'}</span>
      </span>
      <Tooltip title={dotted ? tr('Dotted line since {day}', { day: fmtDate(line.valid_from) }) : tr('Solid line since {day}', { day: fmtDate(line.valid_from) })}>
        <Tag variant="filled" color={dotted ? 'purple' : 'default'} style={{ marginInlineEnd: 0 }}>
          {side === 'manager' ? (dotted ? tr('Dotted manager') : tr('Manager')) : dotted ? tr('Dotted') : tr('Solid')}
        </Tag>
      </Tooltip>
    </Link>
  );
}

function Memberships({ rows, loading, error }: { rows: Membership[] | undefined; loading: boolean; error: unknown }) {
  const [filter, setFilter] = useUrlChoice<'current' | 'all'>('memberships', ['current', 'all']);
  if (loading) return <div style={{ padding: 16 }}><CardSkeleton rows={3} /></div>;
  if (error) return <QueryError error={error} compact />;
  const all = rows ?? [];
  const current = all.filter((m) => m.is_current || m.valid_from > new Date().toISOString().slice(0, 10));
  const data = filter === 'current' ? current : all;
  return (
    <>
      {all.length > current.length && (
        <div className="k-card-toolbar">
          <Segmented
            size="small"
            value={filter}
            onChange={(v) => setFilter(v as 'current' | 'all')}
            options={[
              { value: 'current', label: tr('Current ({count})', { count: current.length }) },
              { value: 'all', label: tr('All incl. past ({count})', { count: all.length }) },
            ]}
          />
        </div>
      )}
      <Table<Membership>
        rowKey="id"
        size="small"
        pagination={false}
        dataSource={data}
        rowClassName={(m) => (m.is_current ? '' : 'k-row-dim')}
        locale={{ emptyText: <EmptyState title={tr('No memberships')} /> }}
        scroll={{ x: 640 }}
        columns={[
          {
            title: tr('Org unit'),
            key: 'unit',
            render: (_, m) => (
              <span className="k-unit-cell">
                <OrgUnitLink id={m.org_unit_id}>{m.org_unit_name}</OrgUnitLink>
                {m.is_primary && (
                  <Tooltip title={tr('Primary membership')}>
                    <StarFilled style={{ color: '#f59e0b', fontSize: 11 }} />
                  </Tooltip>
                )}
                <span className="k-muted k-mono">{m.org_unit_code}</span>
              </span>
            ),
          },
          { title: tr('Kind'), key: 'kind', width: 120, render: (_, m) => <KindTag kind={m.org_unit_kind} /> },
          { title: tr('Role'), key: 'role', width: 90, render: (_, m) => <MembershipRoleTag role={m.role} /> },
          { title: tr('Allocation'), key: 'alloc', width: 100, align: 'right', render: (_, m) => <span className="k-tabular">{m.allocation_percent} %</span> },
          {
            title: tr('Period'),
            key: 'period',
            width: 200,
            render: (_, m) => (
              <span className="k-tabular">
                {fmtDate(m.valid_from)} – {m.valid_to ? fmtDate(m.valid_to) : <span className="k-muted">{tr('today')}</span>}
              </span>
            ),
          },
        ]}
      />
    </>
  );
}
