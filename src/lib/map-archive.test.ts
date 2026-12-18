import { describe, expect, it, vi } from 'vitest'
import { snapshot } from '@/data/archive-2026/snapshot'
import { buildTooltipHeader, renderNoDataTooltip } from './map-shared'

vi.mock('@/data/legislators.json', () => ({ default: { reps: {}, sens: {} } }))

const root = 'https://data.scienceimpacts.org/archives/2026/119/tiles_'
const outline = `${root}states_budget26_v2/{z}/{x}/{y}.pbf`

describe('119th Congress snapshot', () => {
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

  it('preserves archived members after the live roster changes', () => {
    const { members, outline: grantOutline } = snapshot('grants')
    expect(grantOutline).toBe(outline)
    const district = { state: 'AL', GEOID: '0101' }
    expect(buildTooltipHeader(district, 'districts').politicianHtml).toBe('')
    expect(buildTooltipHeader(district, 'districts', members).politicianHtml).toContain('Barry Moore')
    expect(renderNoDataTooltip(district, 'districts', members)).toContain('Barry Moore')
  })
})
