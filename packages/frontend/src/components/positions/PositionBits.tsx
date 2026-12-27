import { Tag } from 'antd';
import type { JobBoard, PositionStatus } from '@schaffe/shared';
import { JOB_BOARD_LABEL, POSITION_STATUS_META } from '@/lib/positions';

export function PositionStatusTag({ status }: { status: PositionStatus }) {
  const meta = POSITION_STATUS_META[status];
  return (
    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
      {meta.label}
    </Tag>
  );
}

export function BoardTags({ boards }: { boards: JobBoard[] }) {
  if (!boards.length) return <span className="k-muted">—</span>;
  return (
    <span className="k-inline-gap">
      {boards.map((b) => (
        <Tag key={b} variant="filled" style={{ marginInlineEnd: 0 }}>
          {JOB_BOARD_LABEL[b]}
        </Tag>
      ))}
    </span>
  );
}
