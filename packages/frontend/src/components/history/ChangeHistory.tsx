/**
 * Human-readable change history from `api.change_log`. Rows of one transaction are grouped into
 * one timeline entry; "end old row + insert new row" pairs (team move, new manager, attribute
 * change) are merged into a single `old → new` line.
 */
import { ApartmentOutlined, EditOutlined, PlusCircleOutlined, TagsOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { Button, Timeline, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import type { ChangeLogEntry, JobAd } from '@schaffe/shared';
import { useAttributeDefinitions } from '@/api/attributes';
import { useOrgUnitMap } from '@/api/orgUnits';
import { useTrainings } from '@/api/trainings';
import { usePeopleNames } from '@/api/people';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, fmtDateTime, humanize } from '@/lib/format';


const FIELD_LABELS: Record<string, string> = {
  job_title: 'Job title',
  end_date: 'End date',
  end_reason: 'End reason',
  start_date: 'Start date',
  location: 'Location',
  country_code: 'Country',
  timezone: 'Time zone',
  phone: 'Phone',
  email: 'E-mail',
  given_name: 'First name',
  family_name: 'Last name',
  worker_type: 'Worker type',
  contractor_company: 'Contractor company',
  employee_number: 'Employee number',
  name: 'Name',
  code: 'Code',
  kind: 'Kind',
  description: 'Description',
  cost_center: 'Cost center',
  valid_from: 'Valid from',
  valid_to: 'Valid to',
  role: 'Role',
  allocation_percent: 'Allocation',
  is_primary: 'Primary',
  line_type: 'Line type',
  edge_type: 'Edge type',
  title: 'Title',
  visibility: 'Visibility',
  status: 'Status',
  period_start: 'Period',
  owner_person_id: 'Owner',
  owner_org_unit_id: 'Owner unit',
  org_unit_id: 'Org unit',
  hiring_manager_id: 'Hiring manager',
  filled_by_person_id: 'Filled by',
  target_start_date: 'Target start',
  opened_on: 'Opened',
  job_url: 'Job page',
  contact_email: 'Contact e-mail',
  boards: 'Job boards', // entries from before `ads`
  ads: 'Published on',
  external: 'Announced externally',
};

function fmtValue(v: unknown, field?: string): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map((x) => fmtValue(x, field)).join(', ') || '—';
  if (typeof v === 'number') return field === 'allocation_percent' || field === 'employment_level' || field === 'weight' || field === 'achievement' || field === 'max_percent' ? `${v} %` : String(v);
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) return fmtDate(v);
    if (field === 'worker_type' || field === 'role' || field === 'kind') return humanize(v);
    return v;
  }
  if (field === 'ads') return (v as JobAd).url ? `${(v as JobAd).board} (${(v as JobAd).url})` : (v as JobAd).board;
  return JSON.stringify(v);
}

interface Line {
  key: string;
  icon: 'edit' | 'unit' | 'manager' | 'attr' | 'create';
  node: ReactNode;
}

interface Ctx {
  unitName: (id: unknown) => ReactNode;
  personName: (id: unknown) => ReactNode;
  attrLabel: (key: unknown) => string;
  trainingName: (id: unknown) => string;
  /** the subject of the history (person or unit) — omitted from sentences */
  subjectId: string;
}

/** "updated: Summary, Shared notes" — growth content values are not shown in the log */
const fieldList = (e: ChangeLogEntry) =>
  e.operation === 'UPDATE' ? `updated: ${(e.changed_fields ?? []).map((f) => FIELD_LABELS[f] ?? humanize(f)).join(', ')}` : e.operation.toLowerCase();

const Diff = ({ from, to }: { from: string; to: string }) => (
  <>
    <span className="k-diff-old">{from}</span>
    <span className="k-diff-arrow">→</span>
    <span className="k-diff-new">{to}</span>
  </>
);

const B = ({ children }: { children: ReactNode }) => <span className="k-diff-field">{children}</span>;

