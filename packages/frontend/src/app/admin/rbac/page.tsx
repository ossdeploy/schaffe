import { Card, Table, Tag } from 'antd';
import { useMe } from '@/api/auth';
import { PageHeader } from '@/components/ui/PageHeader';
import { NotFound } from '@/components/ui/states';
import { tr } from '@/lib/i18n';

/**
 * Describes the access rules, it does not enforce them: that is done by the row level security in packages/db/src/migrations.
 * shortcut: written by hand, change it together with the policies (and specs/05-access-and-security.md).
 */
const ROLES = [
  { key: 'employee', name: tr('Employee'), who: tr('Everyone who signs in, unless they are HR admin.'), how: tr('Automatic, or granted on the page Access') },
  { key: 'hr', name: tr('HR admin'), who: tr('Personnel administration. Can also do everything an employee can.'), how: tr('Automatic for administrators, group of the identity provider, or granted on the page Access') },
  { key: 'admin', name: tr('Admin'), who: tr('Manages who has which role. Is HR admin too, until they take that role from themselves on the page Access.'), how: tr('Group of the identity provider') },
  { key: 'service', name: tr('Service'), who: tr('Local MCP server for AI assistants. Read-only, not for people.'), how: tr('Configuration of the installation') },
];

const SCOPES = {
  all: { label: tr('All'), depth: tr('Whole company'), text: tr('Every record, wherever the person or unit is in the hierarchy.') },
  own: { label: tr('Own'), depth: tr('Only you'), text: tr('Records about you, or that belong to you or were written by you.') },
  hosted: { label: tr('Hosted'), depth: tr('No hierarchy'), text: tr('Growth talks you host, whoever the other person reports to.') },
  shared: { label: tr('Shared'), depth: tr('No hierarchy'), text: tr('OKRs somebody shared with you.') },
  direct: { label: tr('Direct reports'), depth: tr('One level down'), text: tr('People whose current solid-line manager you are. Not the people who report to them.') },
  below: { label: tr('All levels below'), depth: tr('Every level down'), text: tr('Your direct reports, their reports and so on, along current solid lines.') },
  unit: { label: tr('Units you lead'), depth: tr('That unit'), text: tr('Org units in which you currently are lead or deputy.') },
  subunits: { label: tr('Units below'), depth: tr('Every level down'), text: tr('All units below a unit you lead, including those attached by a secondary edge.') },
} as const;
type Scope = keyof typeof SCOPES;

interface Rule {
  can: 'View' | 'Edit';
  scopes: Scope[];
  note?: string;
}
interface Area {
  area: string;
  employee?: Rule[];
  hr?: Rule[];
  admin?: Rule[];
  service?: Rule[];
}

const AREAS: Area[] = [
  {
    area: tr('People, org units, memberships, reporting lines, attributes, locations, job titles, career levels'),
    employee: [{ can: 'View', scopes: ['all'], note: tr('without the next row') }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'], note: tr('without the next row') }],
  },
  {
    area: tr('Planned changes (planned org units: HR only), last day, leaving reason, absences, retirement date'),
    employee: [{ can: 'View', scopes: ['own', 'below'], note: tr('others only see “Out of office”') }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
  },
  {
    area: tr('Growth talks'),
    employee: [
      { can: 'View', scopes: ['own', 'hosted', 'direct'], note: tr('preparation of the other side from 3 days before the talk') },
      { can: 'Edit', scopes: ['own', 'hosted'], note: tr('own preparation, shared notes; host also summary and schedule') },
      { can: 'Edit', scopes: ['direct'], note: tr('schedule and host only') },
    ],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: tr('schedule and host only') }],
    service: [{ can: 'View', scopes: ['all'], note: tr('dates, status and titles, no content') }],
  },
  {
    area: tr('Private notes on growth talks'),
    employee: [{ can: 'View', scopes: ['own'] }, { can: 'Edit', scopes: ['own'] }],
    hr: [{ can: 'View', scopes: ['own'] }, { can: 'Edit', scopes: ['own'] }],
  },
  {
    area: tr('Coverage and statistics of growth talks'),
    employee: [{ can: 'View', scopes: ['below'] }],
    hr: [{ can: 'View', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'] }],
  },
  {
    area: tr('OKRs'),
    employee: [
      { can: 'View', scopes: ['all'], note: tr('public ones') },
      { can: 'View', scopes: ['own', 'shared', 'direct', 'unit', 'subunits'], note: tr('private ones: own and units you lead only') },
      { can: 'Edit', scopes: ['own', 'direct', 'unit', 'subunits'], note: tr('private ones: own and units you lead only') },
    ],
    hr: [{ can: 'View', scopes: ['all'], note: tr('except private ones') }, { can: 'Edit', scopes: ['all'], note: tr('except private ones') }],
    service: [{ can: 'View', scopes: ['all'], note: tr('public ones') }],
  },
  {
    area: tr('Goals (bonus)'),
    employee: [{ can: 'View', scopes: ['own', 'direct'], note: tr('own ones can be acknowledged') }, { can: 'Edit', scopes: ['direct'] }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['direct'] }, { can: 'Edit', scopes: ['all'], note: tr('achievement range only') }],
  },
  {
    area: tr('Company deadlines'),
    employee: [{ can: 'View', scopes: ['own', 'direct'], note: tr('those of the level in the hierarchy') }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
  },
  {
    area: tr('Positions (external ones are public on the career page)'),
    employee: [
      { can: 'View', scopes: ['all'], note: tr('open ones') },
      { can: 'View', scopes: ['own', 'unit', 'subunits'], note: tr('any status; own = you are the hiring manager') },
      { can: 'Edit', scopes: ['unit', 'subunits'], note: tr('drafts only; announcing and ads are up to HR') },
    ],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'], note: tr('open ones') }],
  },
  {
    area: tr('Trainings: who has to do what, and is it done'),
    employee: [{ can: 'View', scopes: ['own', 'below'], note: tr('attempts and scores: own only') }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: tr('courses and assignments; not the results') }],
  },
  {
    area: tr('Change log'),
    employee: [{ can: 'View', scopes: ['all'], note: tr('entries about data you may see; growth talks: own changes only; training results: own only') }],
    hr: [{ can: 'View', scopes: ['all'], note: tr('except private notes and private OKRs') }],
    service: [{ can: 'View', scopes: ['all'], note: tr('entries about data it may see; no growth talks, no trainings') }],
  },
  { area: tr('Point in time'), hr: [{ can: 'View', scopes: ['all'] }], service: [{ can: 'View', scopes: ['all'] }] },
  {
    area: tr('Retention and erasure'),
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: tr('a second person from HR approves an erasure') }],
  },
  { area: tr('Settings'), hr: [{ can: 'Edit', scopes: ['all'], note: tr('which features are switched on') }] },
  { area: tr('Granted roles'), admin: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }] },
];

