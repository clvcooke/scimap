import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import example from '@/lib/review-grant-diff.fixture.json'
import { loadReviewSummary } from '@/lib/review-summary'
import { REAL_CANDIDATE } from '@/lib/review-summary.fixture'
import { ReviewDifferences } from './ReviewDifferences'

afterEach(cleanup)

async function review(grant_diff: unknown, id = example.candidate_release_id) {
  const manifest = {
    ...(id === REAL_CANDIDATE.id ? REAL_CANDIDATE.manifest : {}),
    release_id: id,
    grant_diff,
  }
  const fetcher = vi.fn(async () => new Response(JSON.stringify(manifest)))
  render(<ReviewDifferences model={await loadReviewSummary(id, fetcher)} />)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(fetcher).toHaveBeenCalledWith(
    `https://data.scienceimpacts.org/terminations/releases/${id}/manifest.json`,
    expect.objectContaining({ credentials: 'omit' }),
  )
}

it('renders the producer example as one restoration with exact release IDs, totals and field values', async () => {
  await review(example)
  const totals = within(screen.getByRole('region', { name: 'Grant counts and funding losses' }))
  expect(totals.getByText('synthetic-before')).toBeInTheDocument()
  expect(totals.getByText('synthetic-after')).toBeInTheDocument()
  expect(totals.getByText(/leaves Current but stays in Cumulative/)).toBeInTheDocument()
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
  expect(screen.getByText(/No grant changes were found/)).toBeInTheDocument()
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
const unknownFunding = { grants: 1, dollars: null }
const extraCent = { grants: 1, dollars: '120.01' }

it.each([
  ['NIH', 'current'],
  ['NIH', 'cumulative'],
  ['NSF', 'current'],
  ['NSF', 'cumulative'],
])(
  'rejects a penny mismatch despite unknown funding for zero %s %s grants',
  async (agency, scope) => {
    const side = {
      NIH: one,
      NSF: one,
      [agency]: { ...zero, [scope]: { grants: 0, dollars: null } },
      combined: { ...one, [scope]: extraCent },
    }
    await review({
      ...example,
      totals: { before: side, after: side },
      counts: { ...example.counts, modifications: 0 },
      grants: [],
    })
    expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  },
)

it.each([
  { before: nihOnly, after: nsfOnly },
  { before: nsfOnly, after: nihOnly },
  {
    before: { ...nihOnly, combined: null },
    after: { ...unknownSide, combined: example.totals.after.combined },
  },
  {
    before: { ...unknownSide, combined: zero },
    after: { ...unknownSide, NSF: example.totals.after.NIH },
  },
  {
    before: { ...nihOnly, NIH: { ...one, current: unknownFunding } },
    after: { ...unknownSide, NIH: { ...one, current: extraCent } },
  },
  {
    before: { ...unknownSide, combined: { ...one, cumulative: extraCent } },
    after: { ...nsfOnly, combined: { ...one, cumulative: unknownFunding } },
  },
])('rejects incompatible unchanged grants split across partial releases ($#)', async (totals) => {
  await review({ ...example, totals, counts: { ...example.counts, modifications: 0 }, grants: [] })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  expect(screen.queryByText(/No grant changes were found/)).toBeNull()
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
  { NIH: one, NSF: null, combined: { ...one, cumulative: { grants: 1, dollars: '120.01' } } },
])('rejects impossible partial agency totals even without grant changes ($#)', async (side) => {
  await review({
    ...example,
    totals: { before: side, after: side },
    counts: { ...example.counts, modifications: 0 },
    grants: [],
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('rejects an NIH change when NSF already accounts for every combined grant', async () => {
  const side = { NIH: null, NSF: one, combined: one }
  await review({
    ...example,
    totals: { before: side, after: side },
    grants: [{ ...restoration, after: restoration.before }],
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
  expect(screen.getByText(/No grant changes were found/)).toBeInTheDocument()
})

it.each([
  { before: emptySide, after: emptySide },
  { before: { ...unknownSide, NIH: example.totals.after.NIH }, after: unknownSide },
  { before: unknownSide, after: { ...unknownSide, combined: zero } },
])('rejects a record-only change exceeding a known grant count ($#)', async (totals) => {
  await review({
    ...example,
    totals,
    grants: [{ ...restoration, after: restoration.before }],
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('rejects offsetting NSF insertions and deletions with zero cumulative grants', async () => {
  const side = { ...unknownSide, NSF: zero }
  const grant = { agency: 'NSF', records: [] }
  await review({
    ...example,
    totals: { before: side, after: side },
    counts: { modifications: 0, insertions: 1, deletions: 1 },
    grants: [
      { ...grant, grant_id: 'A', category: 'deletion', before: restoration.after, after: null },
      { ...grant, grant_id: 'B', category: 'insertion', before: null, after: restoration.after },
    ],
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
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
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it.each([
  { grants: [], counts: { ...example.counts, modifications: 0 } },
  { grants: [{ ...restoration, after: { ...restoration.after, current_dollars: '0.01' } }] },
  { grants: [{ ...restoration, after: { ...restoration.after, cumulative_dollars: '0.00' } }] },
  { grants: [{ ...restoration, after: { ...restoration.after, cumulative: false } }] },
  { grants: [{ ...restoration, agency: 'NSF', records: [] }] },
  { candidate_release_id: 'wrong' },
  {
    grants: [
      {
        ...example.grants[0],
        records: [
          {
            identity: { subgrant_id: null },
            changes: [{ field: 'internal_note', before: null, after: 'not public' }],
          },
        ],
      },
    ],
  },
  { counts: { ...example.counts, modifications: 2 } },
  {
    grants: [...example.grants, ...example.grants],
    counts: { ...example.counts, modifications: 2 },
  },
  { totals: { before: null, after: null } },
])('rejects an invalid comparison independently of the original summary ($#)', async (payload) => {
  await review(
    { ...example, candidate_release_id: REAL_CANDIDATE.id, ...payload },
    REAL_CANDIDATE.id,
  )
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'At a glance' })).toBeInTheDocument()
  expect(screen.queryByText(/DEMO-001/)).toBeNull()
  expect(screen.queryByRole('region', { name: 'Grant counts and funding losses' })).toBeNull()
})

it('rejects a penny attributed to a restored grant even when Current totals agree', async () => {
  const totals = structuredClone(example.totals)
  totals.after.NIH.current.dollars = '0.01'
  totals.after.combined.current.dollars = '0.01'
  const after = { ...restoration.after, current_dollars: '0.01' }
  await review({ ...example, totals, grants: [{ ...restoration, after }] })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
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
    expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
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

it('rejects a penny left over after accounting for every Current grant on both sides', async () => {
  const totals = structuredClone(example.totals)
  for (const agency of ['NIH', 'combined'] as const) {
    totals.before[agency].current.dollars = '120.01'
    totals.after[agency].current.dollars = '0.01'
  }
  await review({ ...example, totals })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('rejects a Current grant when the only Cumulative grant was already restored', async () => {
  await review({
    ...example,
    totals: unchanged,
    grants: [{ ...restoration, before: restoration.after }],
  })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})

it('checks fully accounted Cumulative dollars even without baseline agency totals', async () => {
  const cumulative = { grants: 1, dollars: '120.01' }
  const after = { ...unknownSide, NIH: { ...example.totals.after.NIH, cumulative } }
  await review({ ...example, totals: { before: unknownSide, after } })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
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

it('rejects combined totals a cent high on both sides despite a correct net change', async () => {
  const totals = structuredClone(example.totals)
  totals.before.combined.current.dollars = '120.01'
  totals.after.combined.current.dollars = '0.01'
  await review({ ...example, totals })
  expect(screen.getByText(/grant-level comparison .* could not be read/)).toBeInTheDocument()
})
