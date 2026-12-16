import { describe, expect, it, vi } from 'vitest'
import {
  agencyReviews,
  agencyStateSentence,
  columnChangeText,
  comparedWeeks,
  fieldChangeText,
  formatSignedPercent,
  loadReviewSummary,
  parseReviewSummary,
  referenceLabel,
  unnamedColumnText,
} from './review-summary'
import { releaseManifestUrl } from './termination-release-url'
import { REAL_CANDIDATE, REAL_CANDIDATE_ID, SYNTHETIC_NAMED_FIELDS } from './review-summary.fixture'

const RELEASE_ID = '2026-11-24-daily-example'
const SCRIPT = '<script>alert(1)</script>'

function manifest(summary: unknown, releaseId = RELEASE_ID, extra?: Record<string, unknown>) {
  return {
    schema_version: 1,
    release_id: releaseId,
    status: 'candidate',
    as_of: '2026-11-24',
    reporting_week: '2026-11-20',
    validation: { status: 'passed', warnings: ['drift_from_reference'] },
    review_summary: summary,
    scientific_report: { problems: [SCRIPT], grants: [{ org_name: 'Secret Lab' }] },
    ...extra,
  }
}

function summaryPayload(extra?: Record<string, unknown>) {
  return {
    schema_version: 1,
    release_id: RELEASE_ID,
    reference: 'approved-reference',
    as_of: '2026-11-24',
    comparison_week: '2026-10-23',
    comparisons: [
      { agency: 'nih', status: 'compared' },
      { agency: 'nsf', status: 'compared' },
    ],
    source_checks_recorded: true,
    source_files: [
      { source: 'nih', required_check: 'passed', column_change: 'removed', detail: SCRIPT },
      { source: 'nsf', required_check: 'passed', column_change: 'removed' },
    ],
    changes: [
      {
        agency: 'nih',
        measure: 'current_loss',
        change: -0.02,
        previous: 100_000_000,
        current: 98_000_000,
        label: SCRIPT,
      },
      { agency: 'nih', measure: 'overall_loss', change: 0.024 },
    ],
    note: SCRIPT,
    ...extra,
  }
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  )
}

function parsed(extra?: Record<string, unknown>) {
  const summary = parseReviewSummary(summaryPayload(extra), RELEASE_ID)
  if (!summary) throw new Error('summary did not parse')
  return summary
}

