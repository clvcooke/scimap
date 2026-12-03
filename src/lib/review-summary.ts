import { formatCurrency, formatMetricValue } from '@/lib/constants'

/** Public origin used by the termination release loader. This page reads one manifest and does not select a release. */
export const RELEASE_DATA_ROOT = 'https://data.scienceimpacts.org/terminations/releases/'

/** Reserved id for the synthetic example. It is never requested from the data origin. */
export const PREVIEW_RELEASE_ID = 'preview'

const RELEASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const AGENCIES = ['nih', 'nsf'] as const
const MEASURES = [
  'current_loss',
  'current_econ_loss',
  'current_job_loss',
  'overall_loss',
  'overall_econ_loss',
  'overall_job_loss',
] as const
const REQUIRED_CHECKS = ['passed', 'failed', 'not_recorded'] as const
const COLUMN_CHANGES = [
  'none',
  'added',
  'removed',
  'added_and_removed',
  'changed',
  'not_recorded',
] as const
const REFERENCES = ['approved-reference', 'unspecified'] as const

export type ReviewAgency = (typeof AGENCIES)[number]
export type ReviewMeasure = (typeof MEASURES)[number]
export type RequiredCheck = (typeof REQUIRED_CHECKS)[number]
export type ColumnChange = (typeof COLUMN_CHANGES)[number]

export interface ReviewChange {
  agency: ReviewAgency
  measure: ReviewMeasure
  week?: string
  change: number
  previous?: number
  current?: number
}

export interface SourceFileNotice {
  source: ReviewAgency
  requiredCheck: RequiredCheck
  columnChange: ColumnChange
}

export interface ReviewSummary {
  schemaVersion: 1
  releaseId: string
  asOf?: string
  reference: (typeof REFERENCES)[number]
  comparisonWeek?: string
  changesRecorded: boolean
  sourceChecksRecorded: boolean
  sourceFiles: SourceFileNotice[]
  changes: ReviewChange[]
}

export type ReviewLoad =
  | { state: 'preview'; summary: ReviewSummary }
  | { state: 'invalid' }
  | { state: 'not-found' }
  | { state: 'unavailable'; releaseId: string }
  | { state: 'unreadable'; releaseId: string }
  | { state: 'error' }
  | { state: 'ready'; releaseId: string; summary: ReviewSummary }

const MEASURE_LABELS: Record<ReviewMeasure, string> = {
  current_loss: 'current loss',
  current_econ_loss: 'current economic impact',
  current_job_loss: 'current job loss',
  overall_loss: 'overall loss',
  overall_econ_loss: 'overall economic impact',
  overall_job_loss: 'overall job loss',
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export function isReleaseId(value: string): boolean {
  return RELEASE_ID.test(value)
}

export function releaseManifestUrl(releaseId: string): string {
  if (!isReleaseId(releaseId) || releaseId === PREVIEW_RELEASE_ID) {
    throw new Error('Invalid release id')
  }
  return `${RELEASE_DATA_ROOT}${releaseId}/manifest.json`
}

function isoDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return undefined
  }
  return value
}

export function formatIsoDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  return `${MONTHS[month - 1]} ${day}, ${year}`
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && allowed.includes(value as T) ? (value as T) : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseChange(value: unknown): ReviewChange | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const agency = oneOf(row.agency, AGENCIES)
  const measure = oneOf(row.measure, MEASURES)
  const change = finiteNumber(row.change)
  if (!agency || !measure || change === undefined || Math.abs(change) > 10) return undefined
  const parsed: ReviewChange = { agency, measure, change }
  const week = isoDate(row.week)
  if (week) parsed.week = week
  if ('previous' in row || 'current' in row) {
    const previous = finiteNumber(row.previous)
    const current = finiteNumber(row.current)
    if (previous === undefined || current === undefined) return undefined
    parsed.previous = previous
    parsed.current = current
  }
  return parsed
}

function parseSource(value: unknown): SourceFileNotice | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const source = oneOf(row.source, AGENCIES)
  const requiredCheck = oneOf(row.required_check, REQUIRED_CHECKS)
  const columnChange = oneOf(row.column_change, COLUMN_CHANGES)
  if (!source || !requiredCheck || !columnChange) return undefined
  return { source, requiredCheck, columnChange }
}

/** Keep only the public summary fields. Returns undefined when the object is not a summary of this release. */
export function parseReviewSummary(value: unknown, releaseId: string): ReviewSummary | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (raw.schema_version !== 1 || raw.release_id !== releaseId) return undefined
  const reference = oneOf(raw.reference, REFERENCES)
  if (
    !reference ||
    typeof raw.changes_recorded !== 'boolean' ||
    typeof raw.source_checks_recorded !== 'boolean'
  ) {
    return undefined
  }
  if (!Array.isArray(raw.changes) || !Array.isArray(raw.source_files)) return undefined
  const changes: ReviewChange[] = []
  for (const row of raw.changes) {
    const parsed = parseChange(row)
    if (!parsed) return undefined
    changes.push(parsed)
  }
  const sourceFiles: SourceFileNotice[] = []
  for (const row of raw.source_files) {
    const parsed = parseSource(row)
    if (!parsed) return undefined
    sourceFiles.push(parsed)
  }
  const summary: ReviewSummary = {
    schemaVersion: 1,
    releaseId,
    reference,
    changesRecorded: raw.changes_recorded,
    sourceChecksRecorded: raw.source_checks_recorded,
    sourceFiles,
    changes,
  }
  const asOf = isoDate(raw.as_of)
  const comparisonWeek = isoDate(raw.comparison_week)
  if (asOf) summary.asOf = asOf
  if (comparisonWeek) summary.comparisonWeek = comparisonWeek
  return summary
}

