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

export const CADENCE_META: Record<GrowthCadence, { label: string; short: string; months: number }> = {
  monthly: { label: 'Monthly', short: 'Monthly', months: 1 },
  bimonthly: { label: 'Every 2 months', short: 'Bi-monthly', months: 2 },
  quarterly: { label: 'Quarterly', short: 'Quarterly', months: 3 },
  semiannual: { label: 'Every 6 months', short: 'Semi-annual', months: 6 },
  annual: { label: 'Annual', short: 'Annual', months: 12 },
};
export const CADENCE_OPTIONS = (Object.keys(CADENCE_META) as GrowthCadence[]).map((c) => ({ value: c, label: CADENCE_META[c].label }));

export const TALK_STATUS_META: Record<GrowthTalkStatus, { label: string; color: string }> = {
  scheduled: { label: 'Scheduled', color: 'blue' },
  completed: { label: 'Completed', color: 'green' },
  cancelled: { label: 'Cancelled', color: 'default' },
  missed: { label: 'Missed', color: 'orange' },
};

export const ITEM_STATUS_META: Record<GrowthActionItemStatus, { label: string; color: string }> = {
  open: { label: 'Open', color: 'blue' },
  done: { label: 'Done', color: 'green' },
  dropped: { label: 'Dropped', color: 'default' },
};

export const RELATION_LABEL: Record<GrowthTalkRelation, string> = {
  person: 'Your talk',
  host: 'You host',
  manager: 'Your report',
  hr: 'HR access',
};

export const MOODS = [
  { value: 1, label: 'Drained', color: '#ef4444' },
  { value: 2, label: 'Low', color: '#f97316' },
  { value: 3, label: 'Okay', color: '#eab308' },
  { value: 4, label: 'Good', color: '#22c55e' },
  { value: 5, label: 'Great', color: '#10b981' },
] as const;
export const moodMeta = (v: number | null | undefined) => MOODS.find((m) => m.value === v);

/** Chart colours for talk outcomes per theme (validated for CVD separation; cancelled is deliberately neutral). */
export const GROWTH_CHART = {
  light: { completed: '#059669', missed: '#f59e0b', cancelled: '#a1a1aa', scheduled: '#6366f1', mood: '#db2777', overdue: '#e11d48', none: '#d4d4d8' },
  dark: { completed: '#10b981', missed: '#d97706', cancelled: '#71717a', scheduled: '#818cf8', mood: '#f472b6', overdue: '#fb7185', none: '#3f3f46' },
};

export const FIELD_LABEL: Record<GrowthTalkTextField, string> = {
  person_prep: 'prep',
  host_prep: 'prep',
  shared_notes: 'Shared notes',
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
export const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);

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
  if (n === 0) return `today ${fmtTime(ts)}`;
  if (n === 1) return `tomorrow ${fmtTime(ts)}`;
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** Countdown parts for the upcoming card. */
export function countdown(ts: string, now = Date.now()): { value: string; unit: string; past: boolean } {
  const ms = new Date(ts).getTime() - now;
  const past = ms < 0;
  const abs = Math.abs(ms);
  const h = abs / 3_600_000;
  if (h < 1) return { value: String(Math.max(1, Math.round(abs / 60_000))), unit: 'min', past };
  if (h < 24) return { value: String(Math.round(h)), unit: Math.round(h) === 1 ? 'hour' : 'hours', past };
  const d = Math.abs(dayDiff(ts));
  return { value: String(d), unit: d === 1 ? 'day' : 'days', past };
}

/** Viewer's time zone abbreviation, e.g. "CET". */
export function tzLabel(): string {
  try {
    const part = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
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
