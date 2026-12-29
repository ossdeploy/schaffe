import { Card, Table, Tag } from 'antd';
import { useMe } from '@/api/auth';
import { PageHeader } from '@/components/ui/PageHeader';
import { NotFound } from '@/components/ui/states';

/**
 * Describes the access rules, it does not enforce them: that is done by the row level security in packages/db/src/migrations.
 * shortcut: written by hand, change it together with the policies (and specs/05-access-and-security.md).
 */
const ROLES = [
  { key: 'employee', name: 'Employee', who: 'Everyone who signs in, unless they are HR or only an administrator.', how: 'Automatic, or granted on the page Access' },
  { key: 'hr', name: 'HR admin', who: 'Personnel administration. Can also do everything an employee can.', how: 'Group of the identity provider, or granted on the page Access' },
  { key: 'admin', name: 'Admin', who: 'Manages who has which role. Sees no HR data without one of the two roles above.', how: 'Group of the identity provider' },
  { key: 'service', name: 'Service', who: 'Local MCP server for AI assistants. Read-only, not for people.', how: 'Configuration of the installation' },
];

const SCOPES = {
  all: { label: 'All', depth: 'Whole company', text: 'Every record, wherever the person or unit is in the hierarchy.' },
  own: { label: 'Own', depth: 'Only you', text: 'Records about you, or that belong to you or were written by you.' },
  hosted: { label: 'Hosted', depth: 'No hierarchy', text: 'Growth talks you host, whoever the other person reports to.' },
  shared: { label: 'Shared', depth: 'No hierarchy', text: 'OKRs somebody shared with you.' },
  direct: { label: 'Direct reports', depth: 'One level down', text: 'People whose current solid-line manager you are. Not the people who report to them.' },
  below: { label: 'All levels below', depth: 'Every level down', text: 'Your direct reports, their reports and so on, along current solid lines.' },
  unit: { label: 'Units you lead', depth: 'That unit', text: 'Org units in which you currently are lead or deputy.' },
  subunits: { label: 'Units below', depth: 'Every level down', text: 'All units below a unit you lead, including those attached by a secondary edge.' },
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
    area: 'People, org units, memberships, reporting lines, attributes, locations, job titles, career levels',
    employee: [{ can: 'View', scopes: ['all'], note: 'without the next row' }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'], note: 'without the next row' }],
  },
  {
    area: 'Planned changes (planned org units: HR only), last day, leaving reason, absences, retirement date',
    employee: [{ can: 'View', scopes: ['own', 'below'], note: 'others only see “Out of office”' }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
  },
  {
    area: 'Growth talks',
    employee: [
      { can: 'View', scopes: ['own', 'hosted', 'direct'], note: 'preparation of the other side from 3 days before the talk' },
      { can: 'Edit', scopes: ['own', 'hosted'], note: 'own preparation, shared notes; host also summary and schedule' },
      { can: 'Edit', scopes: ['direct'], note: 'schedule and host only' },
    ],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: 'schedule and host only' }],
    service: [{ can: 'View', scopes: ['all'], note: 'dates, status and titles, no content' }],
  },
  {
    area: 'Private notes on growth talks',
    employee: [{ can: 'View', scopes: ['own'] }, { can: 'Edit', scopes: ['own'] }],
    hr: [{ can: 'View', scopes: ['own'] }, { can: 'Edit', scopes: ['own'] }],
  },
  {
    area: 'Coverage and statistics of growth talks',
    employee: [{ can: 'View', scopes: ['below'] }],
    hr: [{ can: 'View', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'] }],
  },
  {
    area: 'OKRs',
    employee: [
      { can: 'View', scopes: ['all'], note: 'public ones' },
      { can: 'View', scopes: ['own', 'shared', 'direct', 'unit', 'subunits'], note: 'private ones: own and units you lead only' },
      { can: 'Edit', scopes: ['own', 'direct', 'unit', 'subunits'], note: 'private ones: own and units you lead only' },
    ],
    hr: [{ can: 'View', scopes: ['all'], note: 'except private ones' }, { can: 'Edit', scopes: ['all'], note: 'except private ones' }],
    service: [{ can: 'View', scopes: ['all'], note: 'public ones' }],
  },
  {
    area: 'Goals (bonus)',
    employee: [{ can: 'View', scopes: ['own', 'direct'], note: 'own ones can be acknowledged' }, { can: 'Edit', scopes: ['direct'] }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['direct'] }, { can: 'Edit', scopes: ['all'], note: 'achievement range only' }],
  },
  {
    area: 'Company deadlines (timeline)',
    employee: [{ can: 'View', scopes: ['own', 'direct'], note: 'those of the level in the hierarchy' }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
  },
  {
    area: 'Positions (external ones are public on the career page)',
    employee: [
      { can: 'View', scopes: ['all'], note: 'open ones' },
      { can: 'View', scopes: ['own', 'unit', 'subunits'], note: 'any status; own = you are the hiring manager' },
      { can: 'Edit', scopes: ['unit', 'subunits'], note: 'drafts only; announcing and ads are up to HR' },
    ],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }],
    service: [{ can: 'View', scopes: ['all'], note: 'open ones' }],
  },
  {
    area: 'Trainings: who has to do what, and is it done',
    employee: [{ can: 'View', scopes: ['own', 'below'], note: 'attempts and scores: own only' }],
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: 'courses and assignments; not the results' }],
  },
  {
    area: 'Change log',
    employee: [{ can: 'View', scopes: ['all'], note: 'entries about data you may see; growth talks: own changes only; training results: own only' }],
    hr: [{ can: 'View', scopes: ['all'], note: 'except private notes and private OKRs' }],
    service: [{ can: 'View', scopes: ['all'], note: 'entries about data it may see; no growth talks, no trainings' }],
  },
  { area: 'Point in time', hr: [{ can: 'View', scopes: ['all'] }], service: [{ can: 'View', scopes: ['all'] }] },
  {
    area: 'Retention and erasure',
    hr: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'], note: 'a second person from HR approves an erasure' }],
  },
  { area: 'Settings', hr: [{ can: 'Edit', scopes: ['all'], note: 'which features are switched on' }] },
  { area: 'Granted roles', admin: [{ can: 'View', scopes: ['all'] }, { can: 'Edit', scopes: ['all'] }] },
];

