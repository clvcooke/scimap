/**
 * Review differences scenarios, written as the release manifests the page loads.
 *
 * REAL_CANDIDATE: release 2026-11-24-daily-20261124T162915Z-02777460, the candidate
 * latest-validated selected on 2026-11-24. Its review_summary is what the merged producer
 * (scripts/review_summary.py public_review_summary) returns for that release's own
 * inputs/scientific-run-report.json (sha256 46d16771…, as listed in the release manifest). The
 * release was published without a summary, so this summary was computed locally and is not
 * published. as_of and reporting_week are copied from the published manifest.
 *
 * Its "columns were removed" notes are not upstream column changes. That run compared the source
 * files with the repository copies under data/, which R rewrote (an added row-index column and
 * the notebook's derived NIH Type column). Grant Witness did not remove those columns. The
 * producer fix, comparing with the previous upstream capture, belongs to builder integration.
 *
 * Every other scenario is synthetic: invented ids that start with "synthetic-", round numbers,
 * and summary fields the current producer does not emit yet (named fields, per-agency weeks,
 * "not_compared" columns). They show how the page reads those fields, not real changes.
 */

export interface ReviewScenario {
  id: string
  title: string
  kind: 'real-candidate' | 'synthetic'
  description: string
  /** Manifest body served for this release id. Undefined means the manifest is missing (404). */
  manifest?: Record<string, unknown>
}

export const REAL_CANDIDATE_ID = '2026-11-24-daily-20261124T162915Z-02777460'

export const REAL_CANDIDATE: ReviewScenario = {
  id: REAL_CANDIDATE_ID,
  title: 'Real candidate, November 24',
  kind: 'real-candidate',
  description:
    'Summary computed locally by the merged producer from this release’s own run report. Not published with the release. Its “columns were removed” notes are not real upstream changes: the run compared with the R-rewritten repository copies (an index column and the derived NIH Type column), not an earlier Grant Witness file.',
  manifest: {
    schema_version: 1,
    release_id: REAL_CANDIDATE_ID,
    status: 'candidate',
    as_of: '2026-11-24',
    reporting_week: '2026-11-20',
    review_summary: {
      schema_version: 1,
      release_id: REAL_CANDIDATE_ID,
      reference: 'approved-reference',
      comparisons: [
        { agency: 'nih', status: 'compared' },
        { agency: 'nsf', status: 'compared' },
      ],
      source_checks_recorded: true,
      source_files: [
        { source: 'nih', required_check: 'passed', column_change: 'removed' },
        { source: 'nsf', required_check: 'passed', column_change: 'removed' },
      ],
      changes: [
        { agency: 'nih', measure: 'current_loss', change: -0.020181 },
        { agency: 'nih', measure: 'current_econ_loss', change: -0.019172 },
        { agency: 'nih', measure: 'current_job_loss', change: -0.017423 },
        { agency: 'nih', measure: 'overall_loss', change: -0.001408 },
        { agency: 'nih', measure: 'overall_econ_loss', change: -0.001413 },
        { agency: 'nih', measure: 'overall_job_loss', change: -0.001351 },
      ],
      as_of: '2026-11-24',
      comparison_week: '2026-10-23',
    },
  },
}

function synthetic(
  id: string,
  title: string,
  description: string,
  summary: Record<string, unknown> | undefined,
): ReviewScenario {
  const manifest: Record<string, unknown> = {
    schema_version: 1,
    release_id: id,
    status: 'candidate',
    as_of: '2026-12-01',
    reporting_week: '2026-11-27',
  }
  if (summary) {
    manifest.review_summary = {
      schema_version: 1,
      release_id: id,
      reference: 'approved-reference',
      as_of: '2026-12-01',
      comparison_week: '2026-11-27',
      ...summary,
    }
  }
  return { id, title, kind: 'synthetic', description, manifest }
}

