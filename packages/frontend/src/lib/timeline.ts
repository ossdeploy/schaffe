/** Timeline of a person: periods (spans) and changes (events) from the dated records of the directory. */
import type { Membership, Person, PersonAttribute, ReportingLine } from '@schaffe/shared';
import { tr } from './i18n.ts';

export type SpanLane = 'leave' | 'absence' | 'capacity' | 'unit' | 'manager';
export type TimelineKind = 'start' | 'end' | 'retirement' | SpanLane;

export interface TimelineSpan {
  lane: SpanLane;
  label: string;
  from: string;
  /** last day; null = open */
  to: string | null;
  /** org unit or manager */
  id?: string;
}

export interface TimelineEvent {
  key: string;
  date: string;
  kind: TimelineKind;
  detail: string;
}

export interface Timeline {
  spans: TimelineSpan[];
  events: TimelineEvent[];
  /** first and last day of the axis */
  from: string;
  to: string;
  /** planned so far ahead that it would squeeze everything else: drawn at the right edge, not to scale */
  retirementOffScale: boolean;
}

const DAY = 86_400_000;
const ms = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date: string, n: number) => new Date(ms(date) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);

/** Oldest first; a record that only continues the previous one is joined with it. */
function join(spans: TimelineSpan[]): TimelineSpan[] {
  const out: TimelineSpan[] = [];
  for (const s of [...spans].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1);
    if (last && last.label === s.label && last.id === s.id && (last.to === null || s.from <= addDays(last.to, 1))) {
      last.to = last.to === null || s.to === null ? null : last.to > s.to ? last.to : s.to;
    } else out.push({ ...s });
  }
  return out;
}

export function buildTimeline(
  person: Pick<Person, 'start_date' | 'end_date' | 'end_reason'>,
  attributes: Pick<PersonAttribute, 'attribute_key' | 'value' | 'valid_from' | 'valid_to' | 'is_current'>[],
  memberships: Pick<Membership, 'is_primary' | 'org_unit_id' | 'org_unit_name' | 'valid_from' | 'valid_to'>[],
  managers: Pick<ReportingLine, 'line_type' | 'manager_id' | 'manager_name' | 'valid_from' | 'valid_to'>[],
  today: string,
): Timeline {
  const { start_date: start, end_date: end } = person;
  const period = (r: { valid_from: string; valid_to: string | null }) => ({ from: r.valid_from, to: r.valid_to });
  const lanes: Record<SpanLane, TimelineSpan[]> = {
    leave: join(attributes.filter((a) => a.attribute_key === 'parental_leave' && a.value === true).map((a) => ({ lane: 'leave', label: tr('Parental leave'), ...period(a) }))),
    absence: join(attributes.filter((a) => a.attribute_key === 'out_of_office' && a.value === true).map((a) => ({ lane: 'absence', label: tr('Out of office'), ...period(a) }))),
    capacity: join(
      attributes
        .filter((a) => a.attribute_key === 'employment_level')
        .map((a) => ({ lane: 'capacity', label: `${Number(a.value)} %`, ...period(a) })),
    ),
    unit: join(memberships.filter((m) => m.is_primary).map((m) => ({ lane: 'unit', label: m.org_unit_name, id: m.org_unit_id, ...period(m) }))),
    manager: join(managers.filter((m) => m.line_type === 'solid').map((m) => ({ lane: 'manager', label: m.manager_name, id: m.manager_id, ...period(m) }))),
  };
  const spans = Object.values(lanes).flat();

  const events: TimelineEvent[] = [];
  const add = (kind: TimelineKind, date: string, detail: string) => events.push({ key: `${kind}-${date}`, date, kind, detail });
  const atStart = (lane: SpanLane) => lanes[lane].find((s) => s.from <= start)?.label;
  add('start', start, [atStart('unit'), atStart('manager') && tr('reports to {x}', { x: atStart('manager') }), atStart('capacity')].filter(Boolean).join(' · '));
  for (const s of [...lanes.leave, ...lanes.absence]) add(s.lane, s.from, s.to ? tr('until {to}', { to: s.to }) : tr('end open'));
  for (const lane of ['capacity', 'unit', 'manager'] as const) {
    lanes[lane].forEach((s, i) => {
      const before = lanes[lane][i - 1];
      if (before) add(lane, s.from, `${before.label} → ${s.label}`);
      else if (s.from > start) add(lane, s.from, s.label);
    });
  }
  if (end) add('end', end, person.end_reason ?? '');
  const retirement = attributes.find((a) => a.attribute_key === 'retirement_date' && a.is_current)?.value;
  if (typeof retirement === 'string') add('retirement', retirement, '');
  const order: TimelineKind[] = ['start', 'unit', 'manager', 'capacity', 'leave', 'absence', 'end', 'retirement'];
  events.sort((a, b) => a.date.localeCompare(b.date) || order.indexOf(a.kind) - order.indexOf(b.kind));

  const dates = [...events.filter((e) => e.kind !== 'retirement').map((e) => e.date), ...spans.flatMap((s) => (s.to ? [s.from, s.to] : [s.from]))];
  if (!end || end > today) dates.push(today);
  dates.sort();
  const from = dates[0]!;
  const last = dates.at(-1)!;
  const length = Math.max(daysBetween(from, last), 90);
  const retirementOffScale = typeof retirement === 'string' && daysBetween(last, retirement) > length / 2;
  const until = typeof retirement === 'string' && !retirementOffScale && retirement > last ? retirement : last;
  return { spans, events, from, to: addDays(until, Math.ceil(length * (retirementOffScale ? 0.2 : 0.06))), retirementOffScale };
}

/** First days of months for the axis, at most ten. */
export function axisTicks(from: string, to: string): { date: string; label: string }[] {
  const month = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  const [a, b] = [month(from) + 1, month(to)];
  const step = [1, 3, 6, 12, 24, 60, 120].find((s) => (b - a) / s < 10) ?? 240;
  const out = [];
  for (let m = Math.ceil(a / step) * step; m <= b; m += step) {
    const date = `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
    out.push({ date, label: step < 12 ? date.slice(0, 7) : date.slice(0, 4) });
  }
  return out;
}

/** Side and distance from the line (0 = next to it) for annotations that extend `width` to the right of their `x`. `xs` ascending. */
export function placeAnnotations(xs: number[], width: number): { side: 'top' | 'bottom'; level: number }[] {
  // leftmost annotation per side and level so far; working from right to left keeps the stems clear of the texts
  const taken = { top: [] as number[], bottom: [] as number[] };
  let side: 'top' | 'bottom' = 'bottom';
  const levelOn = (s: 'top' | 'bottom', x: number) => taken[s].findLastIndex((left) => x + width > left) + 1;
  return xs
    .toReversed()
    .map((x) => {
      const other = side === 'top' ? 'bottom' : 'top';
      if (levelOn(other, x) <= levelOn(side, x)) side = other;
      const level = levelOn(side, x);
      taken[side][level] = x;
      return { side, level };
    })
    .toReversed();
}
