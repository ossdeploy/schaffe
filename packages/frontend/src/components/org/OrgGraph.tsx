import { useNavigate } from '@tanstack/react-router';
import { useMemo } from 'react';
import { ORG_UNIT_KINDS, type OrgUnit, type OrgUnitEdge, type OrgUnitKind } from '@schaffe/shared';
import { LayeredGraph, type GraphEdge, type GraphNode } from '@/components/charts/LayeredGraph';
import { KIND_META } from '@/lib/colors';
import { fmtNumber } from '@/lib/format';
import { plannedChange } from '@/lib/org-tree';
import { tr } from '@/lib/i18n';

const KIND_RANK = new Map<OrgUnitKind, number>(ORG_UNIT_KINDS.map((k, i) => [k, i]));

export const nodeSizeForHeadcount = (hc: number) => Math.round(Math.max(24, Math.min(54, 18 + Math.sqrt(Math.max(0, hc)) * 1.9)));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Props {
  units: OrgUnit[];
  edges: Pick<OrgUnitEdge, 'parent_id' | 'child_id' | 'edge_type'>[];
  hiddenKinds?: ReadonlySet<OrgUnitKind>;
  highlight?: string;
  /** unit to emphasise (e.g. the root of a sub-graph) */
  focusId?: string;
  minHeight?: number;
}

/**
 * Org unit DAG. Hidden kinds are removed; children whose primary parent is hidden are re-attached
 * to the nearest visible primary ancestor so the tree stays connected.
 */
export function OrgGraph({ units, edges, hiddenKinds, highlight, focusId, minHeight }: Props) {
  const navigate = useNavigate();

  const { nodes, links } = useMemo(() => {
    const byId = new Map(units.map((u) => [u.id, u]));
    const visible = (id: string) => {
      const u = byId.get(id);
      return Boolean(u && !hiddenKinds?.has(u.kind));
    };
    const primaryParent = new Map<string, string>();
    for (const e of edges) if (e.edge_type === 'primary') primaryParent.set(e.child_id, e.parent_id);
    const visibleAncestor = (id: string): string | undefined => {
      let p = primaryParent.get(id);
      const guard = new Set<string>();
      while (p && !visible(p) && !guard.has(p)) {
        guard.add(p);
        p = primaryParent.get(p);
      }
      return p && visible(p) ? p : undefined;
    };

    const term = highlight?.trim().toLowerCase();
    const matches = (u: OrgUnit) => !term || u.name.toLowerCase().includes(term) || u.code.toLowerCase().includes(term);

    const nodes: GraphNode[] = units
      .filter((u) => visible(u.id))
      .map((u) => {
        const meta = KIND_META[u.kind];
        const match = matches(u);
        const planned = plannedChange(u);
        return {
          id: u.id,
          label: planned ? `${u.name} (${planned.toLowerCase()})` : u.name,
          color: meta.color,
          size: nodeSizeForHeadcount(u.total_headcount),
          count: u.total_headcount,
          sortKey: `${KIND_RANK.get(u.kind)}-${u.name}`,
          faded: Boolean(term) && !match,
          bold: Boolean(term) && match,
          ring: u.id === focusId,
          tooltip: `<div style="min-width:180px"><div style="font-weight:600">${esc(u.name)}</div>
            <div style="opacity:.7;font-size:11px;margin-bottom:6px">${esc(u.code)} · ${meta.label}</div>
            <div style="display:flex;justify-content:space-between;gap:16px"><span>${tr('Headcount (incl. sub-units)')}</span><b>${fmtNumber(u.total_headcount)}</b></div>
            <div style="display:flex;justify-content:space-between;gap:16px"><span>${tr('Direct members')}</span><b>${fmtNumber(u.member_count)}</b></div>
            ${u.lead_name ? `<div style="display:flex;justify-content:space-between;gap:16px"><span>${tr('Lead')}</span><b>${esc(u.lead_name)}</b></div>` : ''}
            ${u.parent_ids.length > 1 ? `<div style="opacity:.7;margin-top:4px">${tr('{count} parents (matrix)', { count: u.parent_ids.length })}</div>` : ''}</div>`,
        };
      });

    const links: GraphEdge[] = [];
    const seen = new Set<string>();
    const add = (source: string, target: string, primary: boolean) => {
      const k = `${source}>${target}`;
      if (seen.has(k) || source === target) return;
      seen.add(k);
      links.push({ source, target, primary });
    };
    for (const u of units) {
      if (!visible(u.id)) continue;
      const pp = primaryParent.get(u.id);
      if (pp) {
        const anc = visible(pp) ? pp : visibleAncestor(u.id);
        if (anc) add(anc, u.id, true);
      }
    }
    for (const e of edges) {
      if (e.edge_type !== 'secondary' || !visible(e.parent_id) || !visible(e.child_id)) continue;
      add(e.parent_id, e.child_id, false);
    }
    return { nodes, links };
  }, [units, edges, hiddenKinds, highlight, focusId]);

  return (
    <LayeredGraph
      nodes={nodes}
      edges={links}
      minHeight={minHeight}
      ariaLabel={tr('Org unit graph')}
      onNodeClick={(id) => void navigate({ to: '/org-units/$orgUnitId', params: { orgUnitId: id } })}
    />
  );
}

export function GraphLegend({
  kinds,
  hidden,
  onToggle,
}: {
  kinds: readonly OrgUnitKind[];
  hidden?: ReadonlySet<OrgUnitKind>;
  onToggle?: (k: OrgUnitKind) => void;
}) {
  return (
    <div className="k-legend">
      {kinds.map((k) => {
        const off = hidden?.has(k);
        return (
          <button
            key={k}
            type="button"
            className={`k-legend-item${off ? ' is-off' : ''}${onToggle ? ' is-toggle' : ''}`}
            onClick={onToggle ? () => onToggle(k) : undefined}
            aria-pressed={onToggle ? !off : undefined}
            disabled={!onToggle}
          >
            <span className="k-legend-dot" style={{ background: KIND_META[k].color }} />
            {KIND_META[k].label}
          </button>
        );
      })}
      <span className="k-legend-sep" />
      <span className="k-legend-item">
        <span className="k-legend-line" />{' '}{tr('Primary parent')}
      </span>
      <span className="k-legend-item">
        <span className="k-legend-line is-dashed" />{' '}{tr('Secondary (matrix)')}
      </span>
      <span className="k-legend-item k-muted">{tr('Number in the dot = people, incl. sub-units')}</span>
    </div>
  );
}