export const SYNTHETIC_NAMED_FIELDS = synthetic(
  'synthetic-named-field-change',
  'Synthetic: named source-field changes',
  'Invented changes with reference and candidate totals, and named NIH columns with a stated effect on the analysis.',
  {
    comparisons: [
      { agency: 'nih', status: 'compared', week: '2026-11-27' },
      { agency: 'nsf', status: 'compared', week: '2026-11-27' },
    ],
    source_checks_recorded: true,
    source_files: [
      {
        source: 'nih',
        required_check: 'failed',
        column_change: 'added_and_removed',
        fields: [
          { name: 'org_country', change: 'removed', impact: 'used' },
          { name: 'topics', change: 'added', impact: 'not_used' },
          { name: 'restoration_indicators', change: 'added', impact: 'not_assessed' },
        ],
        other_field_changes: 1,
      },
      { source: 'nsf', required_check: 'passed', column_change: 'none' },
    ],
    changes: [
      {
        agency: 'nih',
        measure: 'current_loss',
        change: -0.02,
        previous: 1_160_000_000,
        current: 1_136_800_000,
      },
      {
        agency: 'nih',
        measure: 'current_job_loss',
        change: -0.015,
        previous: 40_000,
        current: 39_400,
      },
      { agency: 'nsf', measure: 'overall_loss', change: 0.024 },
    ],
  },
)

export const SYNTHETIC_MISSING_BASELINE = synthetic(
  'synthetic-missing-baseline',
  'Synthetic: no source baseline, NSF not compared',
  'Invented run with no earlier source files to compare columns with, NIH compared with nothing significant, and NSF not compared.',
  {
    comparisons: [
      { agency: 'nih', status: 'compared' },
      { agency: 'nsf', status: 'not_recorded' },
    ],
    source_checks_recorded: true,
    source_files: [
      { source: 'nih', required_check: 'passed', column_change: 'not_compared' },
      { source: 'nsf', required_check: 'passed', column_change: 'not_compared' },
    ],
    changes: [],
  },
)

export const SYNTHETIC_MIXED_WEEKS = synthetic(
  'synthetic-incomplete-different-weeks',
  'Synthetic: incomplete NIH, agencies at different weeks',
  'Invented run where some NIH figures could not be read and NSF was compared at an earlier week.',
  {
    // Agencies at different weeks: the producer leaves out the shared week.
    comparison_week: undefined,
    comparisons: [
      { agency: 'nih', status: 'incomplete', week: '2026-11-27' },
      { agency: 'nsf', status: 'compared', week: '2026-10-16' },
    ],
    source_checks_recorded: false,
    source_files: [],
    changes: [
      { agency: 'nih', measure: 'overall_loss', change: 0.031 },
      { agency: 'nsf', measure: 'current_loss', change: -0.05 },
    ],
  },
)

export const SYNTHETIC_NO_SUMMARY = synthetic(
  'synthetic-no-summary',
  'Synthetic: release without a summary',
  'Invented older release published before comparison summaries existed.',
  undefined,
)

const unreadableId = 'synthetic-unreadable-summary'

export const SYNTHETIC_UNREADABLE: ReviewScenario = {
  id: unreadableId,
  title: 'Synthetic: summary that cannot be read',
  kind: 'synthetic',
  description:
    'Invented summary naming a column outside the allowlist, which the page refuses to show.',
  manifest: {
    schema_version: 1,
    release_id: unreadableId,
    status: 'candidate',
    as_of: '2026-12-01',
    review_summary: {
      schema_version: 1,
      release_id: unreadableId,
      reference: 'approved-reference',
      comparisons: [{ agency: 'nih', status: 'compared' }],
      source_checks_recorded: true,
      source_files: [
        {
          source: 'nih',
          required_check: 'passed',
          column_change: 'added',
          fields: [{ name: 'Example University <img>', change: 'added', impact: 'not_used' }],
        },
      ],
      changes: [],
    },
  },
}

export const SYNTHETIC_NOT_FOUND: ReviewScenario = {
  id: 'synthetic-missing-release',
  title: 'Synthetic: release not found',
  kind: 'synthetic',
  description: 'No manifest exists for this id.',
}

export const REVIEW_SCENARIOS: ReviewScenario[] = [
  REAL_CANDIDATE,
  SYNTHETIC_NAMED_FIELDS,
  SYNTHETIC_MISSING_BASELINE,
  SYNTHETIC_MIXED_WEEKS,
  SYNTHETIC_NO_SUMMARY,
  SYNTHETIC_UNREADABLE,
  SYNTHETIC_NOT_FOUND,
]
