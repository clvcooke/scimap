import type { ReviewSummary } from './review-summary'

/** Fictional October 23 shape for tests only. Round totals are not published figures. */
export const OCTOBER_FIXTURE: ReviewSummary = {
  schemaVersion: 1,
  releaseId: '2026-11-24-daily-example',
  reference: 'approved-reference',
  comparisonWeek: '2026-10-23',
  comparisons: [
    { agency: 'nih', status: 'compared' },
    { agency: 'nsf', status: 'compared' },
  ],
  sourceChecksRecorded: true,
  sourceFiles: [
    { source: 'nih', requiredCheck: 'passed', columnChange: 'removed' },
    { source: 'nsf', requiredCheck: 'passed', columnChange: 'removed' },
  ],
  changes: [
    {
      agency: 'nih',
      measure: 'current_loss',
      week: '2026-10-23',
      change: -0.02,
      previous: 100_000_000,
      current: 98_000_000,
    },
    {
      agency: 'nih',
      measure: 'current_econ_loss',
      week: '2026-10-23',
      change: -0.019,
      previous: 100_000_000,
      current: 98_100_000,
    },
    { agency: 'nih', measure: 'current_job_loss', week: '2026-10-23', change: -0.017 },
    {
      agency: 'nih',
      measure: 'overall_loss',
      week: '2026-10-23',
      change: 0.024,
      previous: 100_000_000,
      current: 102_400_000,
    },
  ],
}
