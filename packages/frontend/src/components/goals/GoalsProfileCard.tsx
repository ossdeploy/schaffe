/** Profile card — the person's goals whose period contains today; rendered only if RLS lets the viewer see any. */
import { AimOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Card } from 'antd';
import { usePersonGoals } from '@/api/goals';
import { periodLabel } from '@/lib/goals';
import { GoalProgress, VisibilityIcon } from './GoalBits';

export function GoalsProfileCard({ personId }: { personId: string }) {
  const goals = usePersonGoals(personId);
  if (!goals.data?.length) return null;
  return (
    <Card
      className="k-card"
      title={
        <span>
          <AimOutlined style={{ marginRight: 8, color: 'var(--k-primary)' }} />
          Goals
        </span>
      }
    >
      <div className="k-goal-list">
        {goals.data.map((g) => (
          <div key={g.id} className="k-goal-list-item">
            <span className="k-goal-title">
              <VisibilityIcon visibility={g.visibility} />
              <Link to="/goals/$goalId" params={{ goalId: g.id }} className="k-link">
                {g.title}
              </Link>
              <span className="k-muted">{periodLabel(g.period, g.period_start)}</span>
            </span>
            <GoalProgress progress={g.progress} status={g.status} width={120} />
          </div>
        ))}
      </div>
    </Card>
  );
}
