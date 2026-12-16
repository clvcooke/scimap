import { formatCurrency, formatNumber } from '@/lib/constants'
import { artifactUrl, verifiedJson } from '@/lib/termination-release'
import { isTerminationReleaseId } from './termination-release-url'
import type { ReviewAgency } from './review-summary'

const AGENCIES = ['combined', 'NIH', 'NSF'] as const
const SCOPES = ['current', 'cumulative'] as const
export const CATEGORIES = ['deletion', 'modification', 'insertion'] as const
export type GrantChangeKind = (typeof CATEGORIES)[number]
const CHANGES_PATH = 'tables/grant_changes.json'
type FieldValue = string | number | boolean | null

interface GrantFieldChange {
  name: string
  label: string
  currency?: boolean
  before: FieldValue
  after: FieldValue
}

interface GrantRecord {
  identity: string
  fields: GrantFieldChange[]
}

export interface GrantChange {
  agency: ReviewAgency
  grantId: string
  kind: GrantChangeKind
  institution: string | null
  fields: GrantFieldChange[]
  records: GrantRecord[]
}

interface Snapshot {
  institutions: string[]
  current: boolean
  cumulative: boolean
  current_dollars: number | null
  cumulative_dollars: number | null
}

interface Totals {
  current: { grants: number; cents: number | null }
  cumulative: { grants: number; cents: number | null }
}

type TotalSide = Record<(typeof AGENCIES)[number], Totals | null>

interface ChangeAmount {
  before: number | null
  after: number | null
  change: number | null
}

interface GrantTotals {
  grants: ChangeAmount
  funding: ChangeAmount
}

export interface GrantDiff {
  releaseId: string
  previousReleaseId: string | null
  totals: { agency: ReviewAgency | 'combined'; current: GrantTotals; cumulative: GrantTotals }[]
  changes: GrantChange[] | null
  totalWarnings: (ReviewAgency | 'overall')[]
}

export type GrantDiffLoad = { state: 'ready'; diff: GrantDiff } | { state: 'unreadable' }

const PUBLIC_RECORD_FIELDS: Record<ReviewAgency, Record<string, string>> = {
  nih: {
    full_award_number: 'Full award number',
    current_status: 'Status',
    earliest_date_impacted: 'First impact date',
    latest_date_impacted: 'Latest impact date',
    date_reinstated: 'Restoration date',
    obligated_at_disruption: 'Obligated at disruption',
    spent_at_disruption: 'Spent at disruption',
    current_loss: 'Current funding loss',
    org_name: 'Institution',
  },
  nsf: {
    date: 'Date',
    status: 'Status',
    total_loss: 'Total funding loss',
    org_name: 'Institution',
  },
}
const DOLLAR_FIELDS = new Set([
  'current_loss',
  'total_loss',
  'obligated_at_disruption',
  'spent_at_disruption',
])

const SNAPSHOT_FIELDS = [
  ['institutions', 'Institutions'],
  ['current', 'Included in Current'],
  ['cumulative', 'Included in Cumulative'],
  ['current_dollars', 'Current funding loss'],
  ['cumulative_dollars', 'Cumulative funding loss'],
] as const

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function cents(value: unknown): number | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string' || !/^-?\d+\.\d{2}$/.test(value)) return undefined
  const result = Number(value.replace('.', ''))
  return Number.isSafeInteger(result) ? result : undefined
}

function readTotals(value: unknown): Totals | null | undefined {
  if (value === null) return null
  const totals = object(value)
  const read = (item: unknown) => {
    const row = object(item)
    const grants = row?.grants
    const amount = cents(row?.dollars)
    return typeof grants === 'number' && Number.isSafeInteger(grants) && amount !== undefined
      ? { grants, cents: amount }
      : undefined
  }
  const current = read(totals?.current)
  const cumulative = read(totals?.cumulative)
  return current && cumulative ? { current, cumulative } : undefined
}

