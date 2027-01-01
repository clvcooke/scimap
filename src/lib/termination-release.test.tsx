import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { grantsGeoLevels } from './grants-map-config'
import { getTerminationReleaseSource } from './termination-preview'
import {
  loadTerminationRelease,
  loadTerminationReleaseById,
  artifactUrl,
} from './termination-release'
import POINT_POLICY from './termination-point-policy.json'

async function hash(text: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('')
}
async function fixture(id = 'test-a', root = 'https://data.scienceimpacts.org/terminations') {
  const base = `${root}/releases/${id}/`
  const row = {
    id: '01',
    name: id === 'test-b' ? 'Alaska' : 'Alabama',
    nih_econ_loss: 1,
    nih_funding_loss: 1,
    nih_job_loss: 1,
    nsf_econ_loss: 0,
    nsf_funding_loss: 0,
    nsf_job_loss: 0,
    total_econ_loss: 1,
    total_funding_loss: 1,
    total_job_loss: 1,
  }
  const table = JSON.stringify([row])
  const points = JSON.stringify({ GRANT_LOSSES: [] })
  const manifest = {
    schema_version: 1,
    release_id: id,
    reporting_week: '2026-10-23',
    as_of: '2026-10-26',
    validation: { status: 'passed' },
    release_validation: { status: 'passed', warnings: [] },
    institution_points: POINT_POLICY,
    sources: { freshness: { nih: { latest_event_on_or_before_as_of: '2026-10-20' } } },
    artifacts: {
      tables: Object.fromEntries(
        ['states', 'counties', 'districts'].map((level) => [
          level,
          { path: `tables/${level}.json`, sha256: '' },
        ]),
      ),
      institutions: { path: 'institutions.json', sha256: await hash(points) },
      downloads: { 'science.csv': { path: 'downloads/science.csv', sha256: 'a'.repeat(64) } },
      tiles: Object.fromEntries(
        ['states', 'counties', 'districts'].map((level) => [
          level,
          {
            path: `tiles/${level}/{z}/{x}/{y}.pbf`,
            layer: `terminations_${level}`,
            id_property: (
              { states: 'state', counties: 'FIPS', districts: 'GEOID' } as Record<string, string>
            )[level],
            min_zoom: 0,
            max_zoom: 7,
          },
        ]),
      ),
    },
  }
  for (const entry of Object.values(manifest.artifacts.tables)) entry.sha256 = await hash(table)
  const bodies: Record<string, string> = Object.fromEntries(
    ['states', 'counties', 'districts'].map((level) => [base + `tables/${level}.json`, table]),
  )
  bodies[base + 'institutions.json'] = points
  async function seal() {
    bodies[base + 'manifest.json'] = JSON.stringify(manifest)
    bodies['/selection.json'] = JSON.stringify({
      schema_version: 1,
      release_id: id,
      manifest_url: base + 'manifest.json',
      manifest_sha256: await hash(bodies[base + 'manifest.json']!),
    })
  }
  await seal()
  const fetcher = vi.fn(async (url: string | URL | Request) => {
    const body = bodies[String(url)]
    if (body === undefined) return { ok: false, status: 404 } as Response
    return { ok: true, arrayBuffer: async () => new TextEncoder().encode(body).buffer } as Response
  }) as unknown as typeof fetch
  return { base, manifest, bodies, seal, fetcher }
}
describe('visitor publication path', () => {
  const website = 'https://data.scienceimpacts.org/terminations/website-release.json'
  const fallback = '/termination-selection.json'
  const candidate = website.replace('website-release', 'latest-validated')
  const published = (body: string) =>
    JSON.stringify({ ...JSON.parse(body), approved_by: 'publisher', reason: 'release' })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  async function visit(configuredUrl?: string) {
    cleanup()
    vi.resetModules()
    vi.stubEnv('VITE_TERMINATION_SELECTION_URL', configuredUrl)
    const { TerminationReleaseProvider, TerminationReleaseDetails } =
      await import('@/components/TerminationReleaseProvider')
    const { default: TerminationsTable } = await import('@/components/TerminationsTable')
    render(
      <TerminationReleaseProvider>
        <TerminationReleaseDetails />
        <TerminationsTable />
      </TerminationReleaseProvider>,
    )
  }

  it('only follows publication on opted-in fresh visits, including rollback', async () => {
    const a = await fixture()
    const b = await fixture('test-b')
    const first = a.bodies['/selection.json']!
    const second = b.bodies['/selection.json']!
    Object.assign(a.bodies, b.bodies, {
      [fallback]: first,
      [candidate]: second,
      [website]: published(first),
    })
    vi.stubGlobal('fetch', a.fetcher)
    const expectRelease = async (base: string) => {
      expect(await screen.findByText('Release information')).toHaveAttribute(
        'href',
        base + 'manifest.json',
      )
      expect(screen.getByText(base === a.base ? /^Alabama,/ : /^Alaska,/)).toBeInTheDocument()
      expect(screen.getByText('science.csv')).toHaveAttribute(
        'href',
        base + 'downloads/science.csv',
      )
    }
    await visit(website)
    await expectRelease(a.base)
    a.bodies[website] = published(second)
    await expectRelease(a.base)
    await visit()
    await expectRelease(a.base)
    await visit(website)
    await expectRelease(b.base)
    a.bodies[website] = published(first)
    await visit(website)
    await expectRelease(a.base)
    expect(a.fetcher).toHaveBeenCalledWith(website, expect.objectContaining({ cache: 'no-cache' }))
  })

  it('never takes a candidate or archive URL from public build configuration', () => {
    const location = { hostname: 'scienceimpacts.org', search: '?release=test-b' }
    for (const url of [candidate, website.replace('website-release', 'selections/archive')]) {
      expect(getTerminationReleaseSource(location, url)).toBe(fallback)
    }
  })

  it('shows an error, not the static release, for missing, invalid, unapproved or stale publication data', async () => {
    const a = await fixture()
    const first = a.bodies['/selection.json']!
    a.bodies[fallback] = first
    vi.stubGlobal('fetch', a.fetcher)
    const stale = JSON.stringify({
      ...JSON.parse(published(first)),
      manifest_sha256: '0'.repeat(64),
    })
    const incomplete = JSON.stringify({
      ...JSON.parse(first),
      approved_by: 'publisher',
      reason: ' ',
    })
    for (const body of [undefined, '{', first, incomplete, stale]) {
      if (body) a.bodies[website] = body
      await visit(website)
      expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')
      expect(screen.queryByText('Release information')).toBeNull()
    }
    expect(a.fetcher).not.toHaveBeenCalledWith(fallback, expect.anything())
  })
})

