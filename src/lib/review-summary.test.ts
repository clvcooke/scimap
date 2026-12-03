import { describe, expect, it, vi } from 'vitest'
import {
  PREVIEW_RELEASE_ID,
  PREVIEW_SUMMARY,
  changesSummary,
  comparisonIntro,
  loadReviewSummary,
  parseReviewSummary,
  releaseManifestUrl,
  sourceSummary,
} from './review-summary'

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
    changes_recorded: true,
    source_checks_recorded: true,
    source_files: [
      { source: 'nih', required_check: 'passed', column_change: 'removed', detail: SCRIPT },
      { source: 'nsf', required_check: 'passed', column_change: 'removed' },
    ],
    changes: [
      {
        agency: 'nih',
        measure: 'current_loss',
        week: '2026-10-23',
        change: -0.02,
        previous: 100_000_000,
        current: 98_000_000,
        label: SCRIPT,
      },
      { agency: 'nih', measure: 'overall_loss', week: '2026-10-23', change: 0.024 },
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
  it('describes the October 23 preview shape in plain language', () => {
    expect(comparisonIntro(PREVIEW_SUMMARY)).toBe(
      'This candidate is compared with the approved reference for the week of October 23, 2026.',
    )
    expect(changesSummary(PREVIEW_SUMMARY)).toContain('NIH current loss is down about 2.0%.')
    expect(changesSummary(PREVIEW_SUMMARY)).toContain('NIH overall loss is up about 2.4%.')
    expect(sourceSummary(PREVIEW_SUMMARY)).toEqual([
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

  it('does not request a manifest for the synthetic preview or an invalid id', async () => {
    const fetcher = vi.fn()
    await expect(loadReviewSummary(PREVIEW_RELEASE_ID, fetcher)).resolves.toMatchObject({
      state: 'preview',
    })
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
        changes_recorded: true,
        source_checks_recorded: true,
        source_files: [
          { source: 'nih', required_check: 'passed', column_change: 'none' },
          { source: 'nsf', required_check: 'passed', column_change: 'none' },
        ],
        changes: [],
      },
      RELEASE_ID,
    )
    expect(changesSummary(parsed!)).toBe('No aggregate measure moved enough to list.')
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
