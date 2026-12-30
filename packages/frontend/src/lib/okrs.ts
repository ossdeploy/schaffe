/** OKRs (`okrs` in the API) and bonus okrs: period keys, labels and the alignment tree (docs/00_implementation_plan.md §11.6). */
import type { Okr, OkrAccess, GoalPeriod, OkrStatus, OkrVisibility, OkrConfidence } from '@schaffe/shared';
import { isoDate } from './format';
import { tr } from './i18n.ts';

/** A period as it appears in the URL: `2026` (year), `2026-Q4` (quarter), `2026-12` (month). */
export interface PeriodRef {
  period: GoalPeriod;
  /** first day */
  start: string;
  /** last day */
  end: string;
  key: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

export function periodFrom(period: GoalPeriod, start: string): PeriodRef {
  const y = Number(start.slice(0, 4));
  const m = Number(start.slice(5, 7));
  if (period === 'year') return { period, start: `${y}-01-01`, end: `${y}-12-31`, key: String(y) };
  if (period === 'quarter') {
    const q = Math.floor((m - 1) / 3);
    return { period, start: `${y}-${pad(q * 3 + 1)}-01`, end: lastDay(y, q * 3 + 3), key: `${y}-Q${q + 1}` };
  }
  return { period, start: `${y}-${pad(m)}-01`, end: lastDay(y, m), key: `${y}-${pad(m)}` };
}

/** Parses a URL period key; null if invalid. */
export function parsePeriodKey(key: string | undefined): PeriodRef | null {
  if (!key) return null;
  let m = /^(\d{4})$/.exec(key);
  if (m) return periodFrom('year', `${m[1]}-01-01`);
  m = /^(\d{4})-Q([1-4])$/.exec(key);
  if (m) return periodFrom('quarter', `${m[1]}-${pad((Number(m[2]) - 1) * 3 + 1)}-01`);
  m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  if (m) return periodFrom('month', `${m[1]}-${m[2]}-01`);
  return null;
}

export const currentPeriod = (period: GoalPeriod = 'quarter') => periodFrom(period, isoDate());

/** The previous / next period of the same kind. */
export function shiftPeriod(p: PeriodRef, by: number): PeriodRef {
  const months = (p.period === 'year' ? 12 : p.period === 'quarter' ? 3 : 1) * by;
  const d = new Date(`${p.start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return periodFrom(p.period, d.toISOString().slice(0, 10));
}

const MONTHS = [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')];
/** `2026`, `Q4 2026`, `Dec 2026` */
export function periodLabel(period: GoalPeriod, start: string): string {
  const p = periodFrom(period, start);
  if (period === 'year') return p.key;
  if (period === 'quarter') return `${p.key.slice(5)} ${p.key.slice(0, 4)}`;
  return `${MONTHS[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}`;
}

export const containsPeriod = (outer: Pick<Okr, 'period_start' | 'period_end'>, inner: { start: string; end: string }) =>
  outer.period_start <= inner.start && outer.period_end >= inner.end;

export const OKR_STATUS_META: Record<OkrStatus, { label: string; color: string }> = {
  active: { label: tr('Active'), color: 'blue' },
  achieved: { label: tr('Achieved'), color: 'green' },
  missed: { label: tr('Missed'), color: 'orange' },
  cancelled: { label: tr('Cancelled'), color: 'default' },
};

export const VISIBILITY_META: Record<OkrVisibility, { label: string; hint: string }> = {
  public: { label: tr('Public'), hint: tr('Everyone in the company') },
  shared: { label: tr('Shared'), hint: tr('Owner, their manager, HR and the people you share it with') },
  private: { label: tr('Private'), hint: tr('Only the owner and the creator — not the manager, not HR') },
};

export const ACCESS_LABEL: Record<OkrAccess, string> = {
  owner: tr('You own this OKR'),
  manager: tr('You manage the owner'),
  creator: tr('You created this OKR'),
  shared: tr('Shared with you'),
  hr: tr('Visible to HR'),
  public: tr('Public OKR'),
};

export const CONFIDENCE_META: Record<OkrConfidence, { label: string; color: string }> = {
  on_track: { label: tr('On track'), color: 'green' },
  at_risk: { label: tr('At risk'), color: 'gold' },
  off_track: { label: tr('Off track'), color: 'red' },
};

/** The OKRs that match, plus everything aligned to one of them at any depth. */
export function withAligned(okrs: Okr[], match: (g: Okr) => boolean): Okr[] {
  const byId = new Map(okrs.map((g) => [g.id, g]));
  const under = (g: Okr): boolean => {
    if (match(g)) return true;
    const parent = g.parent_id ? byId.get(g.parent_id) : undefined;
    return parent ? under(parent) : false; // the database rules out cycles
  };
  return okrs.filter(under);
}

export type OkrNode = Okr & { children?: OkrNode[] };

/** Alignment tree of the given okrs; okrs whose parent is not in the list are roots. Sorted: units first, then by owner / title. */
export function buildOkrTree(okrs: Okr[]): OkrNode[] {
  const byId = new Map<string, OkrNode>(okrs.map((g) => [g.id, { ...g }]));
  const roots: OkrNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    if (parent) (parent.children ??= []).push(node);
    else roots.push(node);
  }
  const order = (a: Okr, b: Okr) =>
    a.period_start.localeCompare(b.period_start) ||
    (a.owner_kind === b.owner_kind ? 0 : a.owner_kind === 'org_unit' ? -1 : 1) ||
    a.owner_name.localeCompare(b.owner_name) ||
    a.title.localeCompare(b.title);
  const sort = (list: OkrNode[]) => {
    list.sort(order);
    for (const n of list) if (n.children) sort(n.children);
  };
  sort(roots);
  return roots;
}