function describeTx(entries: ChangeLogEntry[], ctx: Ctx): Line[] {
  const lines: Line[] = [];
  const used = new Set<number>();
  const ended = (e: ChangeLogEntry) => e.operation === 'UPDATE' && (e.changed_fields ?? []).length === 1 && e.changed_fields?.[0] === 'valid_to';
  const inserts = entries.filter((e) => e.operation === 'INSERT');

  // pairs: ended row + inserted row of the same table/kind → old → new
  for (const end of entries.filter(ended)) {
    const o = end.old_data ?? {};
    const match = inserts.find((ins) => {
      if (used.has(ins.id) || ins.table_name !== end.table_name) return false;
      const n = ins.new_data ?? {};
      if (end.table_name === 'person_attributes') return n.attribute_key === o.attribute_key && n.person_id === o.person_id;
      if (end.table_name === 'memberships') return n.person_id === o.person_id && n.is_primary === true && o.is_primary === true;
      if (end.table_name === 'reporting_lines') return n.person_id === o.person_id && n.line_type === o.line_type;
      return false;
    });
    if (!match) continue;
    used.add(end.id).add(match.id);
    const n = match.new_data ?? {};
    if (end.table_name === 'person_attributes') {
      lines.push({
        key: `p${end.id}`,
        icon: 'attr',
        node: (
          <>
            <B>{ctx.attrLabel(o.attribute_key)}</B> <Diff from={fmtValue(o.value, String(o.attribute_key))} to={fmtValue(n.value, String(n.attribute_key))} />
          </>
        ),
      });
    } else if (end.table_name === 'memberships') {
      lines.push({
        key: `p${end.id}`,
        icon: 'unit',
        node: (
          <>
            <B>Moved</B> from {ctx.unitName(o.org_unit_id)} to {ctx.unitName(n.org_unit_id)}
          </>
        ),
      });
    } else {
      lines.push({
        key: `p${end.id}`,
        icon: 'manager',
        node: (
          <>
            <B>{n.line_type === 'dotted' ? 'Dotted-line manager' : 'Manager'}</B> {ctx.personName(o.manager_id)} <span className="k-diff-arrow">→</span>{' '}
            {ctx.personName(n.manager_id)}
          </>
        ),
      });
    }
  }

  for (const e of entries) {
    if (used.has(e.id)) continue;
    const o = e.old_data ?? {};
    const n = e.new_data ?? {};
    const d = e.operation === 'DELETE' ? o : n;
    const key = `e${e.id}`;
    switch (e.table_name) {
      case 'people':
      case 'org_units': {
        if (e.operation === 'INSERT') {
          lines.push({
            key,
            icon: 'create',
            node:
              e.table_name === 'people' ? (
                <>
                  <B>Person created</B> · starts {fmtValue(n.start_date)}
                  {n.job_title ? <> as {String(n.job_title)}</> : null}
                </>
              ) : (
                <>
                  <B>Org unit created</B> · {String(n.name ?? '')} ({String(n.code ?? '')})
                </>
              ),
          });
        } else if (e.operation === 'DELETE') {
          lines.push({ key, icon: 'edit', node: <B>Record deleted</B> });
        } else {
          for (const f of e.changed_fields ?? []) {
            lines.push({
              key: `${key}${f}`,
              icon: 'edit',
              node: (
                <>
                  <B>{FIELD_LABELS[f] ?? humanize(f)}</B> <Diff from={fmtValue(o[f], f)} to={fmtValue(n[f], f)} />
                </>
              ),
            });
          }
        }
        break;
      }
      case 'memberships': {
        const unit = d.org_unit_id === ctx.subjectId ? ctx.personName(d.person_id) : ctx.unitName(d.org_unit_id);
        const detail = `${d.role && d.role !== 'member' ? ` as ${String(d.role)}` : ''}${d.is_primary ? ' (primary)' : ''}${
          typeof d.allocation_percent === 'number' && d.allocation_percent < 100 ? ` · ${d.allocation_percent} %` : ''
        }`;
        if (e.operation === 'INSERT')
          lines.push({ key, icon: 'unit', node: <><B>Membership</B> {unit}{detail} from {fmtValue(n.valid_from)}</> });
        else if (ended(e))
          lines.push({ key, icon: 'unit', node: <><B>Membership ended</B> {unit} on {fmtValue(n.valid_to)}</> });
        else if (e.operation === 'DELETE') lines.push({ key, icon: 'unit', node: <><B>Membership removed</B> {unit}</> });
        else
          lines.push({
            key,
            icon: 'unit',
            node: (
              <>
                <B>Membership</B> {unit}:{' '}
                {(e.changed_fields ?? []).map((f, i) => (
                  <span key={f}>
                    {i > 0 && ', '}
                    {FIELD_LABELS[f] ?? f} <Diff from={fmtValue(o[f], f)} to={fmtValue(n[f], f)} />
                  </span>
                ))}
              </>
            ),
          });
        break;
      }
      case 'reporting_lines': {
        const other = d.person_id === ctx.subjectId ? ctx.personName(d.manager_id) : ctx.personName(d.person_id);
        const towards = d.person_id === ctx.subjectId ? 'reports to' : 'manages';
        const type = d.line_type === 'dotted' ? 'dotted line' : 'solid line';
        if (e.operation === 'INSERT')
          lines.push({ key, icon: 'manager', node: <><B>Reporting</B> {towards} {other} ({type}) from {fmtValue(n.valid_from)}</> });
        else if (ended(e)) lines.push({ key, icon: 'manager', node: <><B>Reporting ended</B> {type} to {other} on {fmtValue(n.valid_to)}</> });
        else lines.push({ key, icon: 'manager', node: <><B>Reporting line</B> {other} {e.operation.toLowerCase()}d</> });
        break;
      }
      case 'person_attributes': {
        const label = ctx.attrLabel(d.attribute_key);
        if (e.operation === 'INSERT')
          lines.push({ key, icon: 'attr', node: <><B>{label}</B> set to {fmtValue(n.value, String(n.attribute_key))}</> });
        else if (ended(e))
          lines.push({ key, icon: 'attr', node: <><B>{label}</B> {fmtValue(o.value, String(o.attribute_key))} valid until {fmtValue(n.valid_to)}</> });
        else
          lines.push({ key, icon: 'attr', node: <><B>{label}</B> <Diff from={fmtValue(o.value)} to={fmtValue(n.value)} /></> });
        break;
      }
      case 'org_unit_edges': {
        const parent = ctx.unitName(d.parent_id);
        const type = String(d.edge_type ?? '');
        lines.push({
          key,
          icon: 'unit',
          node:
            e.operation === 'DELETE' ? (
              <><B>Parent removed</B> {parent} ({type})</>
            ) : (
              <><B>{humanize(type)} parent</B> {parent} {e.operation === 'INSERT' ? 'added' : 'changed'}</>
            ),
        });
        break;
      }
      case 'growth_talk_series': {
        if (e.operation === 'INSERT')
          lines.push({ key, icon: 'create', node: <><B>Growth series started</B> {humanize(String(n.cadence ?? ''))} with {ctx.personName(n.host_id)}</> });
        else lines.push({ key, icon: 'edit', node: <><B>Growth series</B> {fieldList(e)}</> });
        break;
      }
      case 'growth_talks': {
        if (e.operation === 'INSERT') lines.push({ key, icon: 'create', node: <><B>Growth talk scheduled</B> for {fmtValue(n.scheduled_at)}</> });
        else if (e.changed_fields?.includes('status'))
          lines.push({ key, icon: 'edit', node: <><B>Growth talk {String(n.status)}</B> · {fmtValue(o.scheduled_at)}</> });
        else lines.push({ key, icon: 'edit', node: <><B>Growth talk</B> {fieldList(e)}</> });
        break;
      }
      case 'growth_talk_action_items': {
        const title = String(d.title ?? '');
        if (e.operation === 'INSERT') lines.push({ key, icon: 'create', node: <><B>Action item</B> {title}{n.carried_over_from_id ? ' carried over' : ' added'}</> });
        else if (e.changed_fields?.includes('status')) lines.push({ key, icon: 'edit', node: <><B>Action item</B> {title} <Diff from={humanize(String(o.status))} to={humanize(String(n.status))} /></> });
        else lines.push({ key, icon: 'edit', node: <><B>Action item</B> {title} {e.operation === 'DELETE' ? 'removed' : fieldList(e)}</> });
        break;
      }
      case 'okrs':
      case 'goals': {
        const title = String(d.title ?? '');
        if (e.operation === 'INSERT') lines.push({ key, icon: 'create', node: <><B>OKR created</B> {title} · {humanize(String(n.visibility ?? ''))}</> });
        else if (e.operation === 'DELETE') lines.push({ key, icon: 'edit', node: <><B>OKR deleted</B> {title}</> });
        else
          for (const f of e.changed_fields ?? [])
            lines.push({
              key: `${key}${f}`,
              icon: 'edit',
              node: f === 'parent_id' ? <><B>OKR</B> {title} re-aligned</> : <><B>{FIELD_LABELS[f] ?? humanize(f)}</B> <Diff from={fmtValue(o[f], f)} to={fmtValue(n[f], f)} /></>,
            });
        break;
      }
      case 'okr_key_results':
      case 'goal_key_results': {
        const title = String(d.title ?? '');
        const unit = d.unit ? ` ${String(d.unit)}` : '';
        if (e.operation === 'INSERT') lines.push({ key, icon: 'create', node: <><B>Key result added</B> {title} · target {fmtValue(n.target_value)}{unit}</> });
        else if (e.operation === 'DELETE') lines.push({ key, icon: 'edit', node: <><B>Key result removed</B> {title}</> });
        else if (e.changed_fields?.length === 1 && e.changed_fields[0] === 'current_value')
          lines.push({ key, icon: 'edit', node: <><B>{title}</B> <Diff from={`${fmtValue(o.current_value)}${unit}`} to={`${fmtValue(n.current_value)}${unit}`} /></> });
        else lines.push({ key, icon: 'edit', node: <><B>Key result</B> {title} {fieldList(e)}</> });
        break;
      }
      case 'okr_shares':
      case 'goal_shares':
        lines.push({ key, icon: 'manager', node: <><B>{e.operation === 'DELETE' ? 'No longer shared with' : 'Shared with'}</B> {ctx.personName(d.person_id)}</> });
        break;
      case 'bonus_goals': {
        const title = String(d.title ?? '');
        if (e.operation !== 'UPDATE') lines.push({ key, icon: e.operation === 'INSERT' ? 'create' : 'edit', node: <><B>Goal {e.operation === 'INSERT' ? 'created' : 'deleted'}</B> {title} · weight {fmtValue(d.weight, 'weight')}</> });
        else
          for (const f of e.changed_fields ?? [])
            lines.push({
              key: `${key}${f}`,
              icon: 'edit',
              node:
                f === 'forked_from' ? <><B>Goal</B> {title} is now a changed version of the shared goal</>
                : f === 'acknowledged_at' ? <><B>Goal {n.acknowledged_at ? 'acknowledged' : 'to be acknowledged again'}</B> {title}</>
                : f === 'okr_ids' || f === 'description' ? <><B>Goal</B> {title}: {f === 'okr_ids' ? 'OKRs' : 'description'} updated</>
                : <><B>{FIELD_LABELS[f] ?? humanize(f)}</B> of {title} <Diff from={fmtValue(o[f], f)} to={fmtValue(n[f], f)} /></>,
            });
        break;
      }
      case 'bonus_goal_limits':
        lines.push({ key, icon: 'edit', node: <><B>Achievement range of goals</B> <Diff from={`${o.min_percent ?? 0}–${o.max_percent ?? 100} %`} to={`${n.min_percent ?? 0}–${n.max_percent ?? 100} %`} /></> });
        break;
      case 'positions': {
        const title = String(d.title ?? '');
        if (e.operation === 'INSERT') lines.push({ key, icon: 'create', node: <><B>Position created</B> {title} · {humanize(String(n.status))}</> });
        else if (e.operation === 'DELETE') lines.push({ key, icon: 'edit', node: <><B>Position deleted</B> {title}</> });
        else
          for (const f of (e.changed_fields ?? []).filter((x) => x !== 'opened_on')) {
            const show = (v: unknown): ReactNode => {
              if (v == null || (Array.isArray(v) && v.length === 0)) return '—';
              if (f === 'org_unit_id') return ctx.unitName(v);
              if (f === 'hiring_manager_id' || f === 'filled_by_person_id') return ctx.personName(v);
              return f === 'status' ? humanize(String(v)) : fmtValue(v, f);
            };
            lines.push({
              key: `${key}${f}`,
              icon: 'edit',
              node: (
                <>
                  <B>{FIELD_LABELS[f] ?? humanize(f)}</B> {ctx.subjectId && <>of {title} </>}
                  {f === 'description' ? 'updated' : <>{show(o[f])} <span className="k-diff-arrow">→</span> {show(n[f])}</>}
                </>
              ),
            });
          }
        break;
      }
      case 'trainings':
        lines.push({ key, icon: e.operation === 'INSERT' ? 'create' : 'edit', node: <><B>Training</B> {String(d.title ?? '')} {e.operation === 'INSERT' ? 'created' : e.operation === 'DELETE' ? 'deleted' : fieldList(e)}</> });
        break;
      case 'training_assignments':
        if (e.operation === 'UPDATE') lines.push({ key, icon: 'edit', node: <><B>Training assignment</B> {ctx.trainingName(d.training_id)} · {fieldList(e)}</> });
        else lines.push({ key, icon: 'unit', node: <><B>Training {e.operation === 'INSERT' ? 'assigned' : 'withdrawn'}</B> {ctx.trainingName(d.training_id)} → {ctx.unitName(d.org_unit_id)}{d.include_subunits ? ' and units below' : ''} · due {fmtValue(d.due_on)}</> });
        break;
      case 'training_attempts':
        lines.push({ key, icon: 'edit', node: <><B>Course {e.operation === 'INSERT' && n.status === 'in_progress' ? 'started' : String(d.status ?? '')}</B> {ctx.trainingName(d.training_id)}{d.score != null && <> · {fmtValue(d.score)} %</>}</> });
        break;
      case 'impersonations':
        lines.push({ key, icon: 'edit', node: <B>{e.operation === 'INSERT' ? 'Started to view Schaffe as this person' : 'Stopped viewing Schaffe as this person'}</B> });
        break;
      default:
        lines.push({ key, icon: 'edit', node: <>{humanize(e.table_name)} {e.operation.toLowerCase()}</> });
    }
  }
  return lines;
}

