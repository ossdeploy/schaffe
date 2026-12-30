/** Org unit page: open positions of the unit and the units below; rendered only if there are any. */
import { Link } from '@tanstack/react-router';
import { Card } from 'antd';
import { usePositions } from '@/api/positions';
import { tr } from '@/lib/i18n';

export function UnitPositionsCard({ unitIds }: { unitIds: string[] }) {
  const open = (usePositions().data ?? []).filter((p) => p.status === 'open' && unitIds.includes(p.org_unit_id));
  if (!open.length) return null;
  return (
    <Card className="k-card" title={tr('Open positions · {count}', { count: open.length })}>
      <div className="k-rows">
        {open.map((p) => (
          <div key={p.id} className="k-row-item">
            <Link to="/positions/$positionId" params={{ positionId: p.id }} className="k-link">
              {p.title}
            </Link>
            <span className="k-muted">{[p.org_unit_name, p.location].filter(Boolean).join(' · ')}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
