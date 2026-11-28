import type { OrgUnitKind, PersonStatus, WorkerType } from '@kollege/shared';

/** Deterministic avatar background colours (calm, readable with white text). */
const AVATAR_COLORS = [
  '#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#7c3aed',
  '#db2777', '#2563eb', '#0d9488', '#65a30d', '#c2410c', '#9333ea',
];

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const avatarColor = (seed: string) => AVATAR_COLORS[hashString(seed) % AVATAR_COLORS.length]!;

/** Org unit kind palette — shared by tags, the DAG chart and its legend. */
export const KIND_META: Record<OrgUnitKind, { label: string; color: string; tag: string }> = {
  company: { label: 'Company', color: '#4f46e5', tag: 'purple' },
  division: { label: 'Division', color: '#2563eb', tag: 'blue' },
  department: { label: 'Department', color: '#0891b2', tag: 'cyan' },
  team: { label: 'Team', color: '#10b981', tag: 'green' },
  chapter: { label: 'Chapter', color: '#f59e0b', tag: 'gold' },
  guild: { label: 'Guild', color: '#ec4899', tag: 'magenta' },
  project: { label: 'Project', color: '#f97316', tag: 'orange' },
};

export const STATUS_META: Record<PersonStatus, { label: string; color: string }> = {
  preboarding: { label: 'Preboarding', color: 'blue' },
  active: { label: 'Active', color: 'green' },
  leaving: { label: 'Leaving', color: 'orange' },
  left: { label: 'Left', color: 'default' },
};

export const WORKER_TYPE_META: Record<WorkerType, { label: string; color: string }> = {
  employee: { label: 'Employee', color: 'default' },
  contractor: { label: 'Contractor', color: 'purple' },
  intern: { label: 'Intern', color: 'cyan' },
  working_student: { label: 'Working student', color: 'geekblue' },
};

/** Chart series colours. */
export const CHART = {
  employees: '#6366f1',
  contractors: '#a78bfa',
  joiners: '#10b981',
  leavers: '#f43f5e',
  headcount: '#4f46e5',
};
