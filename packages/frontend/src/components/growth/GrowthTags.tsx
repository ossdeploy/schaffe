import { ClockCircleOutlined, SyncOutlined, WarningFilled } from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';
import type { GrowthCadence, GrowthTalkStatus } from '@kollege/shared';
import { CADENCE_META, moodMeta, TALK_STATUS_META } from '@/lib/growth';

const tagStyle = { marginInlineEnd: 0 };

export function TalkStatusTag({ status, overdue }: { status: GrowthTalkStatus; overdue?: boolean }) {
  if (status === 'scheduled' && overdue)
    return (
      <Tooltip title="Scheduled more than 14 days ago and not completed">
        <Tag color="red" variant="filled" icon={<WarningFilled />} style={tagStyle}>
          Overdue
        </Tag>
      </Tooltip>
    );
  const meta = TALK_STATUS_META[status];
  return (
    <Tag color={meta.color} variant="filled" style={tagStyle}>
      {meta.label}
    </Tag>
  );
}

export function CadenceTag({ cadence }: { cadence: GrowthCadence | null | undefined }) {
  if (!cadence)
    return (
      <Tag variant="filled" style={tagStyle} icon={<ClockCircleOutlined />}>
        Ad-hoc
      </Tag>
    );
  return (
    <Tag variant="filled" style={tagStyle} icon={<SyncOutlined />}>
      {CADENCE_META[cadence].short}
    </Tag>
  );
}

/** Small coloured dot + label, e.g. for the history timeline. */
export function MoodBadge({ mood, showLabel = true }: { mood: number | null | undefined; showLabel?: boolean }) {
  const m = moodMeta(mood);
  if (!m) return null;
  return (
    <Tooltip title={`Mood ${m.value}/5 · ${m.label}`}>
      <span className="k-mood-badge" style={{ ['--mood' as string]: m.color }}>
        <span className="k-mood-badge-dot" />
        {showLabel ? m.label : m.value}
      </span>
    </Tooltip>
  );
}
