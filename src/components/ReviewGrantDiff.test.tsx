import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import fixture from '@/lib/review-grant-diff.fixture.json'
import { loadReviewSummary } from '@/lib/review-summary'
import { REAL_CANDIDATE } from '@/lib/review-summary.fixture'
import { ReviewDifferences } from './ReviewDifferences'

afterEach(cleanup)

const example = { ...fixture.grant_diff, grants: fixture.grant_changes }
const CHANGES_PATH = 'tables/grant_changes.json'
const NO_CHANGES = 'No grant changes were found between these releases.'
const TOTALS_ONLY =
  'Totals changed, but no individual grant changes were listed. Check the release before approving.'

interface ReviewOptions {
  id?: string
  file?: string | null
  artifact?: Record<string, unknown>
}

/** Publish `grants` as the separate rows file that the manifest points to. */
async function review(
  { grants, ...grant_diff }: Record<string, unknown>,
  {
    id = example.candidate_release_id,
    file = JSON.stringify(grants),
    artifact,
  }: ReviewOptions = {},
) {
  const root = `https://data.scienceimpacts.org/terminations/releases/${id}/`
  const sha256 = createHash('sha256')
    .update(file ?? '')
    .digest('hex')
  const compared = grant_diff.status === 'compared'
  const tables = compared ? { grant_changes: artifact ?? { path: CHANGES_PATH, sha256 } } : {}
  const manifest = {
    ...(id === REAL_CANDIDATE.id ? REAL_CANDIDATE.manifest : {}),
    release_id: id,
    grant_diff,
    artifacts: { tables },
  }
  const fetcher = vi.fn(async (url: RequestInfo | URL) => {
    if (url === `${root}manifest.json`) return new Response(JSON.stringify(manifest))
    if (url === root + CHANGES_PATH && file !== null) return new Response(file)
    return new Response('', { status: 404 })
  })
  render(<ReviewDifferences model={await loadReviewSummary(id, fetcher)} />)
  expect(fetcher).toHaveBeenCalledWith(
    `${root}manifest.json`,
    expect.objectContaining({ credentials: 'omit' }),
  )
  return fetcher
}

function expectUnavailable() {
  expect(screen.getByText(/grant-level comparison is unavailable/)).toBeInTheDocument()
  expect(
    screen.getByRole('region', { name: 'Grant counts and funding losses' }),
  ).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Grant changes' })).toBeNull()
  expect(screen.queryByText(/No grant changes were found/)).toBeNull()
}

it('renders the producer example as one restoration with exact release IDs, totals and field values', async () => {
  await review(example)
  const totals = within(screen.getByRole('region', { name: 'Grant counts and funding losses' }))
  expect(totals.getByText('synthetic-before')).toBeInTheDocument()
  expect(totals.getByText('synthetic-after')).toBeInTheDocument()
  expect(totals.getByText(/leaves Current but stays in Cumulative/)).toBeInTheDocument()
  expect(totals.getByText(/NIH totals count subaward records/)).toBeInTheDocument()
  const rows = totals
    .getAllByRole('row')
    .map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent))
  expect(rows.slice(1, 6)).toEqual([
    ['All agencies'],
    ['Current grants', '1', '0', '-1'],
    ['Current funding loss', '$120', '$0', '-$120'],
    ['Cumulative grants', '1', '1', '0'],
    ['Cumulative funding loss', '$120', '$120', '$0'],
  ])
  expect(screen.getByText('Modifications (1)')).toBeInTheDocument()
  const grant = within(screen.getByRole('row', { name: /NIH DEMO-001 Example University/ }))
  expect(grant.getByText('Before: terminated')).toBeInTheDocument()
  expect(grant.getByText('After: reinstated')).toBeInTheDocument()
  expect(grant.getByText('After: 2026-12-09')).toBeInTheDocument()
})