const renderRules = (rules?: Rule[]) =>
  rules ? (
    rules.map((r, i) => (
      <div key={i} style={{ marginBottom: 6 }}>
        <strong>{r.can}</strong>{' '}
        {r.scopes.map((s) => (
          <Tag key={s} variant="filled" color={s === 'all' ? 'green' : 'blue'} style={{ marginInlineEnd: 4 }}>
            {SCOPES[s].label}
          </Tag>
        ))}
        {r.note && <div className="k-muted">{r.note}</div>}
      </div>
    ))
  ) : (
    <span className="k-muted">No access</span>
  );

/** Which roles exist, what they may do and how far that reaches (admins). */
export default function RbacPage() {
  const { data: me } = useMe();
  if (!me?.isAdmin) return <NotFound what="Page" />;

  return (
    <div className="k-page">
      <PageHeader title="RBAC" subtitle="Role-based access control: which roles exist, what they may do, and for whom" />
      <Card title="Roles" style={{ marginBottom: 16 }}>
        <Table
          size="middle"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={ROLES}
          columns={[
            { title: 'Role', dataIndex: 'name', render: (n: string) => <strong>{n}</strong> },
            { title: 'Who', dataIndex: 'who' },
            { title: 'Assigned by', dataIndex: 'how' },
          ]}
        />
        <p style={{ marginBottom: 0 }}>
          <strong>Manager and unit lead are not roles.</strong> Their additional access comes from the reporting lines and memberships in the directory, see Scopes. It starts and ends with them.
        </p>
      </Card>
      <Card title="Access per role" style={{ marginBottom: 16 }}>
        <Table<Area>
          rowKey="area"
          size="middle"
          pagination={false}
          scroll={{ x: 1000 }}
          dataSource={AREAS}
          onRow={() => ({ style: { verticalAlign: 'top' } })}
          columns={[
            { title: 'Data', dataIndex: 'area', width: 200, render: (a: string) => <strong>{a}</strong> },
            ...ROLES.map((r) => ({ title: r.name, key: r.key, dataIndex: r.key, width: r.key === 'employee' ? 320 : undefined, render: renderRules })),
          ]}
        />
      </Card>
      <Card title="Scopes">
        <p style={{ marginTop: 0 }}>
          A scope says for which records a right applies. A right with several scopes applies if one of them fits. Dotted lines and past or future records give no access.
        </p>
        <Table
          size="middle"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={Object.entries(SCOPES).map(([key, s]) => ({ key, ...s }))}
          columns={[
            { title: 'Scope', dataIndex: 'label', render: (l: string, s) => <Tag variant="filled" color={s.key === 'all' ? 'green' : 'blue'}>{l}</Tag> },
            { title: 'Level in the hierarchy', dataIndex: 'depth' },
            { title: 'Applies to', dataIndex: 'text' },
          ]}
        />
        <p style={{ marginBottom: 0 }}>
          <strong>Example:</strong> A reports to B, and B reports to C. B sees the growth talks, goals and absences of A. C sees the absences of A and whether A has growth talks, but neither their content nor the goals of A.
        </p>
      </Card>
    </div>
  );
}