describe('review summary reader', () => {
  it('reads the summary the merged producer returns for the real November 24 candidate', () => {
    const real = REAL_CANDIDATE.manifest!.review_summary
    const summary = parseReviewSummary(real, REAL_CANDIDATE_ID)
    expect(summary).toBeDefined()
    const [nih, nsf] = agencyReviews(summary!)
    expect(nih.state).toBe('changed')
    expect(nih.changes).toHaveLength(6)
    expect(nih.week).toBe('2026-10-23')
    expect(nsf.state).toBe('no-significant-change')
    expect(agencyStateSentence(nsf)).toBe('No NSF total changed by more than 0.1%.')
    expect(columnChangeText(nih.source!)).toBe('Columns were removed.')
    expect(unnamedColumnText(nih.source!)).toBe(
      'Which columns changed was not included, so the effect on the analysis is not assessed.',
    )
  })

  it('never calls the reference approved', () => {
    expect(referenceLabel(parsed())).toBe('The reference output recorded by the run')
    expect(referenceLabel(parsed({ reference: 'unspecified' }))).toBe(
      'A reference output the run did not identify',
    )
    expect(referenceLabel(parsed())).not.toMatch(/approved/i)
  })

  it('signs changes and keeps small ones distinct from the 0.1% threshold', () => {
    expect(formatSignedPercent(-0.020181)).toBe('-2.0%')
    expect(formatSignedPercent(0.024)).toBe('+2.4%')
    expect(formatSignedPercent(-0.001408)).toBe('-0.14%')
    expect(formatSignedPercent(11.5)).toBe('+1,150.0%')
  })

  it('drops report text, grant rows, and markup while keeping provided totals', () => {
    const summary = parsed()
    expect(summary.changes[0].previous).toBe(100_000_000)
    expect(summary.changes[1].previous).toBeUndefined()
    const encoded = JSON.stringify(summary)
    expect(encoded).not.toContain('script')
    expect(encoded).not.toContain('Secret')
    expect(encoded).not.toContain('grant')
  })

  it('rejects rows that are not on the allowlist or that contradict the comparison', () => {
    const extraMeasure = summaryPayload()
    extraMeasure.changes.push({ agency: 'nih', measure: 'grant_count', change: -2 } as never)
    expect(parseReviewSummary(extraMeasure, RELEASE_ID)).toBeUndefined()

    const duplicate = summaryPayload()
    duplicate.changes.push({ agency: 'nih', measure: 'overall_loss', change: 0.03 } as never)
    expect(parseReviewSummary(duplicate, RELEASE_ID)).toBeUndefined()

    const notCompared = summaryPayload({
      comparisons: [
        { agency: 'nih', status: 'not_recorded' },
        { agency: 'nsf', status: 'compared' },
      ],
    })
    expect(parseReviewSummary(notCompared, RELEASE_ID)).toBeUndefined()

    const duplicateSource = summaryPayload({
      source_files: [
        { source: 'nih', required_check: 'passed', column_change: 'none' },
        { source: 'nih', required_check: 'passed', column_change: 'none' },
      ],
    })
    expect(parseReviewSummary(duplicateSource, RELEASE_ID)).toBeUndefined()
  })

  it('names only allowlisted source fields with a stated effect', () => {
    const summary = parseReviewSummary(
      SYNTHETIC_NAMED_FIELDS.manifest!.review_summary,
      SYNTHETIC_NAMED_FIELDS.id,
    )
    const nih = agencyReviews(summary!)[0].source!
    expect(nih.fields.map((field) => field.name)).toEqual([
      'org_country',
      'topics',
      'restoration_indicators',
    ])
    expect(nih.fields.map(fieldChangeText)).toEqual([
      'Removed; affects the analysis: the analysis reads this field.',
      'Added; does not affect the analysis: the analysis does not read this field.',
      'Added; effect on the analysis not assessed.',
    ])
    expect(unnamedColumnText(nih)).toBe(
      '1 other column changed without a public name; effect on the analysis not assessed.',
    )

    const withField = (field: Record<string, unknown>, columnChange = 'added_and_removed') =>
      parseReviewSummary(
        summaryPayload({
          source_files: [
            {
              source: 'nih',
              required_check: 'passed',
              column_change: columnChange,
              fields: [field],
            },
          ],
        }),
        RELEASE_ID,
      )
    expect(withField({ name: 'topics', change: 'added', impact: 'not_assessed' })).toBeDefined()
    // A name outside the allowlist, including markup, makes the summary unreadable.
    expect(
      withField({ name: 'Example University', change: 'added', impact: 'used' }),
    ).toBeUndefined()
    expect(withField({ name: SCRIPT, change: 'added', impact: 'used' })).toBeUndefined()
    // NSF names are checked against the NSF list.
    expect(
      parseReviewSummary(
        summaryPayload({
          source_files: [
            {
              source: 'nsf',
              required_check: 'passed',
              column_change: 'added',
              fields: [{ name: 'topics', change: 'added', impact: 'not_assessed' }],
            },
          ],
        }),
        RELEASE_ID,
      ),
    ).toBeUndefined()
    // A field the analysis requires cannot be called unused.
    expect(
      withField({ name: 'org_country', change: 'removed', impact: 'not_used' }),
    ).toBeUndefined()
    // Fields must agree with the column change category.
    expect(
      withField({ name: 'topics', change: 'removed', impact: 'used' }, 'added'),
    ).toBeUndefined()
    expect(withField({ name: 'topics', change: 'added', impact: 'used' }, 'none')).toBeUndefined()
    expect(
      withField({ name: 'topics', change: 'added', impact: 'used' }, 'not_compared'),
    ).toBeUndefined()
  })

  it('keeps a missing source baseline distinct from no column change', () => {
    const summary = parsed({
      source_files: [
        { source: 'nih', required_check: 'passed', column_change: 'not_compared' },
        { source: 'nsf', required_check: 'passed', column_change: 'none' },
      ],
    })
    const [nih, nsf] = agencyReviews(summary)
    expect(columnChangeText(nih.source!)).toBe(
      'Columns were not compared: the run had no earlier copy of this file to compare with.',
    )
    expect(columnChangeText(nsf.source!)).toBe('No column changes were reported.')
    expect(unnamedColumnText(nih.source!)).toBeUndefined()
  })

  it('says which agency was not compared instead of saying nothing moved', () => {
    const summary = parsed({
      changes: [],
      comparisons: [
        { agency: 'nih', status: 'incomplete' },
        { agency: 'nsf', status: 'not_recorded' },
      ],
    })
    const [nih, nsf] = agencyReviews(summary)
    expect(nih.state).toBe('incomplete')
    expect(agencyStateSentence(nih)).toContain('Some NIH figures could not be read')
    expect(nsf.state).toBe('not-compared')
    expect(nsf.week).toBeUndefined()
    expect(agencyStateSentence(nsf)).toBe(
      'NSF totals were not compared with the reference in this summary. This is not the same as no change.',
    )
    // An agency missing from the comparisons is not compared either.
    const missing = parsed({ changes: [], comparisons: [{ agency: 'nih', status: 'compared' }] })
    expect(agencyReviews(missing)[1].state).toBe('not-compared')
  })

  it('gives no comparison week to an agency that was not compared', () => {
    const mixed = parsed({
      comparisons: [
        { agency: 'nih', status: 'compared', week: '2026-10-23' },
        { agency: 'nsf', status: 'not_recorded', week: '2026-10-16' },
      ],
    })
    const reviews = agencyReviews(mixed)
    expect(reviews.map((review) => review.week)).toEqual(['2026-10-23', undefined])
    expect(comparedWeeks(reviews)).toEqual(['2026-10-23'])

    const onlyUncompared = parsed({
      comparison_week: undefined,
      changes: [],
      comparisons: [{ agency: 'nsf', status: 'not_recorded', week: '2026-10-16' }],
    })
    expect(comparedWeeks(agencyReviews(onlyUncompared))).toEqual([])
  })

  it('keeps a per-agency comparison week when the agencies differ', () => {
    const summary = parsed({
      comparison_week: undefined,
      comparisons: [
        { agency: 'nih', status: 'compared', week: '2026-10-23' },
        { agency: 'nsf', status: 'compared', week: '2026-10-16' },
      ],
    })
    expect(agencyReviews(summary).map((review) => review.week)).toEqual([
      '2026-10-23',
      '2026-10-16',
    ])
    expect(
      parseReviewSummary(
        summaryPayload({
          comparisons: [{ agency: 'nih', status: 'compared', week: '2026-02-30' }],
        }),
        RELEASE_ID,
      ),
    ).toBeUndefined()
  })
})