describe('staging selection', () => {
  const origin = 'https://pub-cab794f486094a0ab3ede3e7ceb28ab4.r2.dev'
  const pointer = `${origin}/terminations/staging-release.json`
  const location = { hostname: 'terminations-staging.scimap.pages.dev', search: '' }
  const id = 'staging-123-1'
  afterEach(() => vi.unstubAllGlobals())

  it('loads the selected staging release on a fresh visit but honors explicit previews', async () => {
    vi.stubGlobal('window', { location })
    const f = await fixture(id, origin)
    f.bodies[pointer] = f.bodies['/selection.json']!
    const source = getTerminationReleaseSource(location, '/selection.json')
    expect(source).toBe(pointer)
    const release = await loadTerminationRelease(pointer, f.fetcher)
    expect(release.baseUrl).toBe(f.base)
    expect(
      getTerminationReleaseSource({ ...location, search: '?release=test-a' }, undefined),
    ).toEqual({ releaseId: 'test-a' })
  })

  it.each(['scienceimpacts.org', 'other.scimap.pages.dev', 'localhost'])(
    'blocks the staging pointer and staging manifests on ordinary selections at %s',
    async (hostname) => {
      vi.stubGlobal('window', { location: { hostname } })
      const f = await fixture(id, origin)
      await expect(loadTerminationRelease(pointer, f.fetcher)).rejects.toThrow(
        'Invalid termination selection',
      )
      expect(f.fetcher).not.toHaveBeenCalled()
      await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow(
        'Invalid termination selection',
      )
      expect(f.fetcher).toHaveBeenCalledTimes(1)
    },
  )

  const production = 'https://data.scienceimpacts.org/terminations/releases'
  it.each([
    ['daily', `${production}/daily/manifest.json`],
    [id, `${production}/${id}/manifest.json`],
    [id, `${origin}/releases/staging-456-1/manifest.json`],
    ['staging-123-2', `${origin}/releases/staging-123-2/manifest.json`],
  ])(
    'rejects staging selection %s → %s before fetching the manifest',
    async (release_id, manifest_url) => {
      vi.stubGlobal('window', { location })
      const f = await fixture(id, origin)
      f.bodies[pointer] = JSON.stringify({ schema_version: 1, release_id, manifest_url })
      await expect(loadTerminationRelease(pointer, f.fetcher)).rejects.toThrow(
        'Invalid termination selection',
      )
      expect(f.fetcher).toHaveBeenCalledTimes(1)
    },
  )

  it('verifies both staging manifest checksum and release identity', async () => {
    vi.stubGlobal('window', { location })
    const f = await fixture(id, origin)
    f.bodies[pointer] = f.bodies['/selection.json']!
    f.manifest.release_id = 'staging-456-1'
    await f.seal()
    await expect(loadTerminationRelease(pointer, f.fetcher)).rejects.toThrow('checksum')
    f.bodies[pointer] = f.bodies['/selection.json']!
    await expect(loadTerminationRelease(pointer, f.fetcher)).rejects.toThrow('identity mismatch')
  })
})

