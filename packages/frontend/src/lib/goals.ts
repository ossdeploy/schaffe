/** Goals & OKRs: period keys, labels and the alignment tree (docs/00_implementation_plan.md §11.6). */
import type { Goal, GoalAccess, GoalPeriod, GoalStatus, GoalVisibility } from '@schaffe/shared';
import { isoDate } from './format';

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `2026`, `Q4 2026`, `Dec 2026` */
export function periodLabel(period: GoalPeriod, start: string): string {
  const p = periodFrom(period, start);
  if (period === 'year') return p.key;
  if (period === 'quarter') return `${p.key.slice(5)} ${p.key.slice(0, 4)}`;
  return `${MONTHS[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}`;
}

export const containsPeriod = (outer: Pick<Goal, 'period_start' | 'period_end'>, inner: { start: string; end: string }) =>
  outer.period_start <= inner.start && outer.period_end >= inner.end;

export const GOAL_STATUS_META: Record<GoalStatus, { label: string; color: string }> = {
  active: { label: 'Active', color: 'blue' },
  achieved: { label: 'Achieved', color: 'green' },
  missed: { label: 'Missed', color: 'orange' },
  cancelled: { label: 'Cancelled', color: 'default' },
};

export const VISIBILITY_META: Record<GoalVisibility, { label: string; hint: string }> = {
  public: { label: 'Public', hint: 'Everyone in the company' },
  shared: { label: 'Shared', hint: 'Owner, their manager, HR and the people you share it with' },
  private: { label: 'Private', hint: 'Only the owner and the creator — not the manager, not HR' },
};

export const ACCESS_LABEL: Record<GoalAccess, string> = {
  owner: 'You own this goal',
  manager: 'You manage the owner',
  creator: 'You created this goal',
  shared: 'Shared with you',
  hr: 'Visible to HR',
  public: 'Public goal',
};

export type GoalNode = Goal & { children?: GoalNode[] };

/** Alignment tree of the given goals; goals whose parent is not in the list are roots. Sorted: units first, then by owner / title. */
export function buildGoalTree(goals: Goal[]): GoalNode[] {
  const byId = new Map<string, GoalNode>(goals.map((g) => [g.id, { ...g }]));
  const roots: GoalNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    if (parent) (parent.children ??= []).push(node);
    else roots.push(node);
  }
  const order = (a: Goal, b: Goal) =>
    a.period_start.localeCompare(b.period_start) ||
    (a.owner_kind === b.owner_kind ? 0 : a.owner_kind === 'org_unit' ? -1 : 1) ||
    a.owner_name.localeCompare(b.owner_name) ||
    a.title.localeCompare(b.title);
  const sort = (list: GoalNode[]) => {
    list.sort(order);
    for (const n of list) if (n.children) sort(n.children);
  };
  sort(roots);
  return roots;
}