function readSide(value: unknown): TotalSide | null | undefined {
  if (value === null) return null
  const side = object(value)
  const combined = readTotals(side?.combined)
  const NIH = readTotals(side?.NIH)
  const NSF = readTotals(side?.NSF)
  if (combined === undefined || NIH === undefined || NSF === undefined) return undefined
  const result = { combined, NIH, NSF }
  return validSide(result) ? result : undefined
}

function remainder(combined: Totals, ...agencies: (Totals | null)[]) {
  const remaining = structuredClone(combined)
  for (const agency of agencies) {
    if (!agency) continue
    for (const scope of SCOPES) {
      const total = remaining[scope]
      const { grants, cents } = agency[scope]
      if (grants === 0) continue
      total.grants -= grants
      total.cents = total.cents === null || cents === null ? null : total.cents - cents
    }
  }
  return remaining
}

/** Each total is rounded to cents separately, so combined dollars may be one cent off the agency sum. */
function validSide({ combined, NIH, NSF }: TotalSide) {
  if (!validTotals(combined) || !validTotals(NIH) || !validTotals(NSF)) return false
  if (!combined || (!NIH && !NSF)) return true
  const remaining = remainder(combined, NIH, NSF)
  return validTotals(remaining, 1) && (!NIH || !NSF || remaining.cumulative.grants === 0)
}

function totalWarnings(
  before: TotalSide,
  after: TotalSide,
  changes: GrantChange[],
): GrantDiff['totalWarnings'] {
  const shared = structuredClone(before)
  for (const agency of AGENCIES) {
    const key = agency === 'NIH' ? 'nih' : agency === 'NSF' ? 'nsf' : 'overall'
    if (changes.length && (key === 'overall' || changes.some((row) => row.agency === key))) continue
    const warning = changes.length ? key : 'overall'
    const left = shared[agency]
    const right = after[agency]
    if (!left || !right) {
      shared[agency] = left ?? right
    } else {
      for (const scope of SCOPES) {
        const a = left[scope]
        const b = right[scope]
        if (a.grants !== b.grants || (a.cents !== null && b.cents !== null && a.cents !== b.cents))
          return [warning]
        a.cents ??= b.cents
      }
    }
    if (!changes.length) continue
    if (!validSide(shared) || !validSide({ ...after, [agency]: shared[agency] })) return [warning]
    const other = agency === 'NIH' ? 'NSF' : 'NIH'
    for (const [source, target] of [
      [before, after],
      [after, before],
    ]) {
      if (!source.combined || !source[other] || !target.combined) continue
      const unlisted = remainder(source.combined, source[other])
      const rest = remainder(target.combined, target[other], unlisted)
      if (!validTotals(rest, 2) || (target[other] && rest.cumulative.grants !== 0)) return [warning]
    }
  }
  return !changes.length && !validSide(shared) ? ['overall'] : []
}

function changeAmount(
  before: number | undefined,
  after: number | undefined,
  divisor = 1,
): ChangeAmount {
  return {
    before: before === undefined ? null : before / divisor,
    after: after === undefined ? null : after / divisor,
    change: before === undefined || after === undefined ? null : (after - before) / divisor,
  }
}

function readSnapshot(value: unknown): Snapshot | null | undefined {
  if (value === null) return null
  const row = object(value)
  if (
    !row ||
    !Array.isArray(row.institutions) ||
    !row.institutions.every(text) ||
    typeof row.current !== 'boolean' ||
    typeof row.cumulative !== 'boolean' ||
    (row.current && !row.cumulative)
  )
    return undefined
  const current = cents(row.current_dollars)
  const cumulative = cents(row.cumulative_dollars)
  if (current === undefined || cumulative === undefined) return undefined
  if (
    (!row.current && current !== null && current !== 0) ||
    (!row.cumulative && cumulative !== null && cumulative !== 0)
  )
    return undefined
  return {
    institutions: row.institutions,
    current: row.current,
    cumulative: row.cumulative,
    current_dollars: current,
    cumulative_dollars: cumulative,
  }
}

