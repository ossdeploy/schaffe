import type { PositionStatus } from '@schaffe/shared';

export const POSITION_STATUS_META: Record<PositionStatus, { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'default' },
  open: { label: 'Open', color: 'green' },
  on_hold: { label: 'On hold', color: 'orange' },
  filled: { label: 'Filled', color: 'blue' },
  cancelled: { label: 'Cancelled', color: 'default' },
};
/** Suggestions; any other name works too. */
export const JOB_BOARDS = ['LinkedIn', 'StepStone', 'Indeed'];
export const ANNOUNCED = { internal: 'Internal', external: 'Internal and external' };
