import { ORG_UNIT_KINDS, type OrgUnit } from '@schaffe/shared';
import { fmtDate, isoDate } from './format';
import { tr } from './i18n.ts';

/** Removed units stay in the data for history. */
export const hasEnded = (u: OrgUnit) => u.valid_to !== null && u.valid_to < isoDate();

/** Planned start or end (HR only sees these), or null. */
export function plannedChange(u: OrgUnit): string | null {
  if (u.valid_from > isoDate()) return tr('Planned from {valid_from}', { valid_from: fmtDate(u.valid_from) });
  return u.valid_to !== null && !hasEnded(u) ? tr('Ends after {valid_to}', { valid_to: fmtDate(u.valid_to) }) : null;
}

export interface OrgTreeNode {
  unit: OrgUnit;
  children: OrgTreeNode[];
}

const rank = new Map(ORG_UNIT_KINDS.map((k, i) => [k, i]));

/** Tree by primary edges (`primary_parent_id`); siblings ordered by kind, then name. */
export function buildPrimaryTree(units: OrgUnit[]): OrgTreeNode[] {
  const nodes = new Map(units.map((u) => [u.id, { unit: u, children: [] as OrgTreeNode[] }]));
  const roots: OrgTreeNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.unit.primary_parent_id ? nodes.get(n.unit.primary_parent_id) : undefined;
    (parent ? parent.children : roots).push(n);
  }
  const sort = (list: OrgTreeNode[]) => {
    list.sort((a, b) => rank.get(a.unit.kind)! - rank.get(b.unit.kind)! || a.unit.name.localeCompare(b.unit.name));
    list.forEach((c) => sort(c.children));
  };
  sort(roots);
  return roots;
}
