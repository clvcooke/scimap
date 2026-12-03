import { describe, expect, it, vi } from 'vitest'
import {
  changesSummary,
  comparisonIntro,
  loadReviewSummary,
  parseReviewSummary,
  releaseManifestUrl,
  sourceSummary,
} from './review-summary'
import { OCTOBER_FIXTURE } from './review-summary.fixture'

const RELEASE_ID = '2026-11-24-daily-example'
const SCRIPT = '<script>alert(1)</script>'

function manifest(summary: unknown, releaseId = RELEASE_ID) {
  return {
    schema_version: 1,
    release_id: releaseId,
    status: 'candidate',
    validation: { status: 'passed', warnings: ['drift_from_reference'] },
    review_summary: summary,
    scientific_report: { problems: [SCRIPT], grants: [{ org_name: 'Secret Lab' }] },
  }
}

function summaryPayload(extra?: Record<string, unknown>) {
  return {
    schema_version: 1,
    release_id: RELEASE_ID,
    reference: 'approved-reference',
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

describe('review summary', () => {
  it('describes the October 23 shape in plain language', () => {
    expect(comparisonIntro(OCTOBER_FIXTURE)).toBe(
      'This candidate is compared with the approved reference for the week of October 23, 2026.',
    )
    expect(changesSummary(OCTOBER_FIXTURE)).toContain('NIH current loss is down about 2.0%.')
    expect(changesSummary(OCTOBER_FIXTURE)).toContain('NIH overall loss is up about 2.4%.')
    expect(changesSummary(OCTOBER_FIXTURE)).toContain(
      'No NSF aggregate measure moved enough to list.',
    )
    expect(changesSummary(OCTOBER_FIXTURE)).not.toContain('No NIH')
    expect(sourceSummary(OCTOBER_FIXTURE)).toEqual([
      'NIH source file: required checks passed, and columns were removed.',
      'NSF source file: required checks passed, and columns were removed.',
    ])
  })

  it('drops report text, grant rows, and markup while keeping provided totals', () => {
    const parsed = parseReviewSummary(summaryPayload(), RELEASE_ID)
    expect(parsed?.changes[0].previous).toBe(100_000_000)
    expect(parsed?.changes[1].previous).toBeUndefined()
    const encoded = JSON.stringify(parsed)
    expect(encoded).not.toContain('script')
    expect(encoded).not.toContain('Secret')
    expect(encoded).not.toContain('grant')
  })

  it('rejects a summary whose rows are not on the allowlist', () => {
    const payload = summaryPayload()
    payload.changes.push({
      agency: 'nih',
      measure: 'grant_count',
      change: -2,
      label: '4 grants',
    } as never)
    expect(parseReviewSummary(payload, RELEASE_ID)).toBeUndefined()
  })

  it('names an agency whose source checks were not recorded', () => {
    const parsed = parseReviewSummary(
      summaryPayload({
        source_files: [
          { source: 'nih', required_check: 'passed', column_change: 'none' },
          { source: 'nsf', required_check: 'not_recorded', column_change: 'not_recorded' },
        ],
      }),
      RELEASE_ID,
    )
    expect(sourceSummary(parsed!)).toEqual([
      'NIH source file: required checks passed, and no column changes were recorded.',
      'NSF source file: the required-check result was not included, and column changes were not included.',
    ])
  })

  it('keeps a summary readable when one change is very large', () => {
    const payload = summaryPayload()
    payload.changes.push({ agency: 'nsf', measure: 'current_loss', change: 11.5 } as never)
    const parsed = parseReviewSummary(payload, RELEASE_ID)
    expect(parsed?.changes).toHaveLength(3)
    expect(changesSummary(parsed!)).toContain('NSF current loss is up about 1,150.0%.')
    expect(changesSummary(parsed!)).toContain('NIH current loss is down about 2.0%.')
  })

  it('does not say nothing moved when an agency was not compared or could not be read', () => {
    const parsed = parseReviewSummary(
      summaryPayload({
        changes: [],
        comparisons: [
          { agency: 'nih', status: 'incomplete' },
          { agency: 'nsf', status: 'not_recorded' },
        ],
      }),
      RELEASE_ID,
    )
    const text = changesSummary(parsed!)
    expect(text).not.toContain('moved enough')
    expect(text).toContain('Some NIH change figures could not be read')
    expect(text).toContain('NSF change figures were not included in this summary.')

    const none = parseReviewSummary(
      summaryPayload({
        changes: [],
        comparisons: [
          { agency: 'nih', status: 'not_recorded' },
          { agency: 'nsf', status: 'not_recorded' },
        ],
      }),
      RELEASE_ID,
    )
    expect(changesSummary(none!)).toBe(
      'Significant-change figures were not included in this summary.',
    )
  })

  it('accepts every release id the builder accepts, including long ones', async () => {
    const longId = `r${'a'.repeat(240)}`
    const fetcher = vi.fn(() =>
      jsonResponse({ schema_version: 1, release_id: longId, status: 'candidate' }),
    )
    await expect(loadReviewSummary(longId, fetcher)).resolves.toEqual({
      state: 'unavailable',
      releaseId: longId,
    })
    const preview = vi.fn(() =>
      jsonResponse({ schema_version: 1, release_id: 'preview', status: 'candidate' }),
    )
    await expect(loadReviewSummary('preview', preview)).resolves.toEqual({
      state: 'unavailable',
      releaseId: 'preview',
    })
    expect(preview).toHaveBeenCalledOnce()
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

  it('distinguishes a finished comparison with nothing to report', () => {
    const parsed = parseReviewSummary(
      {
        schema_version: 1,
        release_id: RELEASE_ID,
        reference: 'approved-reference',
        comparison_week: '2026-10-23',
        comparisons: [
          { agency: 'nih', status: 'compared' },
          { agency: 'nsf', status: 'compared' },
        ],
        source_checks_recorded: true,
        source_files: [
          { source: 'nih', required_check: 'passed', column_change: 'none' },
          { source: 'nsf', required_check: 'passed', column_change: 'none' },
        ],
        changes: [],
      },
      RELEASE_ID,
    )
    expect(changesSummary(parsed!)).toBe(
      'No NIH aggregate measure moved enough to list. No NSF aggregate measure moved enough to list.',
    )
    expect(sourceSummary(parsed!)).toEqual([
      'NIH source file: required checks passed, and no column changes were recorded.',
      'NSF source file: required checks passed, and no column changes were recorded.',
    ])
  })

  it('reports not-found, identity mismatches, and unreadable summaries without their private text', async () => {
    const missing = vi.fn(() => Promise.resolve(new Response('missing zip', { status: 404 })))
    await expect(loadReviewSummary(RELEASE_ID, missing)).resolves.toEqual({ state: 'not-found' })

    const mismatch = vi.fn(() => jsonResponse(manifest(summaryPayload(), 'other-release'), 200))
    await expect(loadReviewSummary(RELEASE_ID, mismatch)).resolves.toEqual({ state: 'error' })

    const broken = vi.fn(() => jsonResponse(manifest({ schema_version: 1, note: SCRIPT })))
    await expect(loadReviewSummary(RELEASE_ID, broken)).resolves.toEqual({
      state: 'unreadable',
      releaseId: RELEASE_ID,
    })
  })

  it('loads a public summary from the release manifest only', async () => {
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
      expect(loaded.summary.changes).toHaveLength(2)
      expect(JSON.stringify(loaded.summary)).not.toContain('script')
    }
    expect(fetcher).toHaveBeenCalledOnce()
  })
})