const renderRules = (rules?: Rule[]) =>
  rules ? (
    rules.map((r, i) => (
      <div key={i} style={{ marginBottom: 6 }}>
        <strong>{tr(r.can)}</strong>{' '}
        {r.scopes.map((s) => (
          <Tag key={s} variant="filled" color={s === 'all' ? 'green' : 'blue'} style={{ marginInlineEnd: 4 }}>
            {SCOPES[s].label}
          </Tag>
        ))}
        {r.note && <div className="k-muted">{r.note}</div>}
      </div>
    ))
  ) : (
    <span className="k-muted">{tr('No access')}</span>
  );

/** Which roles exist, what they may do and how far that reaches (admins). */
export default function RbacPage() {
  const { data: me } = useMe();
  if (!me?.isAdmin) return <NotFound what="Page" />;

  return (
    <div className="k-page">
      <PageHeader title={tr('RBAC')} subtitle={tr('Role-based access control: which roles exist, what they may do, and for whom')} />
      <Card title={tr('Roles')} style={{ marginBottom: 16 }}>
        <Table
          size="middle"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={ROLES}
          columns={[
            { title: tr('Role'), dataIndex: 'name', render: (n: string) => <strong>{n}</strong> },
            { title: tr('Who'), dataIndex: 'who' },
            { title: tr('Assigned by'), dataIndex: 'how' },
          ]}
        />
        <p style={{ marginBottom: 0 }}>
          <strong>{tr('Manager and unit lead are not roles.')}</strong>{' '}{tr('Their additional access comes from the reporting lines and memberships in the directory, see Scopes. It starts and ends with them.')}
        </p>
      </Card>
      <Card title={tr('Access per role')} style={{ marginBottom: 16 }}>
        <Table<Area>
          rowKey="area"
          size="middle"
          pagination={false}
          scroll={{ x: 1000 }}
          dataSource={AREAS}
          onRow={() => ({ style: { verticalAlign: 'top' } })}
          columns={[
            { title: tr('Data'), dataIndex: 'area', width: 200, render: (a: string) => <strong>{a}</strong> },
            ...ROLES.map((r) => ({ title: r.name, key: r.key, dataIndex: r.key, width: r.key === 'employee' ? 320 : undefined, render: renderRules })),
          ]}
        />
      </Card>
      <Card title={tr('Scopes')}>
        <p style={{ marginTop: 0 }}>
          {tr('A scope says for which records a right applies. A right with several scopes applies if one of them fits. Dotted lines and past or future records give no access.')}
        </p>
        <Table
          size="middle"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={Object.entries(SCOPES).map(([key, s]) => ({ key, ...s }))}
          columns={[
            { title: tr('Scope'), dataIndex: 'label', render: (l: string, s) => <Tag variant="filled" color={s.key === 'all' ? 'green' : 'blue'}>{l}</Tag> },
            { title: tr('Level in the hierarchy'), dataIndex: 'depth' },
            { title: tr('Applies to'), dataIndex: 'text' },
          ]}
        />
        <p style={{ marginBottom: 0 }}>
          <strong>{tr('Example:')}</strong>{' '}{tr('A reports to B, and B reports to C. B sees the growth talks, goals and absences of A. C sees the absences of A and whether A has growth talks, but neither their content nor the goals of A.')}
        </p>
      </Card>
    </div>
  );
}