describe('atomic termination release loading', () => {
  it('keeps tables, tiles and downloads on one verified selection even if the pointer changes during loading', async () => {
    const a = await fixture(),
      b = await fixture('test-b')
    const fetcher: typeof fetch = async (...args) => {
      const response = await a.fetcher(...args)
      if (String(args[0]) === '/selection.json')
        a.bodies['/selection.json'] = b.bodies['/selection.json']!
      return response
    }
    const release = await loadTerminationRelease('/selection.json', fetcher)
    expect(release.manifest.release_id).toBe('test-a')
    expect(release.tables.counties[0]?.name).toBe('Alabama')
    for (const [level, config] of Object.entries(grantsGeoLevels(release))) {
      expect(config.tileUrl).toBe(`${a.base}tiles/${level}/{z}/{x}/{y}.pbf`)
    }
    expect(release.downloads[0]?.url).toBe(a.base + 'downloads/science.csv')
  })
  it('rejects a corrupt table instead of exposing a partial release', async () => {
    const f = await fixture()
    f.bodies[f.base + 'tables/counties.json'] = '[]'
    await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow('checksum')
  })
  it('rejects a replaced manifest', async () => {
    const f = await fixture()
    f.bodies[f.base + 'manifest.json'] += ' '
    await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow('checksum')
  })
  it('blocks unsupported point policy and scientific/release failures', async () => {
    for (const field of ['validation', 'release_validation'] as const) {
      const f = await fixture()
      f.manifest[field].status = 'failed'
      await f.seal()
      await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow(
        'unvalidated',
      )
    }
    const f = await fixture()
    f.manifest.institution_points = { ...POINT_POLICY, minimum_current_loss_dollars: 1 }
    await f.seal()
    await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow(
      'point policy',
    )
  })
  it('blocks validly hashed but malformed data', async () => {
    const f = await fixture()
    f.bodies[f.base + 'institutions.json'] = JSON.stringify({
      GRANT_LOSSES: [{ org_name: 'Invalid' }],
    })
    f.manifest.artifacts.institutions.sha256 = await hash(f.bodies[f.base + 'institutions.json']!)
    await f.seal()
    await expect(loadTerminationRelease('/selection.json', f.fetcher)).rejects.toThrow(
      'institution',
    )
  })
  it('surfaces a missing artifact and forwards cancellation', async () => {
    const f = await fixture()
    delete f.bodies[f.base + 'tables/states.json']
    const controller = new AbortController()
    await expect(
      loadTerminationRelease('/selection.json', f.fetcher, controller.signal),
    ).rejects.toThrow('404')
    expect(f.fetcher).toHaveBeenCalledWith(
      '/selection.json',
      expect.objectContaining({ signal: controller.signal }),
    )
  })
  it('loads a pinned release directly and only requests artifacts from that release', async () => {
    const f = await fixture('2026-11-24-daily-20261124T162915Z-02777460')
    // Only the review page reads the grant rows.
    f.manifest.artifacts.tables.grant_changes = {
      path: 'tables/grant_changes.json',
      sha256: 'a'.repeat(64),
    }
    await f.seal()
    const release = await loadTerminationReleaseById(f.manifest.release_id, f.fetcher)
    expect(release.manifestUrl).toBe(f.base + 'manifest.json')
    expect(release.tables.states[0]?.name).toBe('Alabama')
    expect(vi.mocked(f.fetcher).mock.calls.map(([url]) => url)).toEqual([
      f.base + 'manifest.json',
      f.base + 'tables/states.json',
      f.base + 'tables/counties.json',
      f.base + 'tables/districts.json',
      f.base + 'institutions.json',
    ])
  })
  it.each(['', '.', '../other', 'a/../b', 'a%2fb', 'a\\b', 'a?b', 'a#b', 'a\n'])(
    'rejects invalid preview IDs (%j) without making any request',
    async (id) => {
      const f = await fixture()
      await expect(loadTerminationReleaseById(id, f.fetcher)).rejects.toThrow(
        'Invalid preview dataset ID',
      )
      expect(f.fetcher).not.toHaveBeenCalled()
    },
  )
  it('rejects a pinned manifest for a different release before loading artifacts', async () => {
    const f = await fixture()
    f.manifest.release_id = 'test-b'
    await f.seal()
    await expect(loadTerminationReleaseById('test-a', f.fetcher)).rejects.toThrow(
      'identity mismatch',
    )
    expect(f.fetcher).toHaveBeenCalledTimes(1)
  })
  it('rejects an altered JSON artifact in a pinned release without falling back to the selection', async () => {
    const f = await fixture()
    f.bodies[f.base + 'tables/counties.json'] += ' '
    await expect(loadTerminationReleaseById('test-a', f.fetcher)).rejects.toThrow('checksum')
    expect(vi.mocked(f.fetcher).mock.calls.every(([url]) => String(url).startsWith(f.base))).toBe(
      true,
    )
  })
  it('does not allow artifacts to escape the release directory', () => {
    for (const path of [
      '../other.json',
      '/absolute.json',
      'https://other.test/file',
      'tables/%2e%2e/data.json',
      '.\t./other-release/data.json',
      'tables/a.json?x',
    ])
      expect(() => artifactUrl('https://example.test/release/', path)).toThrow()
  })
})