function snapshotFields(before: Snapshot | null, after: Snapshot | null): GrantFieldChange[] {
  return SNAPSHOT_FIELDS.flatMap(([name, label]) => {
    const read = (row: Snapshot | null) => {
      if (!row) return null
      if (name === 'institutions') return row.institutions.join('; ')
      const value = row[name]
      return typeof value === 'number' ? value / 100 : value
    }
    const oldValue = read(before)
    const newValue = read(after)
    return before && after && oldValue === newValue
      ? []
      : [{ name, label, currency: name.endsWith('_dollars'), before: oldValue, after: newValue }]
  })
}

function readFieldValue(value: unknown, currency: boolean): FieldValue | undefined {
  if (value === null) return null
  if (currency) {
    const amount = cents(value)
    return amount == null ? amount : amount / 100
  }
  if (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value
  return undefined
}

function readRecord(value: unknown, agency: ReviewAgency): GrantRecord | undefined {
  const raw = object(value)
  const identity = object(raw?.identity)
  if (!raw || !identity || !Array.isArray(raw.changes)) return undefined
  const fields: GrantFieldChange[] = []
  for (const item of raw.changes) {
    const change = object(item)
    const name = change?.field
    if (
      !change ||
      typeof name !== 'string' ||
      !Object.hasOwn(PUBLIC_RECORD_FIELDS[agency], name) ||
      fields.some((field) => field.name === name)
    )
      return undefined
    const currency = DOLLAR_FIELDS.has(name)
    const before = readFieldValue(change.before, currency)
    const after = readFieldValue(change.after, currency)
    if (before === undefined || after === undefined) return undefined
    fields.push({ name, label: PUBLIC_RECORD_FIELDS[agency][name], before, after, currency })
  }
  if (agency === 'nih') {
    const subgrant = identity.subgrant_id
    if (subgrant !== null && !text(subgrant)) return undefined
    return { identity: subgrant === null ? 'Grant record' : `Subgrant ${subgrant}`, fields }
  }
  if (identity.date_status === 'termination_date') return { identity: 'Termination event', fields }
  if (identity.date_status === 'reinstatement_date')
    return { identity: 'Restoration event', fields }
  return undefined
}

function validTotals(totals: Totals | null, toleranceCents = 0) {
  if (!totals) return true
  if (totals.current.grants > totals.cumulative.grants) return false
  return SCOPES.every((scope) => {
    const { grants, cents } = totals[scope]
    return grants >= 0 && (grants > 0 || cents === null || Math.abs(cents) <= toleranceCents)
  })
}

function readGrant(value: unknown): GrantChange | undefined {
  const row = object(value)
  if (
    !row ||
    (row.agency !== 'NIH' && row.agency !== 'NSF') ||
    !text(row.grant_id) ||
    !Array.isArray(row.records)
  )
    return undefined
  const kind = CATEGORIES.find((category) => category === row.category)
  const before = readSnapshot(row.before)
  const after = readSnapshot(row.after)
  if (
    !kind ||
    before === undefined ||
    after === undefined ||
    (before === null) !== (kind === 'insertion') ||
    (after === null) !== (kind === 'deletion')
  )
    return undefined
  const agency = row.agency === 'NIH' ? 'nih' : 'nsf'
  const records: GrantRecord[] = []
  for (const value of row.records) {
    const record = readRecord(value, agency)
    if (!record) return undefined
    if (kind === 'modification') {
      record.fields = record.fields.filter((field) => field.before !== field.after)
      if (!record.fields.length) continue
    } else {
      const absent = kind === 'insertion' ? 'before' : 'after'
      if (!record.fields.length || record.fields.some((field) => field[absent] !== null))
        return undefined
    }
    records.push(record)
  }
  const fields = snapshotFields(before, after)
  if (!fields.length && !records.length) return undefined
  const institutions = [
    ...new Set([...(after?.institutions ?? []), ...(before?.institutions ?? [])]),
  ]
  return {
    agency,
    grantId: row.grant_id,
    kind,
    institution: institutions.join('; ') || null,
    fields,
    records,
  }
}

type GrantCounts = Record<GrantChangeKind, number>

function readCounts(value: unknown): GrantCounts | undefined {
  const counts = object(value)
  const read = (kind: GrantChangeKind) => counts?.[`${kind}s`] as number
  const result = {
    deletion: read('deletion'),
    modification: read('modification'),
    insertion: read('insertion'),
  }
  return Object.values(result).every((count) => Number.isSafeInteger(count) && count >= 0)
    ? result
    : undefined
}

function readChanges(value: unknown, counts: GrantCounts): GrantChange[] | null {
  if (!Array.isArray(value)) return null
  const changes: GrantChange[] = []
  const seen = new Set<string>()
  for (const row of value) {
    const grant = readGrant(row)
    if (!grant) return null
    const key = `${grant.agency}:${grant.grantId}`
    if (seen.has(key)) return null
    seen.add(key)
    changes.push(grant)
  }
  return CATEGORIES.every(
    (kind) => changes.filter((grant) => grant.kind === kind).length === counts[kind],
  )
    ? changes
    : null
}

async function loadChanges(
  manifest: Record<string, unknown>,
  counts: GrantCounts,
  baseUrl: string,
  fetcher: typeof fetch,
): Promise<GrantChange[] | null> {
  const entry = object(object(object(manifest.artifacts)?.tables)?.grant_changes)
  if (entry?.path !== CHANGES_PATH || typeof entry.sha256 !== 'string') return null
  try {
    const rows = await verifiedJson(artifactUrl(baseUrl, CHANGES_PATH), entry.sha256, fetcher)
    return readChanges(rows, counts)
  } catch {
    return null
  }
}

/** Read the published totals and, for a finished comparison, the checksum-verified grant rows. */
export async function loadGrantDiff(
  manifest: Record<string, unknown>,
  releaseId: string,
  baseUrl: string,
  fetcher: typeof fetch,
): Promise<GrantDiffLoad> {
  const raw = object(manifest.grant_diff)
  if (raw?.schema_version !== 1 || raw.candidate_release_id !== releaseId)
    return { state: 'unreadable' }
  const baseline = raw.baseline_release_id
  if (
    baseline !== null &&
    (typeof baseline !== 'string' || !isTerminationReleaseId(baseline) || baseline === releaseId)
  )
    return { state: 'unreadable' }
  const totals = object(raw.totals)
  const before = readSide(totals?.before)
  const after = readSide(totals?.after)
  if (before === undefined || after === undefined) return { state: 'unreadable' }
  let changes: GrantChange[] | null = null
  if (raw.status === 'compared') {
    const counts = readCounts(raw.counts)
    if (raw.reason !== null || !baseline || !before || !after || !counts)
      return { state: 'unreadable' }
    changes = await loadChanges(manifest, counts, baseUrl, fetcher)
  } else if (raw.status !== 'not_available' || !text(raw.reason) || raw.counts !== null) {
    return { state: 'unreadable' }
  }
  const diff: GrantDiff = {
    releaseId,
    previousReleaseId: baseline,
    changes,
    totalWarnings: changes && before && after ? totalWarnings(before, after, changes) : [],
    totals: AGENCIES.map((agency) => {
      const read = (scope: keyof Totals) => ({
        grants: changeAmount(before?.[agency]?.[scope].grants, after?.[agency]?.[scope].grants),
        funding: changeAmount(
          before?.[agency]?.[scope].cents ?? undefined,
          after?.[agency]?.[scope].cents ?? undefined,
          100,
        ),
      })
      return {
        agency: agency === 'NIH' ? 'nih' : agency === 'NSF' ? 'nsf' : 'combined',
        current: read('current'),
        cumulative: read('cumulative'),
      }
    }),
  }
  return { state: 'ready', diff }
}

export function formatGrantField(field: GrantFieldChange, value: FieldValue): string {
  if (value === null || value === '') return 'Not recorded'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number')
    return (field.currency ? formatCurrency : formatNumber)(value, 'exact')
  return value
}
