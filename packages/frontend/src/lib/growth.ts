/** Growth talk labels, colours and permission helpers (UI side of docs §10.2 — the DB enforces, the UI explains). */
import type {
  GrowthActionItemStatus,
  GrowthCadence,
  GrowthSectionOwner,
  GrowthTalk,
  GrowthTalkRelation,
  GrowthTalkStatus,
  GrowthTalkTextField,
  OrgUnit,
} from '@schaffe/shared';
import { isoDate } from './format';
import { lang, tr } from './i18n.ts';

export const CADENCE_META: Record<GrowthCadence, { label: string; short: string; months: number }> = {
  monthly: { label: tr('Monthly'), short: tr('Monthly'), months: 1 },
  bimonthly: { label: tr('Every 2 months'), short: tr('Bi-monthly'), months: 2 },
  quarterly: { label: tr('Quarterly'), short: tr('Quarterly'), months: 3 },
  semiannual: { label: tr('Every 6 months'), short: tr('Semi-annual'), months: 6 },
  annual: { label: tr('Annual'), short: tr('Annual'), months: 12 },
};
export const CADENCE_OPTIONS = (Object.keys(CADENCE_META) as GrowthCadence[]).map((c) => ({ value: c, label: CADENCE_META[c].label }));

export const TALK_STATUS_META: Record<GrowthTalkStatus, { label: string; color: string }> = {
  scheduled: { label: tr('Scheduled'), color: 'blue' },
  completed: { label: tr('Completed'), color: 'green' },
  cancelled: { label: tr('Cancelled'), color: 'default' },
  missed: { label: tr('Missed'), color: 'orange' },
};

export const ITEM_STATUS_META: Record<GrowthActionItemStatus, { label: string; color: string }> = {
  open: { label: tr('Open'), color: 'blue' },
  done: { label: tr('Done'), color: 'green' },
  dropped: { label: tr('Dropped'), color: 'default' },
};

/** Chart colours for talk outcomes per theme (validated for CVD separation; cancelled is deliberately neutral). */
export const GROWTH_CHART = {
  light: { completed: '#059669', missed: '#f59e0b', cancelled: '#a1a1aa', scheduled: '#6366f1', overdue: '#e11d48', none: '#d4d4d8' },
  dark: { completed: '#10b981', missed: '#d97706', cancelled: '#71717a', scheduled: '#818cf8', overdue: '#fb7185', none: '#3f3f46' },
};

export const FIELD_LABEL: Record<GrowthTalkTextField, string> = {
  person_prep: tr('prep'),
  host_prep: tr('prep'),
  shared_notes: tr('Shared notes'),
};

export const SECTION_OWNER_FIELD: Record<GrowthSectionOwner, GrowthTalkTextField> = {
  person: 'person_prep',
  host: 'host_prep',
  shared: 'shared_notes',
};

/** Content columns the caller may write (mirrors the DB column check; manager/HR = metadata only). */
export function canWriteField(relation: GrowthTalkRelation, field: GrowthTalkTextField): boolean {
  if (field === 'shared_notes') return relation === 'person' || relation === 'host';
  if (field === 'person_prep') return relation === 'person';
  return relation === 'host';
}

/** Content is edited while the talk is scheduled; afterwards it is the record of the conversation. */
export const isContentOpen = (t: Pick<GrowthTalk, 'status'>) => t.status === 'scheduled';

export const canManageMeta = (relation: GrowthTalkRelation) => relation !== 'person';

/** Action items: host → any item of the talk (owner person or host); person → own items only. */
export const canEditItem = (relation: GrowthTalkRelation, ownerId: string, me: string | null | undefined) =>
  relation === 'host' || (relation === 'person' && ownerId === me);

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : lang === 'de' ? `${name}s` : `${name}’s`);

/** Days from today (local) to a timestamp's local date; negative = past. */
export function dayDiff(ts: string): number {
  const t = new Date(isoDate() + 'T00:00:00');
  const d = new Date(isoDate(new Date(ts)) + 'T00:00:00');
  return Math.round((d.getTime() - t.getTime()) / 86_400_000);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const fmtTime = (ts: string) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "today 15:00", "tomorrow 10:00", "in 5 days", "12 days ago" */
export function relativeTalk(ts: string): string {
  const n = dayDiff(ts);
  if (n === 0) return tr('today {ts}', { ts: fmtTime(ts) });
  if (n === 1) return tr('tomorrow {ts}', { ts: fmtTime(ts) });
  if (n === -1) return tr('yesterday');
  return n > 0 ? tr('in {n} days', { n }) : tr('{x} days ago', { x: -n });
}

/** Viewer's time zone abbreviation, e.g. "CET". */
export function tzLabel(): string {
  try {
    const part = new Intl.DateTimeFormat(lang === 'de' ? 'de' : 'en-GB', { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return part?.value ?? '';
  } catch {
    return '';
  }
}

/** Primary-parent walk: the unit's division (or the unit itself if none). */
export function divisionOf(unitId: string | null, map: Map<string, OrgUnit>): OrgUnit | null {
  let u = unitId ? map.get(unitId) : undefined;
  let guard = 0;
  while (u && u.kind !== 'division' && u.primary_parent_id && guard++ < 20) u = map.get(u.primary_parent_id);
  return u && u.kind === 'division' ? u : null;
}

/** `YYYY-MM-DD` + `HH:mm` (local) → ISO timestamp. */
export const localToIso = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString();
