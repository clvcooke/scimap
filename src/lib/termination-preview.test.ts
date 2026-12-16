import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import fixture from './review-grant-diff.fixture.json'
import { loadReviewSummary } from './review-summary'
import { loadTerminationReleaseById } from './termination-release'
import { getTerminationReleaseSource } from './termination-preview'

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['localhost', 'staging-123-2', 'pub-cab794f486094a0ab3ede3e7ceb28ab4.r2.dev'],
  ['abc.scimap.pages.dev', 'staging-123-2', 'pub-cab794f486094a0ab3ede3e7ceb28ab4.r2.dev'],
  ['abc.scimap.pages.dev', 'staging-123-2-extra', 'data.scienceimpacts.org/terminations'],
  ['abc.scimap.pages.dev', 'published-baseline', 'data.scienceimpacts.org/terminations'],
])('pins both readers on %s for %s', async (hostname, id, origin) => {
  vi.stubGlobal('window', { location: { hostname } })
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }))
  await expect(loadReviewSummary(id, fetcher)).resolves.toEqual({ state: 'not-found' })
  await expect(loadTerminationReleaseById(id, fetcher)).rejects.toThrow('404')
  const url = `https://${origin}/releases/${id}/manifest.json`
  expect(fetcher.mock.calls.map(([input]) => input)).toEqual([url, url])
})

it.each(['scienceimpacts.org', 'scimap.pages.dev', 'abc.scimap.pages.dev.example.org'])(
  'never requests staging data on %s',
  async (hostname) => {
    vi.stubGlobal('window', { location: { hostname } })
    const fetcher = vi.fn<typeof fetch>()
    const id = 'staging-123-2'
    await expect(loadReviewSummary(id, fetcher)).resolves.toEqual({ state: 'invalid' })
    await expect(loadTerminationReleaseById(id, fetcher)).rejects.toThrow('Invalid preview')
    expect(fetcher).not.toHaveBeenCalled()
  },
)

const releaseId = '2026-11-24-daily-20261124T162915Z-02777460'
it('loads the producer restoration and its verified rows from the same staging preview', async () => {
  vi.stubGlobal('window', { location: { hostname: 'abc.scimap.pages.dev' } })
  const id = 'staging-123-2'
  const root = `https://pub-cab794f486094a0ab3ede3e7ceb28ab4.r2.dev/releases/${id}/`
  const rows = JSON.stringify(fixture.grant_changes)
  const path = 'tables/grant_changes.json'
  const sha256 = createHash('sha256').update(rows).digest('hex')
  const manifest = {
    release_id: id,
    grant_diff: {
      ...fixture.grant_diff,
      candidate_release_id: id,
      baseline_release_id: releaseId,
    },
    artifacts: { tables: { grant_changes: { path, sha256 } } },
  }
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify(manifest)))
    .mockResolvedValueOnce(new Response(rows))
  const model = await loadReviewSummary(id, fetcher)
  if (!('grantDiff' in model) || model.grantDiff?.state !== 'ready') throw new Error('Missing diff')
  const { diff } = model.grantDiff
  expect(diff).toMatchObject({
    releaseId: id,
    previousReleaseId: releaseId,
    changes: [{ agency: 'nih', grantId: 'DEMO-001', kind: 'modification' }],
  })
  expect(diff.totals.find(({ agency }) => agency === 'combined')).toMatchObject({
    current: { grants: { change: -1 }, funding: { change: -120 } },
    cumulative: { grants: { change: 0 }, funding: { change: 0 } },
  })
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([`${root}manifest.json`, root + path])
})

const website = 'https://data.scienceimpacts.org/terminations/website-release.json'

it.each(['work-s01-candidate-preview.scimap.pages.dev', 'abc123.scimap.pages.dev', 'localhost'])(
  'accepts a pinned release on %s',
  (hostname) => {
    expect(
      getTerminationReleaseSource({ hostname, search: `?release=${releaseId}` }, website),
    ).toEqual({
      releaseId,
    })
  },
)

it.each([
  'scienceimpacts.org',
  'www.scienceimpacts.org',
  'scimap.pages.dev',
  'other-project.pages.dev',
  'abc.other-project.pages.dev',
  'preview.pages.dev.example.org',
])('ignores even a malformed override on %s and preserves the normal selection', (hostname) => {
  const location = { hostname, search: '?release=../other' }
  expect(getTerminationReleaseSource(location, website)).toBe(website)
  expect(getTerminationReleaseSource(location, undefined)).toBe('/termination-selection.json')
})

it('uses the daily pointer only on the dedicated candidate alias', () => {
  const candidate = { hostname: 'terminations-candidate.scimap.pages.dev', search: '' }
  expect(getTerminationReleaseSource(candidate, website)).toBe(
    'https://data.scienceimpacts.org/terminations/latest-validated.json',
  )
  expect(
    getTerminationReleaseSource({ ...candidate, search: `?release=${releaseId}` }, website),
  ).toEqual({
    releaseId,
  })
  expect(
    getTerminationReleaseSource({ hostname: 'other.scimap.pages.dev', search: '' }, undefined),
  ).toBe('/termination-selection.json')
})

it('rejects ambiguous preview URLs instead of choosing the first ID or the default', () => {
  const location = { hostname: 'localhost', search: '?release=one&release=two' }
  expect(getTerminationReleaseSource(location, website)).toEqual({
    rejectedRelease: ['one', 'two'],
  })
})

it.each(['', '../other', '.hidden', 'a b'])(
  'rejects the malformed preview ID %j and keeps its value',
  (value) => {
    const location = { hostname: 'localhost', search: `?release=${encodeURIComponent(value)}` }
    expect(getTerminationReleaseSource(location, website)).toEqual({ rejectedRelease: [value] })
  },
)
