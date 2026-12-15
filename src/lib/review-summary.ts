import { formatCurrency, formatMetricValue } from '@/lib/constants'
import { loadGrantDiff, type GrantDiffLoad } from '@/lib/review-grant-diff'

/** Public origin used by the termination release loader. This page reads one manifest and does not select a release. */
export const RELEASE_DATA_ROOT = 'https://data.scienceimpacts.org/terminations/releases/'

const RELEASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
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
  'not_compared',
  'not_recorded',
] as const
const REFERENCES = ['approved-reference', 'unspecified'] as const
const COMPARISON_STATUSES = ['compared', 'incomplete', 'not_recorded'] as const
const FIELD_CHANGES = ['added', 'removed'] as const
const FIELD_IMPACTS = ['used', 'not_used', 'not_assessed'] as const

/**
 * Source columns the analysis requires, mirrored from SOURCE_CONTRACT in SciMap_Maps
 * scripts/validate_termination_outputs.py. A summary may not call one of these unused.
 */
const REQUIRED_FIELDS: Record<ReviewAgency, readonly string[]> = {
  nih: [
    'grant_id',
    'subgrant_id',
    'full_award_number',
    'org_name',
    'org_city',
    'org_state',
    'org_country',
    'obligated_at_disruption',
    'spent_at_disruption',
    'first_termination_date',
    'latest_termination_date',
    'latest_reinstatement_date',
    'frozen_date',
    'unfrozen_date',
  ],
  nsf: [
    'grant_id',
    'org_name',
    'org_city',
    'org_state',
    'termination_date',
    'reinstatement_date',
    'estimated_budget',
    'estimated_outlays',
    'dir',
    'div',
  ],
}

/** Public Grant Witness column names that may be shown by name. Any other column is only counted. */
const NAMED_FIELDS: Record<ReviewAgency, readonly string[]> = {
  nih: [
    ...REQUIRED_FIELDS.nih,
    'current_status',
    'event_history',
    'topics',
    'disruption_indicators',
    'restoration_indicators',
  ],
  nsf: REQUIRED_FIELDS.nsf,
}

export type ReviewAgency = (typeof AGENCIES)[number]
export type ReviewMeasure = (typeof MEASURES)[number]
export type RequiredCheck = (typeof REQUIRED_CHECKS)[number]
export type ColumnChange = (typeof COLUMN_CHANGES)[number]
export type ComparisonStatus = (typeof COMPARISON_STATUSES)[number]
export type FieldChangeKind = (typeof FIELD_CHANGES)[number]
export type FieldImpact = (typeof FIELD_IMPACTS)[number]

export interface AgencyComparison {
  agency: ReviewAgency
  status: ComparisonStatus
  /** Week the totals were compared at, when the producer recorded one for this agency. */
  week?: string
}

export interface ReviewChange {
  agency: ReviewAgency
  measure: ReviewMeasure
  change: number
  previous?: number
  current?: number
}

export interface SourceFieldChange {
  name: string
  change: FieldChangeKind
  impact: FieldImpact
}

export interface SourceFileNotice {
  source: ReviewAgency
  requiredCheck: RequiredCheck
  columnChange: ColumnChange
  /** Allowlisted column names the producer named, each with its stated effect on the analysis. */
  fields: SourceFieldChange[]
  /** Column changes the producer counted but did not name. */
  otherFieldChanges: number
}

export interface ReviewSummary {
  schemaVersion: 1
  releaseId: string
  asOf?: string
  reference: (typeof REFERENCES)[number]
  comparisonWeek?: string
  comparisons: AgencyComparison[]
  sourceChecksRecorded: boolean
  sourceFiles: SourceFileNotice[]
  changes: ReviewChange[]
}

/** Candidate identity read from the release manifest itself, not from the summary. */
export interface CandidateContext {
  asOf?: string
  reportingWeek?: string
}

export type ReviewLoad =
  | { state: 'invalid' | 'not-found' | 'error' }
  | ({ releaseId: string; grantDiff?: GrantDiffLoad } & (
      | { state: 'unavailable' | 'unreadable' }
      | { state: 'ready'; summary: ReviewSummary; candidate: CandidateContext }
    ))

