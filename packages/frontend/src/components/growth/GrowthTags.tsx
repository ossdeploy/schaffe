import { ClockCircleOutlined, SyncOutlined, WarningFilled } from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';
import type { GrowthCadence, GrowthTalkStatus } from '@schaffe/shared';
import { CADENCE_META, TALK_STATUS_META } from '@/lib/growth';
import { tr } from '@/lib/i18n';

const tagStyle = { marginInlineEnd: 0 };

export function TalkStatusTag({ status, overdue }: { status: GrowthTalkStatus; overdue?: boolean }) {
  if (status === 'scheduled' && overdue)
    return (
      <Tooltip title={tr('Scheduled more than 14 days ago and not completed')}>
        <Tag color="red" variant="filled" icon={<WarningFilled />} style={tagStyle}>
          {tr('Overdue')}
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
        {tr('Ad-hoc')}
      </Tag>
    );
  return (
    <Tag variant="filled" style={tagStyle} icon={<SyncOutlined />}>
      {CADENCE_META[cadence].short}
    </Tag>
  );
}
