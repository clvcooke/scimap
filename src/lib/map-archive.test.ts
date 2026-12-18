import { describe, expect, it, vi } from 'vitest'
import { isArchivePreview } from './map-archive'
import { snapshot } from '@/data/archive-2026/snapshot'
import { buildTooltipHeader, renderNoDataTooltip } from './map-shared'

vi.mock('@/data/legislators.json', () => ({ default: { reps: {}, sens: {} } }))

const root = 'https://data.scienceimpacts.org/archives/2026/119/tiles_'
const outline = `${root}states_budget26_v2/{z}/{x}/{y}.pbf`

describe('119th Congress snapshot', () => {
  it('limits the preview to this Pages branch and its deployment URLs', () => {
    const branch = 'work/scimap-119-archive'
    const alias = 'work-scimap-119-archive.scimap.pages.dev'
    expect(isArchivePreview(branch, alias)).toBe(true)
    expect(isArchivePreview(branch, '084c1888.scimap.pages.dev')).toBe(true)
    expect(isArchivePreview('main', alias)).toBe(false)
    expect(isArchivePreview('other', '084c1888.scimap.pages.dev')).toBe(false)
    for (const host of ['scienceimpacts.org', 'scimap.pages.dev', 'other.scimap.pages.dev']) {
      expect(isArchivePreview(branch, host)).toBe(false)
    }
  })

  it.each([
    ['baseline', 'baseline_baseline-v11'],
    ['fy27', 'budget27_v7'],
    ['fy26', 'budget26_v2'],
    ['idc', 'idc_v2'],
  ] as const)('keeps %s independent of replacement tiles', (map, version) => {
    const archive = snapshot(map)
    expect(archive.outline).toBe(outline)
    for (const level of ['states', 'counties', 'districts']) {
      const config = archive.tiles(level, {
        tileUrl: 'https://example.org/new-congress',
        maxZoom: 12,
        uniqueIdProperty: 'new-id',
        label: level,
        domain: [1, 10],
      })
      expect(config.tileUrl).toBe(`${root}${level}_${version}/{z}/{x}/{y}.pbf`)
      expect(config.maxZoom).toBe(level === 'states' ? 7 : 9)
      expect(config.uniqueIdProperty).not.toBe('new-id')
    }
  })

  it.each([
    ['baseline', 'both', 'districts', [250_000, 60_000_000]],
    ['baseline', 'nih', 'states', [10_000, 2_500_000_000]],
    ['baseline', 'nsf', 'counties', [0, 5_000_000]],
    ['fy27', 'both', 'districts', [5_000_000, 500_000_000]],
    ['fy27', 'nih', 'counties', [10_000, 10_000_000]],
    ['fy27', 'nsf', 'counties', [10_000, 20_000_000]],
    ['grants', 'both', 'states', [10_000, 2_500_000_000]],
    ['grants', 'nih', 'districts', [200_000, 40_000_000]],
    ['grants', 'nsf', 'districts', [50_000, 10_000_000]],
    ['fy26', 'both', 'counties', [100_000, 100_000_000]],
    ['idc', 'both', 'districts', [250_000, 50_000_000]],
  ] as const)(
    'keeps the 119th %s %s %s scale after a live retune',
    (map, agency, level, expected) => {
      const config = snapshot(map).tiles(
        level,
        {
          tileUrl: 'https://example.org/release',
          maxZoom: 9,
          uniqueIdProperty: 'id',
          label: level,
          domain: [1, 10],
        },
        agency,
      )
      expect(config.domain).toEqual(expected)
      if (map === 'grants') expect(config.tileUrl).toBe('https://example.org/release')
    },
  )

  it('preserves archived members after the live roster changes', () => {
    const { members, outline: grantOutline } = snapshot('grants')
    expect(grantOutline).toBe(outline)
    const district = { state: 'AL', GEOID: '0101' }
    expect(buildTooltipHeader(district, 'districts').politicianHtml).toBe('')
    expect(buildTooltipHeader(district, 'districts', members).politicianHtml).toContain(
      'Barry Moore',
    )
    expect(renderNoDataTooltip(district, 'districts', members)).toContain('Barry Moore')
  })
})