const ICONS: Record<Line['icon'], ReactNode> = {
  edit: <EditOutlined />,
  unit: <ApartmentOutlined />,
  manager: <UserSwitchOutlined />,
  attr: <TagsOutlined />,
  create: <PlusCircleOutlined />,
};
const COLORS: Record<Line['icon'], string> = { edit: 'blue', unit: 'green', manager: 'purple', attr: 'gray', create: 'gray' };

function actorLabel(e: ChangeLogEntry): ReactNode {
  if (e.actor_sub === 'system:mock-seed') return 'Initial import';
  if (e.actor_email) return e.actor_email;
  if (e.actor_sub?.startsWith('service:')) return `Service ${e.actor_sub.slice(8)}`;
  return e.actor_sub ?? 'Unknown';
}

interface Props {
  /** person / unit whose history this is; empty for the global log */
  subjectId: string;
  /** global log: name the person / unit of each entry (and split transactions per subject) */
  showSubject?: boolean;
  pages: Array<{ rows: ChangeLogEntry[]; total: number }> | undefined;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  hasNextPage: boolean;
  fetchNextPage: () => void;
  isFetchingNextPage: boolean;
}

export function ChangeHistory({ subjectId, showSubject, pages, isPending, error, onRetry, hasNextPage, fetchNextPage, isFetchingNextPage }: Props) {
  const rows = pages?.flatMap((p) => p.rows) ?? [];
  const total = pages?.[0]?.total ?? 0;
  const units = useOrgUnitMap();
  const defs = useAttributeDefinitions();
  const personIds = rows
    .flatMap((r) => [r.subject_person_id, ...[r.old_data, r.new_data].flatMap((d) => [d?.manager_id, d?.person_id, d?.host_id, d?.hiring_manager_id, d?.filled_by_person_id])])
    .filter((x): x is string => typeof x === 'string');
  const names = usePeopleNames(personIds);
  const trainings = useTrainings(rows.some((r) => r.table_name.startsWith('training_')));

  if (isPending) return <CardSkeleton rows={6} />;
  if (error) return <QueryError error={error} onRetry={onRetry} compact />;
  if (rows.length === 0) return <EmptyState title="No changes recorded yet" />;

  const ctx: Ctx = {
    subjectId,
    unitName: (id) => {
      if (typeof id !== 'string') return '—';
      const u = units.map.get(id);
      return u ? <OrgUnitLink id={id}>{u.name}</OrgUnitLink> : <span className="k-muted">unknown unit</span>;
    },
    personName: (id) => {
      if (typeof id !== 'string') return '—';
      const n = names.data?.get(id);
      return <PersonLink id={id}>{n ?? '…'}</PersonLink>;
    },
    attrLabel: (key) => defs.data?.find((d) => d.key === key)?.label ?? humanize(String(key ?? '')),
    trainingName: (id) => trainings.data?.find((t) => t.id === id)?.title ?? '(deleted training)',
  };

  // group rows of one transaction (per subject in the global log, so a bulk import is not one giant entry)
  const subjectOf = (r: ChangeLogEntry) => (showSubject ? (r.subject_person_id ?? r.subject_org_unit_id ?? r.row_id) : null);
  const groups: ChangeLogEntry[][] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    // same occurred_at too: the mock seed writes years of backdated history in one transaction
    if (last && last[0]!.txid === r.txid && last[0]!.occurred_at === r.occurred_at && subjectOf(last[0]!) === subjectOf(r)) last.push(r);
    else groups.push([r]);
  }

  return (
    <div className="k-history">
      <Timeline
        items={groups.map((g) => {
          const first = g[0]!;
          const lines = describeTx(g, showSubject ? { ...ctx, subjectId: subjectOf(first) ?? '' } : ctx);
          const icon = lines[0]?.icon ?? 'edit';
          return {
            key: String(first.id),
            color: COLORS[icon],
            icon: <span className={`k-history-dot is-${icon}`}>{ICONS[icon]}</span>,
            content: (
              <div className="k-history-item">
                <div className="k-history-meta">
                  <Tooltip title={fmtDateTime(first.occurred_at)}>
                    <span className="k-tabular">{fmtDate(first.occurred_at)}</span>
                  </Tooltip>
                  <span className="k-dot-sep">·</span>
                  <span>{actorLabel(first)}</span>
                </div>
                {showSubject && (first.subject_person_id || first.subject_org_unit_id) && (
                  <div className="k-history-subject">
                    {first.subject_person_id ? ctx.personName(first.subject_person_id) : ctx.unitName(first.subject_org_unit_id)}
                  </div>
                )}
                {lines.map((l) => (
                  <div key={l.key} className="k-history-line">
                    {l.node}
                  </div>
                ))}
              </div>
            ),
          };
        })}
      />
      {hasNextPage && (
        <Button block onClick={fetchNextPage} loading={isFetchingNextPage}>
          Show older changes ({rows.length} of {total})
        </Button>
      )}
    </div>
  );
}
