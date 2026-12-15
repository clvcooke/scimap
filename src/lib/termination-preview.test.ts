import { afterEach, expect, it, vi } from 'vitest'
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