/**
 * Synthetic October 23 shape: NIH current loss down about 2.0% and overall loss up about 2.4%.
 * Required source checks pass even though columns changed. Round totals are demonstration figures.
 */
export const PREVIEW_SUMMARY: ReviewSummary = {
  schemaVersion: 1,
  releaseId: PREVIEW_RELEASE_ID,
  reference: 'approved-reference',
  comparisonWeek: '2026-10-23',
  changesRecorded: true,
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
    {
      agency: 'nih',
      measure: 'current_job_loss',
      week: '2026-10-23',
      change: -0.017,
    },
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

export function formatAboutPercent(change: number): string {
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(change))
  if (change < 0) return `down about ${formatted}`
  if (change > 0) return `up about ${formatted}`
  return 'about 0.0%'
}

export function formatAggregate(measure: ReviewMeasure, value: number): string {
  if (measure.endsWith('job_loss')) return formatMetricValue(value, 'jobs')
  return formatCurrency(value)
}

export function comparisonIntro(summary: ReviewSummary): string {
  const reference =
    summary.reference === 'approved-reference' ? 'the approved reference' : 'the recorded reference'
  const week = summary.comparisonWeek
    ? ` for the week of ${formatIsoDate(summary.comparisonWeek)}`
    : ''
  const cutoff =
    summary.asOf && summary.asOf !== summary.comparisonWeek
      ? ` Data cutoff ${formatIsoDate(summary.asOf)}.`
      : ''
  return `This candidate is compared with ${reference}${week}.${cutoff}`
}

export function changeSentence(change: ReviewChange): string {
  const agency = change.agency === 'nih' ? 'NIH' : 'NSF'
  return `${agency} ${MEASURE_LABELS[change.measure]} is ${formatAboutPercent(change.change)}.`
}

export function changesSummary(summary: ReviewSummary): string {
  if (!summary.changesRecorded)
    return 'Significant-change figures were not included in this summary.'
  if (summary.changes.length === 0) return 'No aggregate measure moved enough to list.'
  return summary.changes.map(changeSentence).join(' ')
}

export function sourceSentence(file: SourceFileNotice): string {
  const source = file.source === 'nih' ? 'NIH' : 'NSF'
  const required = {
    passed: 'required checks passed',
    failed: 'the required check did not pass',
    not_recorded: 'the required-check result was not included',
  }[file.requiredCheck]
  const columns = {
    none: 'no column changes were recorded',
    added: 'columns were added',
    removed: 'columns were removed',
    added_and_removed: 'columns were added and removed',
    changed: 'columns changed',
    not_recorded: 'column changes were not included',
  }[file.columnChange]
  return `${source} source file: ${required}, and ${columns}.`
}

export function sourceSummary(summary: ReviewSummary): string[] {
  if (!summary.sourceChecksRecorded)
    return ['Source-file checks were not included in this summary.']
  return summary.sourceFiles.map(sourceSentence)
}

export function measureLabel(measure: ReviewMeasure): string {
  return MEASURE_LABELS[measure]
}

export function agencyLabel(agency: ReviewAgency): string {
  return agency === 'nih' ? 'NIH' : 'NSF'
}

export async function loadReviewSummary(
  releaseId: string,
  fetcher: typeof fetch = fetch,
): Promise<ReviewLoad> {
  if (releaseId === PREVIEW_RELEASE_ID) return { state: 'preview', summary: PREVIEW_SUMMARY }
  if (!isReleaseId(releaseId)) return { state: 'invalid' }
  let response: Response
  try {
    response = await fetcher(releaseManifestUrl(releaseId), {
      cache: 'no-cache',
      credentials: 'omit',
      redirect: 'error',
    })
  } catch {
    return { state: 'error' }
  }
  if (response.status === 404) return { state: 'not-found' }
  if (!response.ok) return { state: 'error' }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    return { state: 'error' }
  }
  if (!body || typeof body !== 'object') return { state: 'error' }
  const manifest = body as Record<string, unknown>
  if (manifest.release_id !== releaseId) return { state: 'error' }
  if (!('review_summary' in manifest)) return { state: 'unavailable', releaseId }
  const summary = parseReviewSummary(manifest.review_summary, releaseId)
  if (!summary) return { state: 'unreadable', releaseId }
  return { state: 'ready', releaseId, summary }
}