const MEASURE_LABELS: Record<ReviewMeasure, string> = {
  current_loss: 'current funding loss',
  current_econ_loss: 'current economic impact',
  current_job_loss: 'current job loss',
  overall_loss: 'cumulative funding loss',
  overall_econ_loss: 'cumulative economic impact',
  overall_job_loss: 'cumulative job loss',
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

/** Same 0.1% threshold the producer uses before listing a change. */
export const SIGNIFICANT_CHANGE_LABEL = '0.1%'

export function isReleaseId(value: string): boolean {
  return RELEASE_ID.test(value)
}

export function releaseManifestUrl(releaseId: string): string {
  if (!isReleaseId(releaseId)) {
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
  if (!agency || !measure || change === undefined) return undefined
  const parsed: ReviewChange = { agency, measure, change }
  if ('previous' in row || 'current' in row) {
    const previous = finiteNumber(row.previous)
    const current = finiteNumber(row.current)
    if (previous === undefined || current === undefined) return undefined
    parsed.previous = previous
    parsed.current = current
  }
  return parsed
}

function parseComparison(value: unknown): AgencyComparison | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const agency = oneOf(row.agency, AGENCIES)
  const status = oneOf(row.status, COMPARISON_STATUSES)
  if (!agency || !status) return undefined
  const parsed: AgencyComparison = { agency, status }
  if ('week' in row) {
    const week = isoDate(row.week)
    if (!week) return undefined
    parsed.week = week
  }
  return parsed
}

function parseField(value: unknown, source: ReviewAgency): SourceFieldChange | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const name = oneOf(row.name, NAMED_FIELDS[source])
  const change = oneOf(row.change, FIELD_CHANGES)
  const impact = oneOf(row.impact, FIELD_IMPACTS)
  if (!name || !change || !impact) return undefined
  if (impact === 'not_used' && REQUIRED_FIELDS[source].includes(name)) return undefined
  return { name, change, impact }
}

const COLUMN_CHANGES_WITH_FIELDS: readonly ColumnChange[] = [
  'added',
  'removed',
  'added_and_removed',
  'changed',
]

function parseSource(value: unknown): SourceFileNotice | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const source = oneOf(row.source, AGENCIES)
  const requiredCheck = oneOf(row.required_check, REQUIRED_CHECKS)
  const columnChange = oneOf(row.column_change, COLUMN_CHANGES)
  if (!source || !requiredCheck || !columnChange) return undefined
  const fields: SourceFieldChange[] = []
  if ('fields' in row) {
    if (!Array.isArray(row.fields)) return undefined
    for (const item of row.fields) {
      const field = parseField(item, source)
      if (!field || fields.some((known) => known.name === field.name)) return undefined
      fields.push(field)
    }
  }
  let otherFieldChanges = 0
  if ('other_field_changes' in row) {
    const count = row.other_field_changes
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return undefined
    otherFieldChanges = count
  }
  const named = fields.length + otherFieldChanges > 0
  if (named && !COLUMN_CHANGES_WITH_FIELDS.includes(columnChange)) return undefined
  if (columnChange === 'added' && fields.some((field) => field.change !== 'added')) return undefined
  if (columnChange === 'removed' && fields.some((field) => field.change !== 'removed'))
    return undefined
  return { source, requiredCheck, columnChange, fields, otherFieldChanges }
}

