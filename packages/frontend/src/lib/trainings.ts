import type { TrainingAttemptStatus, TrainingStatus } from '@schaffe/shared';

export const TRAINING_STATUS_META: Record<TrainingStatus, { label: string; color: string }> = {
  past_due: { label: 'Past due', color: 'red' },
  pending: { label: 'Pending', color: 'blue' },
  completed: { label: 'Completed', color: 'green' },
};

export const ATTEMPT_STATUS_META: Record<TrainingAttemptStatus, { label: string; color: string }> = {
  in_progress: { label: 'In progress', color: 'blue' },
  passed: { label: 'Passed', color: 'green' },
  failed: { label: 'Failed', color: 'orange' },
};

/** Chart colours per theme (validated for CVD separation and contrast). */
export const TRAINING_CHART = {
  light: { past_due: '#e11d48', pending: '#6366f1' },
  dark: { past_due: '#f43f5e', pending: '#818cf8' },
};
