import type { PositionStatus } from '@schaffe/shared';
import { tr } from './i18n.ts';

export const POSITION_STATUS_META: Record<PositionStatus, { label: string; color: string }> = {
  draft: { label: tr('Draft'), color: 'default' },
  open: { label: tr('Open'), color: 'green' },
  on_hold: { label: tr('On hold'), color: 'orange' },
  filled: { label: tr('Filled'), color: 'blue' },
  cancelled: { label: tr('Cancelled'), color: 'default' },
};
/** Suggestions; any other name works too. */
export const JOB_BOARDS = ['LinkedIn', 'StepStone', 'Indeed'];
export const ANNOUNCED = { internal: tr('Internal'), external: tr('Internal and external') };