/** Keep only the public summary fields. Returns undefined when the object is not a summary of this release. */
export function parseReviewSummary(value: unknown, releaseId: string): ReviewSummary | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (raw.schema_version !== 1 || raw.release_id !== releaseId) return undefined
  const reference = oneOf(raw.reference, REFERENCES)
  if (!reference || typeof raw.source_checks_recorded !== 'boolean') return undefined
  if (
    !Array.isArray(raw.changes) ||
    !Array.isArray(raw.source_files) ||
    !Array.isArray(raw.comparisons)
  ) {
    return undefined
  }
  const comparisons: AgencyComparison[] = []
  for (const row of raw.comparisons) {
    const parsed = parseComparison(row)
    if (!parsed || comparisons.some((item) => item.agency === parsed.agency)) return undefined
    comparisons.push(parsed)
  }
  const changes: ReviewChange[] = []
  for (const row of raw.changes) {
    const parsed = parseChange(row)
    if (!parsed) return undefined
    if (changes.some((item) => item.agency === parsed.agency && item.measure === parsed.measure))
      return undefined
    // A listed change needs a comparison that produced it.
    const status = comparisons.find((item) => item.agency === parsed.agency)?.status
    if (status !== 'compared' && status !== 'incomplete') return undefined
    changes.push(parsed)
  }
  const sourceFiles: SourceFileNotice[] = []
  for (const row of raw.source_files) {
    const parsed = parseSource(row)
    if (!parsed || sourceFiles.some((item) => item.source === parsed.source)) return undefined
    sourceFiles.push(parsed)
  }
  const summary: ReviewSummary = {
    schemaVersion: 1,
    releaseId,
    reference,
    comparisons,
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

/** Signed percentage, such as "-2.0%" or "+2.4%". Changes under 1% keep a second digit so they never read as the 0.1% threshold itself. */
export function formatSignedPercent(change: number): string {
  const digits = Math.abs(change) < 0.01 ? 2 : 1
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: 'exceptZero',
  }).format(change)
}

export function formatAggregate(measure: ReviewMeasure, value: number): string {
  if (measure.endsWith('job_loss')) return formatMetricValue(value, 'jobs')
  return formatCurrency(value)
}

export function measureLabel(measure: ReviewMeasure): string {
  return MEASURE_LABELS[measure]
}

export function agencyLabel(agency: ReviewAgency): string {
  return agency === 'nih' ? 'NIH' : 'NSF'
}

/** The comparison reference without claiming an approval this page cannot see. */
export function referenceLabel(summary: ReviewSummary): string {
  return summary.reference === 'approved-reference'
    ? 'The reference output recorded by the run'
    : 'A reference output the run did not identify'
}

export type AgencyState = 'changed' | 'no-significant-change' | 'incomplete' | 'not-compared'

export interface AgencyReview {
  agency: ReviewAgency
  state: AgencyState
  week?: string
  changes: ReviewChange[]
  source: SourceFileNotice | undefined
}

export function agencyReviews(summary: ReviewSummary): AgencyReview[] {
  return AGENCIES.map((agency) => {
    const comparison = summary.comparisons.find((item) => item.agency === agency)
    const changes = summary.changes.filter((change) => change.agency === agency)
    let state: AgencyState
    if (!comparison || comparison.status === 'not_recorded') state = 'not-compared'
    else if (comparison.status === 'incomplete') state = 'incomplete'
    else state = changes.length > 0 ? 'changed' : 'no-significant-change'
    const review: AgencyReview = {
      agency,
      state,
      changes,
      source: summary.sourceFiles.find((file) => file.source === agency),
    }
    const week = state === 'not-compared' ? undefined : (comparison?.week ?? summary.comparisonWeek)
    if (week) review.week = week
    return review
  })
}

export function agencyStateLabel(review: AgencyReview): string {
  switch (review.state) {
    case 'changed':
      return review.changes.length === 1
        ? '1 total changed'
        : `${review.changes.length} totals changed`
    case 'no-significant-change':
      return 'No significant change'
    case 'incomplete':
      return 'Incomplete'
    case 'not-compared':
      return 'Not compared'
  }
}

export function agencyStateSentence(review: AgencyReview): string {
  const agency = agencyLabel(review.agency)
  switch (review.state) {
    case 'changed':
      return `${agencyStateLabel(review)} by more than ${SIGNIFICANT_CHANGE_LABEL}.`
    case 'no-significant-change':
      return `No ${agency} total changed by more than ${SIGNIFICANT_CHANGE_LABEL}.`
    case 'incomplete':
      return `Some ${agency} figures could not be read, so ${agency} changes may be missing from this list.`
    case 'not-compared':
      return `${agency} totals were not compared with the reference in this summary. This is not the same as no change.`
  }
}

