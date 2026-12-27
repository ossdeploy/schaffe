import type { JobBoard, PositionStatus } from '@schaffe/shared';

export const POSITION_STATUS_META: Record<PositionStatus, { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'default' },
  open: { label: 'Open', color: 'green' },
  on_hold: { label: 'On hold', color: 'orange' },
  filled: { label: 'Filled', color: 'blue' },
  cancelled: { label: 'Cancelled', color: 'default' },
};
export const JOB_BOARD_LABEL: Record<JobBoard, string> = { linkedin: 'LinkedIn', stepstone: 'StepStone', indeed: 'Indeed' };