describe('review summary loader', () => {
  it('accepts every release id the builder accepts, including long ones', async () => {
    const longId = `r${'a'.repeat(240)}`
    const fetcher = vi.fn(() =>
      jsonResponse({ schema_version: 1, release_id: longId, status: 'candidate' }),
    )
    await expect(loadReviewSummary(longId, fetcher)).resolves.toEqual({
      state: 'unavailable',
      releaseId: longId,
    })
  })

  it('does not request a manifest for an invalid id', async () => {
    const fetcher = vi.fn()
    await expect(loadReviewSummary('../secret', fetcher)).resolves.toEqual({ state: 'invalid' })
    await expect(loadReviewSummary('a/b', fetcher)).resolves.toEqual({ state: 'invalid' })
    await expect(loadReviewSummary('https://evil.example', fetcher)).resolves.toEqual({
      state: 'invalid',
    })
    expect(fetcher).not.toHaveBeenCalled()
    expect(releaseManifestUrl(RELEASE_ID)).toBe(
      `https://data.scienceimpacts.org/terminations/releases/${RELEASE_ID}/manifest.json`,
    )
  })

  it('shows an old manifest without a summary as unavailable', async () => {
    const fetcher = vi.fn(() =>
      jsonResponse({ schema_version: 1, release_id: RELEASE_ID, status: 'candidate' }),
    )
    await expect(loadReviewSummary(RELEASE_ID, fetcher)).resolves.toEqual({
      state: 'unavailable',
      releaseId: RELEASE_ID,
    })
  })

  it('reports not-found, identity mismatches, and unreadable summaries without their private text', async () => {
    const missing = vi.fn(() => Promise.resolve(new Response('missing zip', { status: 404 })))
    await expect(loadReviewSummary(RELEASE_ID, missing)).resolves.toEqual({ state: 'not-found' })

    const mismatch = vi.fn(() => jsonResponse(manifest(summaryPayload(), 'other-release')))
    await expect(loadReviewSummary(RELEASE_ID, mismatch)).resolves.toEqual({ state: 'error' })

    const array = vi.fn(() => jsonResponse([manifest(summaryPayload())]))
    await expect(loadReviewSummary(RELEASE_ID, array)).resolves.toEqual({ state: 'error' })

    const broken = vi.fn(() => jsonResponse(manifest({ schema_version: 1, note: SCRIPT })))
    await expect(loadReviewSummary(RELEASE_ID, broken)).resolves.toEqual({
      state: 'unreadable',
      releaseId: RELEASE_ID,
    })
  })

  it('refuses a summary whose cutoff belongs to another run', async () => {
    const otherRun = vi.fn(() =>
      jsonResponse(manifest(summaryPayload({ as_of: '2026-11-02' }), RELEASE_ID)),
    )
    await expect(loadReviewSummary(RELEASE_ID, otherRun)).resolves.toEqual({
      state: 'unreadable',
      releaseId: RELEASE_ID,
    })
  })

  it('takes the candidate dates from the manifest and loads nothing else', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(releaseManifestUrl(RELEASE_ID))
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      return new Response(JSON.stringify(manifest(summaryPayload())), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    const loaded = await loadReviewSummary(RELEASE_ID, fetcher)
    expect(loaded.state).toBe('ready')
    if (loaded.state === 'ready') {
      expect(loaded.candidate).toEqual({ asOf: '2026-11-24', reportingWeek: '2026-11-20' })
      expect(loaded.summary.changes).toHaveLength(2)
      expect(JSON.stringify(loaded)).not.toContain('script')
      expect(JSON.stringify(loaded)).not.toContain('Secret')
    }
    expect(fetcher).toHaveBeenCalledOnce()
  })
})