/** Largest listed change for an agency, for the at-a-glance line. */
export function largestChange(review: AgencyReview): ReviewChange | undefined {
  return review.changes.reduce<ReviewChange | undefined>(
    (largest, change) =>
      largest === undefined || Math.abs(change.change) > Math.abs(largest.change)
        ? change
        : largest,
    undefined,
  )
}

/** Weeks used across agencies; more than one means the agencies were compared at different weeks. */
export function comparedWeeks(reviews: AgencyReview[]): string[] {
  return [...new Set(reviews.flatMap((review) => (review.week ? [review.week] : [])))]
}

const REQUIRED_CHECK_TEXT: Record<RequiredCheck, string> = {
  passed: 'Required source checks passed.',
  failed: 'A required source check did not pass.',
  not_recorded: 'The required-check result was not included.',
}

const COLUMN_CHANGE_TEXT: Record<ColumnChange, string> = {
  none: 'No column changes were reported.',
  added: 'Columns were added.',
  removed: 'Columns were removed.',
  added_and_removed: 'Columns were added and removed.',
  changed: 'Columns changed.',
  not_compared:
    'Columns were not compared: the run had no earlier copy of this file to compare with.',
  not_recorded: 'The column comparison was not included.',
}

const FIELD_IMPACT_TEXT: Record<FieldImpact, string> = {
  used: 'affects the analysis: the analysis reads this field',
  not_used: 'does not affect the analysis: the analysis does not read this field',
  not_assessed: 'effect on the analysis not assessed',
}

export function requiredCheckText(file: SourceFileNotice): string {
  return REQUIRED_CHECK_TEXT[file.requiredCheck]
}

export function columnChangeText(file: SourceFileNotice): string {
  return COLUMN_CHANGE_TEXT[file.columnChange]
}

export function fieldChangeText(field: SourceFieldChange): string {
  return `${field.change === 'added' ? 'Added' : 'Removed'}; ${FIELD_IMPACT_TEXT[field.impact]}.`
}

/** What the reader cannot say about a column change that was reported without names. */
export function unnamedColumnText(file: SourceFileNotice): string | undefined {
  if (!COLUMN_CHANGES_WITH_FIELDS.includes(file.columnChange)) return undefined
  if (file.fields.length === 0 && file.otherFieldChanges === 0)
    return 'Which columns changed was not included, so the effect on the analysis is not assessed.'
  if (file.otherFieldChanges === 0) return undefined
  const columns =
    file.otherFieldChanges === 1 ? '1 other column' : `${file.otherFieldChanges} other columns`
  return `${columns} changed without a public name; effect on the analysis not assessed.`
}

export async function loadReviewSummary(
  releaseId: string,
  fetcher: typeof fetch = fetch,
): Promise<ReviewLoad> {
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
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { state: 'error' }
  const manifest = body as Record<string, unknown>
  if (manifest.release_id !== releaseId) return { state: 'error' }
  const release: { releaseId: string; grantDiff?: GrantDiffLoad } = { releaseId }
  if ('grant_diff' in manifest) {
    const baseUrl = new URL('.', releaseManifestUrl(releaseId)).href
    release.grantDiff = await loadGrantDiff(manifest, releaseId, baseUrl, fetcher)
  }
  if (!('review_summary' in manifest)) return { state: 'unavailable', ...release }
  const summary = parseReviewSummary(manifest.review_summary, releaseId)
  if (!summary) return { state: 'unreadable', ...release }
  const candidate: CandidateContext = {}
  const asOf = isoDate(manifest.as_of)
  const reportingWeek = isoDate(manifest.reporting_week)
  // A summary built from another run's report would carry that run's cutoff.
  if (asOf && summary.asOf && asOf !== summary.asOf) return { state: 'unreadable', ...release }
  const cutoff = asOf ?? summary.asOf
  if (cutoff) candidate.asOf = cutoff
  if (reportingWeek) candidate.reportingWeek = reportingWeek
  return { state: 'ready', ...release, summary, candidate }
}
