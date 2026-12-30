/** Profile card — the person's OKRs whose period contains today; rendered only if RLS lets the viewer see any. */
import { AimOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Card } from 'antd';
import { usePersonOkrs } from '@/api/okrs';
import { periodLabel } from '@/lib/okrs';
import { OkrProgress, VisibilityIcon } from './OkrBits';
import { tr } from '@/lib/i18n';

export function OkrsProfileCard({ personId }: { personId: string }) {
  const okrs = usePersonOkrs(personId);
  if (!okrs.data?.length) return null;
  return (
    <Card
      className="k-card"
      title={
        <span>
          <AimOutlined style={{ marginRight: 8, color: 'var(--k-primary)' }} />
          {tr('OKRs')}
        </span>
      }
    >
      <div className="k-goal-list">
        {okrs.data.map((g) => (
          <div key={g.id} className="k-goal-list-item">
            <span className="k-goal-title">
              <VisibilityIcon visibility={g.visibility} />
              <Link to="/okrs/$okrId" params={{ okrId: g.id }} className="k-link">
                {g.title}
              </Link>
              <span className="k-muted">{periodLabel(g.period, g.period_start)}</span>
            </span>
            <OkrProgress progress={g.progress} status={g.status} width={120} />
          </div>
        ))}
      </div>
    </Card>
  );
}