it('puts deletions first and counts matching IDs at different agencies separately', async () => {
  const grant = example.grants[0]
  const amount = { grants: 1, dollars: '120.01' }
  const added = { current: amount, cumulative: amount }
  await review({
    ...example,
    totals: {
      before: example.totals.before,
      after: { NIH: example.totals.before.NSF, NSF: added, combined: added },
    },
    counts: { deletions: 1, insertions: 1, modifications: 0 },
    grants: [
      {
        ...grant,
        category: 'insertion',
        agency: 'NSF',
        before: null,
        after: { ...grant.before, current_dollars: '120.01', cumulative_dollars: '120.01' },
        records: [
          {
            identity: { date_status: 'termination_date' },
            changes: [
              { field: 'date', before: null, after: '2026-12-08', delta: null },
              { field: 'status', before: null, after: 'terminated', delta: null },
              { field: 'total_loss', before: null, after: '120.01', delta: null },
              { field: 'org_name', before: null, after: 'Example University', delta: null },
            ],
          },
        ],
      },
      {
        ...grant,
        category: 'deletion',
        after: null,
        records: [
          {
            identity: { subgrant_id: 'A' },
            changes: [
              { field: 'full_award_number', before: 'DEMO-001-A', after: null, delta: null },
              { field: 'date_reinstated', before: null, after: null, delta: null },
              { field: 'current_loss', before: '120.00', after: null, delta: null },
            ],
          },
        ],
      },
    ],
  })
  expect(screen.getByText('Insertions (1)')).toBeInTheDocument()
  expect(screen.getByText('Deletions (1)')).toBeInTheDocument()
  expect(screen.getAllByText('+$0.01')).toHaveLength(2)
  const [, deleted, inserted] = within(
    screen.getByRole('table', { name: 'Changed grants' }),
  ).getAllByRole('row')
  expect(deleted).toHaveTextContent('NIH DEMO-001')
  expect(deleted).toHaveTextContent('Before: $120')
  expect(deleted).toHaveTextContent('Subgrant A')
  expect(deleted).toHaveTextContent('Before: DEMO-001-A')
  expect(deleted).toHaveTextContent('Before: Not recorded')
  expect(inserted).toHaveTextContent('NSF DEMO-001')
  expect(inserted).toHaveTextContent('Termination event')
  expect(inserted).toHaveTextContent('After: 2026-12-08')
  expect(inserted).toHaveTextContent('After: $120.01')
})

it('keeps missing dollar amounts distinct from zero in totals and grant details', async () => {
  const grant = example.grants[0]
  const before = example.totals.before
  const missing = { ...before.NIH, current: { grants: 1, dollars: null } }
  await review({
    ...example,
    totals: { ...example.totals, before: { ...before, NIH: missing, combined: missing } },
    grants: [{ ...grant, before: { ...grant.before, current_dollars: null } }],
  })
  expect(
    screen.getAllByRole('row', { name: 'Current funding loss Unavailable $0 Unavailable' }),
  ).toHaveLength(2)
  expect(screen.getByText('After: $0').closest('li')).toHaveTextContent('Before: Not recorded')
})

