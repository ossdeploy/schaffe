import type { TrainingAttemptStatus, TrainingStatus } from '@schaffe/shared';
import { tr } from './i18n.ts';

export const TRAINING_STATUS_META: Record<TrainingStatus, { label: string; color: string }> = {
  past_due: { label: tr('Past due'), color: 'red' },
  pending: { label: tr('Pending'), color: 'blue' },
  completed: { label: tr('Completed'), color: 'green' },
};

export const ATTEMPT_STATUS_META: Record<TrainingAttemptStatus, { label: string; color: string }> = {
  in_progress: { label: tr('In progress'), color: 'blue' },
  passed: { label: tr('Passed'), color: 'green' },
  failed: { label: tr('Failed'), color: 'orange' },
};

/** Chart colours per theme (validated for CVD separation and contrast). */
export const TRAINING_CHART = {
  light: { past_due: '#e11d48', pending: '#6366f1' },
  dark: { past_due: '#f43f5e', pending: '#818cf8' },
};
