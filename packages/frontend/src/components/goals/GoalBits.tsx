import { ApartmentOutlined, GlobalOutlined, LockOutlined, TeamOutlined } from '@ant-design/icons';
import { Progress, Tag, Tooltip } from 'antd';
import type { Goal, GoalStatus, GoalVisibility } from '@schaffe/shared';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { GOAL_STATUS_META, VISIBILITY_META } from '@/lib/goals';

const tagStyle = { marginInlineEnd: 0 };

export function GoalStatusTag({ status }: { status: GoalStatus }) {
  const meta = GOAL_STATUS_META[status];
  return (
    <Tag color={meta.color} variant="filled" style={tagStyle}>
      {meta.label}
    </Tag>
  );
}

const VISIBILITY_ICON: Record<GoalVisibility, React.ReactNode> = {
  public: <GlobalOutlined />,
  shared: <TeamOutlined />,
  private: <LockOutlined />,
};

export function VisibilityIcon({ visibility }: { visibility: GoalVisibility }) {
  const meta = VISIBILITY_META[visibility];
  return (
    <Tooltip title={`${meta.label}: ${meta.hint}`}>
      <span className={`k-goal-vis is-${visibility}`} aria-label={meta.label}>
        {VISIBILITY_ICON[visibility]}
      </span>
    </Tooltip>
  );
}

export function VisibilityTag({ visibility }: { visibility: GoalVisibility }) {
  const meta = VISIBILITY_META[visibility];
  return (
    <Tooltip title={meta.hint}>
      <Tag variant="filled" icon={VISIBILITY_ICON[visibility]} style={tagStyle}>
        {meta.label}
      </Tag>
    </Tooltip>
  );
}

/** progress 0..1 (null = no key results) */
export function GoalProgress({ progress, status, width = 140 }: { progress: number | null; status?: GoalStatus; width?: number }) {
  if (progress == null) return <span className="k-muted">No key results</span>;
  const pct = Math.round(progress * 100);
  const color = status === 'achieved' ? 'var(--k-success, #16a34a)' : status === 'missed' ? '#ea580c' : status === 'cancelled' ? '#a3a3a3' : undefined;
  return (
    <Progress percent={pct} size="small" strokeColor={color} style={{ width, margin: 0 }} format={(p) => <span className="k-tabular">{p} %</span>} />
  );
}

export function GoalOwner({ goal }: { goal: Pick<Goal, 'owner_person_id' | 'owner_org_unit_id' | 'owner_name'> }) {
  if (goal.owner_person_id)
    return (
      <span className="k-inline-gap">
        <PersonAvatar name={goal.owner_name} size={20} />
        <PersonLink id={goal.owner_person_id}>{goal.owner_name}</PersonLink>
      </span>
    );
  return (
    <span className="k-inline-gap">
      <ApartmentOutlined className="k-muted" />
      <OrgUnitLink id={goal.owner_org_unit_id!}>{goal.owner_name}</OrgUnitLink>
    </span>
  );
}