it('shows a finished empty comparison as zero', async () => {
  await review({
    ...example,
    totals: { ...example.totals, before: example.totals.after },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText('Deletions (0)')).toBeInTheDocument()
  expect(screen.getByText(NO_CHANGES)).toBeInTheDocument()
  expect(screen.queryByText(/Totals changed/)).toBeNull()
})

it.each([
  ['NIH', 'current', { grants: 0, dollars: '0.00' }],
  ['NSF', 'cumulative', { grants: 2, dollars: '120.00' }],
  ['combined', 'current', { grants: 1, dollars: '120.50' }],
  ['combined', 'cumulative', { grants: 1, dollars: '119.50' }],
])('warns when %s %s totals change but no grants are listed', async (agency, scope, changed) => {
  const before = { NIH: null, NSF: null, combined: null, [agency]: example.totals.before.NIH }
  const after = { ...before, [agency]: { ...example.totals.before.NIH, [scope]: changed } }
  await review({
    ...example,
    totals: { before, after },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText(TOTALS_ONLY)).toBeInTheDocument()
  expect(screen.queryByText(NO_CHANGES)).toBeNull()
  expect(screen.getByText('Deletions (0)')).toBeInTheDocument()
})

it.each(['current', 'cumulative'])(
  'warns when NSF %s totals change but only an NIH grant is listed',
  async (scope) => {
    const before = {
      current: { grants: 3, dollars: '500.00' },
      cumulative: { grants: 5, dollars: '900.00' },
    }
    const after = { ...before, [scope]: { grants: 4, dollars: '700.00' } }
    await review({
      ...example,
      totals: {
        before: { NIH: one, NSF: before, combined: null },
        after: { NIH: example.totals.after.NIH, NSF: after, combined: null },
      },
    })
    expect(screen.getByText(/^NSF totals changed, but no individual NSF grant/)).toBeInTheDocument()
    expect(screen.queryByText(/NIH totals changed/)).toBeNull()
    expect(screen.getByRole('rowheader', { name: /NIH DEMO-001/ })).toBeInTheDocument()
  },
)

it('does not warn about an agency whose totals are unchanged or whose grants are listed', async () => {
  await review(example)
  expect(screen.getByText('Modifications (1)')).toBeInTheDocument()
  expect(screen.queryByText(/totals changed/i)).toBeNull()
})

it('keeps known candidate totals without turning a missing baseline into zero', async () => {
  await review({
    ...example,
    baseline_release_id: null,
    totals: { before: null, after: { ...example.totals.after, combined: null, NSF: null } },
    status: 'not_available',
    reason: 'public_baseline_unavailable',
    counts: null,
    grants: null,
  })
  expect(screen.getByText(/grant-level comparison is unavailable/)).toBeInTheDocument()
  expect(
    screen.getAllByRole('row', { name: 'Current grants Unavailable 0 Unavailable' }),
  ).toHaveLength(1)
  expect(
    screen.getAllByRole('row', { name: 'Current grants Unavailable Unavailable Unavailable' }),
  ).toHaveLength(2)
  expect(screen.queryByRole('region', { name: 'Grant changes' })).toBeNull()
})

const restoration = example.grants[0]
const unchanged = { before: example.totals.before, after: example.totals.before }

it('shows a record-only modification even when grant totals stay fixed', async () => {
  await review({
    ...example,
    totals: unchanged,
    grants: [{ ...restoration, after: restoration.before }],
  })
  expect(screen.getByText('After: reinstated')).toBeInTheDocument()
})

it('shows a removed NIH subgrant without unchanged or empty record details', async () => {
  const records = [
    {
      identity: { subgrant_id: 'A' },
      changes: [
        { field: 'full_award_number', before: 'DEMO-001-A', after: null },
        { field: 'date_reinstated', before: null, after: null },
      ],
    },
    { identity: { subgrant_id: 'B' }, changes: [] },
  ]
  await review({
    ...example,
    totals: unchanged,
    grants: [{ ...restoration, after: restoration.before, records }],
  })
  expect(screen.getByText('Before: DEMO-001-A')).toBeInTheDocument()
  expect(screen.queryByText('Restoration date')).toBeNull()
  expect(screen.queryByText('Subgrant B')).toBeNull()
})

it('shows an added NSF restoration event without unchanged fields', async () => {
  const records = [
    {
      identity: { date_status: 'reinstatement_date' },
      changes: [
        { field: 'date', before: null, after: '2026-12-09' },
        { field: 'total_loss', before: null, after: null },
      ],
    },
  ]
  const swap = ({ NIH, NSF, combined }: typeof example.totals.before) => ({
    NIH: NSF,
    NSF: NIH,
    combined,
  })
  await review({
    ...example,
    totals: { before: swap(example.totals.before), after: swap(example.totals.after) },
    grants: [{ ...restoration, agency: 'NSF', records }],
  })
  expect(screen.getByText('Restoration event')).toBeInTheDocument()
  expect(screen.getByText('After: 2026-12-09')).toBeInTheDocument()
  expect(screen.queryByText('Total funding loss')).toBeNull()
})

const zero = example.totals.before.NSF
const emptySide = { NIH: zero, NSF: zero, combined: zero }
const unknownSide = { NIH: null, NSF: null, combined: null }
const one = example.totals.before.NIH

const nihOnly = { NIH: one, NSF: null, combined: one }

const nsfOnly = { NIH: null, NSF: one, combined: one }
const twoGrants = { grants: 2, dollars: '240.00' }
const partialRestoration = {
  NIH: example.totals.after.NIH,
  NSF: null,
  combined: { current: one.current, cumulative: twoGrants },
}

it.each([
  [
    { NIH: one, NSF: example.totals.after.NIH, combined: partialRestoration.combined },
    partialRestoration,
  ],
  [example.totals.before, partialRestoration],
  [partialRestoration, example.totals.before],
  [nihOnly, partialRestoration],
  [partialRestoration, nihOnly],
  [example.totals.before, { ...nihOnly, combined: partialRestoration.combined }],
])('warns when partial totals require an unlisted NSF grant change ($#)', async (before, after) => {
  await review({ ...example, totals: { before, after } })
  expect(screen.getByText(/^NSF totals changed/)).toBeInTheDocument()
  expect(screen.queryByText(/^NIH totals changed/)).toBeNull()
  expect(screen.getByRole('rowheader', { name: /NIH DEMO-001/ })).toBeInTheDocument()
})

it.each(['current', 'cumulative'] as const)(
  'checks unlisted NIH %s cents against the combined total without filling missing amounts',
  async (scope) => {
    const before = { NIH: one, NSF: one, combined: { current: twoGrants, cumulative: twoGrants } }
    const after = {
      ...before,
      NIH: null,
      combined: { ...before.combined, [scope]: { grants: 2, dollars: '240.02' } },
    }
    await review({
      ...example,
      totals: { before, after },
      grants: [{ ...restoration, agency: 'NSF', records: [] }],
    })
    expect(screen.getByText(/^NIH totals changed/)).toBeInTheDocument()
    expect(
      screen.getByRole('row', { name: /Current grants 1 Unavailable Unavailable/ }),
    ).toBeInTheDocument()
  },
)

it('allows an unchanged unlisted agency within the rounding tolerance of both releases', async () => {
  const before = { ...nihOnly, combined: { current: twoGrants, cumulative: twoGrants } }
  const after = {
    ...before,
    combined: { ...before.combined, current: { grants: 2, dollars: '240.02' } },
  }
  await review({ ...example, totals: { before, after } })
  expect(screen.getByText('Modifications (1)')).toBeInTheDocument()
  expect(screen.queryByText(/totals changed/i)).toBeNull()
})

it.each([
  [nihOnly, nsfOnly],
  [nsfOnly, nihOnly],
  [nihOnly, { ...unknownSide, NSF: example.totals.after.NIH }],
  ...(['current', 'cumulative'] as const).flatMap((scope) => {
    const partial = { ...unknownSide, NIH: { ...one, [scope]: { grants: 1, dollars: '120.02' } } }
    const combined = { ...unknownSide, combined: one }
    return [[partial, combined], [combined, partial]] satisfies [unknown, unknown][]
  }),
])('warns when partial totals cannot describe one unchanged release ($#)', async (before, after) => {
  await review({
    ...example,
    totals: { before, after },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText(TOTALS_ONLY)).toBeInTheDocument()
  expect(screen.queryByText(NO_CHANGES)).toBeNull()
})

it('validates compatible partial releases without filling missing agency values', async () => {
  await review({
    ...example,
    totals: { before: nihOnly, after: { ...unknownSide, NSF: zero } },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText(/No grant changes were found/)).toBeInTheDocument()
  expect(
    screen.getAllByRole('row', { name: 'Current grants 1 Unavailable Unavailable' }),
  ).toHaveLength(2)
  expect(
    screen.getByRole('row', { name: 'Current grants Unavailable 0 Unavailable' }),
  ).toBeInTheDocument()
})

it.each([
  { NIH: one, NSF: null, combined: zero },
  { NIH: null, NSF: example.totals.after.NIH, combined: one },
  { NIH: one, NSF: null, combined: { ...one, cumulative: { grants: 1, dollars: '120.02' } } },
  { NIH: null, NSF: one, combined: { ...one, current: { grants: 1, dollars: '119.98' } } },
])('rejects impossible partial agency totals even without grant changes ($#)', async (side) => {
  await review({
    ...example,
    totals: { before: side, after: side },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('rejects candidate totals smaller than NSF even without a baseline', async () => {
  await review({
    ...example,
    baseline_release_id: null,
    totals: { before: null, after: { NIH: null, NSF: one, combined: zero } },
    status: 'not_available',
    reason: 'public_baseline_unavailable',
    counts: null,
    grants: null,
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('allows a negative funding remainder without displaying inferred NSF totals', async () => {
  const two = { grants: 2, dollars: '100.00' }
  const side = { NIH: one, NSF: null, combined: { current: two, cumulative: two } }
  await review({
    ...example,
    totals: { before: side, after: side },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(
    screen.getByRole('row', { name: 'Current funding loss Unavailable Unavailable Unavailable' }),
  ).toBeInTheDocument()
})

describe.each([
  ['NIH', 'current'],
  ['NIH', 'cumulative'],
  ['NSF', 'current'],
  ['NSF', 'cumulative'],
])('with unknown funding for zero %s %s grants', (agency, scope) => {
  const load = (dollars: string) => {
    const side = {
      NIH: one,
      NSF: one,
      [agency]: { ...zero, [scope]: { grants: 0, dollars: null } },
      combined: { ...one, [scope]: { grants: 1, dollars } },
    }
    return review({
      ...example,
      totals: { before: side, after: side },
      counts: { ...example.counts, modifications: 0 },
      grants: [],
    })
  }

  it('accepts a one-cent rounding gap', async () => {
    await load('120.01')
    expect(screen.getByText(NO_CHANGES)).toBeInTheDocument()
  })

  it('rejects a two-cent mismatch', async () => {
    await load('120.02')
    expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  })
})

it.each([
  { records: [] },
  { records: [{ identity: { subgrant_id: null }, changes: [] }] },
  {
    records: [
      {
        identity: { subgrant_id: null },
        changes: [{ field: 'current_status', before: 'terminated', after: 'terminated' }],
      },
    ],
  },
])('rejects a no-op modification with unchanged restoration totals ($#)', async ({ records }) => {
  await review({
    ...example,
    totals: unchanged,
    grants: [{ ...restoration, after: restoration.before, records }],
  })
  expectUnavailable()
})

it('rejects a penny attributed to a restored grant', async () => {
  const after = { ...restoration.after, current_dollars: '0.01' }
  await review({ ...example, grants: [{ ...restoration, after }] })
  expectUnavailable()
})

it.each(['current_dollars', 'cumulative_dollars'])(
  'rejects nonzero excluded %s independently of available totals',
  async (field) => {
    const before = {
      ...restoration.after,
      cumulative: false,
      cumulative_dollars: '0.00',
      [field]: '-0.01',
    }
    await review({
      ...example,
      totals: { ...example.totals, before: unknownSide },
      grants: [{ ...restoration, before }],
    })
    expectUnavailable()
  },
)

it('rejects nonzero funding for zero NSF grants without a comparison', async () => {
  const NSF = { ...zero, cumulative: { grants: 0, dollars: '0.01' } }
  await review({
    ...example,
    baseline_release_id: null,
    totals: { before: null, after: { ...unknownSide, NSF } },
    status: 'not_available',
    reason: 'public_baseline_unavailable',
    counts: null,
    grants: null,
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Grant counts and funding losses' })).toBeNull()
})

it('preserves unknown funding for a restored grant and zero Current grants', async () => {
  const missing = { ...example.totals.after.NIH, current: { grants: 0, dollars: null } }
  const after = { ...restoration.after, current_dollars: null }
  await review({
    ...example,
    totals: { ...example.totals, after: { ...emptySide, NIH: missing, combined: missing } },
    grants: [{ ...restoration, after }],
  })
  expect(
    screen.getAllByRole('row', { name: 'Current funding loss $120 Unavailable Unavailable' }),
  ).toHaveLength(2)
  expect(screen.getByText('After: Not recorded')).toBeInTheDocument()
})

it('keeps unchanged grants and their funding in the displayed release totals', async () => {
  const two = { grants: 2, dollars: '150.00' }
  const before = { current: two, cumulative: two }
  const after = { current: { grants: 1, dollars: '30.00' }, cumulative: two }
  await review({
    ...example,
    totals: {
      before: { ...emptySide, NIH: before, combined: before },
      after: { ...emptySide, NIH: after, combined: after },
    },
  })
  expect(screen.getAllByRole('row', { name: 'Current funding loss $150 $30 -$120' })).toHaveLength(
    2,
  )
})

it.each([
  ['NIH', 'insertion'],
  ['NIH', 'deletion'],
  ['NSF', 'insertion'],
  ['NSF', 'deletion'],
])('rejects %s %s records with values on the absent side', async (agency, category) => {
  const insertion = category === 'insertion'
  const present = { ...emptySide, [agency]: one, combined: one }
  const event = {
    identity: { date_status: 'termination_date' },
    changes: [{ field: 'total_loss', before: '0.00', after: '120.00' }],
  }
  await review({
    ...example,
    totals: insertion ? { before: emptySide, after: present } : { before: present, after: emptySide },
    counts: { modifications: 0, insertions: insertion ? 1 : 0, deletions: insertion ? 0 : 1 },
    grants: [
      {
        ...restoration,
        agency,
        category,
        before: insertion ? null : restoration.before,
        after: insertion ? restoration.before : null,
        records: agency === 'NIH' ? restoration.records : [event],
      },
    ],
  })
  expectUnavailable()
})

it('accepts totals that are not the sum of the changed grants', async () => {
  const before = { grants: 3, dollars: '300.00' }
  const after = { grants: 1, dollars: '180.01' }
  const side = (total: typeof before) => ({
    ...emptySide,
    NIH: { current: total, cumulative: total },
    combined: { current: total, cumulative: total },
  })
  // One NIH award whose two subaward records both left, with a one-cent rounding gap.
  await review({
    ...example,
    totals: { before: side(before), after: side(after) },
    counts: { modifications: 0, insertions: 0, deletions: 1 },
    grants: [
      {
        ...restoration,
        category: 'deletion',
        after: null,
        records: ['A', 'B'].map((subgrant_id) => ({
          identity: { subgrant_id },
          changes: [{ field: 'current_loss', before: '60.00', after: null }],
        })),
      },
    ],
  })
  expect(screen.getByText('Deletions (1)')).toBeInTheDocument()
  expect(screen.getAllByRole('row', { name: 'Current grants 3 1 -2' })).toHaveLength(2)
})

const combinedOf = (grants: number, dollars: string) => {
  const side = { NIH: one, NSF: one, combined: { ...one, cumulative: { grants, dollars } } }
  side.combined.current = { grants: 2, dollars: '240.00' }
  return { ...example, totals: { before: side, after: side } }
}

it.each(['239.99', '240.00', '240.01'])('accepts combined dollars of %s', async (dollars) => {
  await review(combinedOf(2, dollars))
  expect(screen.getByText('Modifications (1)')).toBeInTheDocument()
})

it.each([
  [2, '239.98'],
  [2, '240.02'],
  [3, '240.00'],
])('rejects combined totals of %s grants and %s dollars', async (grants, dollars) => {
  await review(combinedOf(grants, dollars))
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it.each([
  ['missing file', { file: null }],
  ['checksum mismatch', { artifact: { path: CHANGES_PATH, sha256: '0'.repeat(64) } }],
  ['missing checksum', { artifact: { path: CHANGES_PATH } }],
  ['missing entry', { artifact: {} }],
  ['malformed JSON', { file: '[' }],
  ['a file that is not a list', { file: '{}' }],
  ['an empty list despite counted changes', { file: '[]' }],
])('shows the comparison as unavailable for %s', async (_, options) => {
  await review(example, options)
  expectUnavailable()
})

it('does not request a rows file from any other path', async () => {
  const fetcher = await review(example, { artifact: { path: '../x.json', sha256: '0'.repeat(64) } })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expectUnavailable()
})

it.each([
  { counts: { ...example.counts, modifications: 2 } },
  {
    grants: [...example.grants, ...example.grants],
    counts: { ...example.counts, modifications: 2 },
  },
  { grants: [{ ...restoration, agency: 'NIST' }] },
  { grants: [{ ...restoration, after: { ...restoration.after, cumulative: 'yes' } }] },
  {
    grants: [
      {
        ...restoration,
        records: [
          {
            identity: { subgrant_id: null },
            changes: [{ field: 'internal_note', before: null, after: 'not public' }],
          },
        ],
      },
    ],
  },
])('shows the comparison as unavailable for invalid rows ($#)', async (payload) => {
  await review({ ...example, ...payload })
  expectUnavailable()
  expect(screen.queryByText(/DEMO-001/)).toBeNull()
})

it.each([
  { candidate_release_id: 'wrong' },
  { baseline_release_id: REAL_CANDIDATE.id },
  { counts: { ...example.counts, modifications: '1' } },
  { totals: { before: null, after: null } },
])('rejects an invalid comparison independently of the original summary ($#)', async (payload) => {
  const id = REAL_CANDIDATE.id
  await review({ ...example, candidate_release_id: id, ...payload }, { id })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'At a glance' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Grant counts and funding losses' })).toBeNull()
})
