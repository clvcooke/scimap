import { afterEach, expect, it, vi } from 'vitest'
import districts from '@/data/table_fy27_districts.json'

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllEnvs()
  vi.resetModules()
})

it('records failed FY27 tiles by exact URL without losing earlier failures', async () => {
  vi.stubEnv('MODE', 'card-preview')
  const { previewTileEvents } = await import('./card-preview')
  const card = document.createElement('div')
  card.dataset.scorecard = ''
  document.body.append(card)
  for (const level of ['states', 'districts']) {
    const { onViewportLoad } = previewTileEvents(`/tiles_${level}_budget27_v7/{z}/{x}/{y}.pbf`)
    onViewportLoad!([
      { index: { z: 7, x: 4, y: 2 }, content: { polygons: {} } },
      { index: { z: 7, x: 4, y: 3 }, content: null },
    ] as never)
  }
  expect(JSON.parse(card.dataset.tileErrors!)).toEqual({
    '/tiles_states_budget27_v7/7/4/3.pbf': 'tile load or decode failed',
    '/tiles_districts_budget27_v7/7/4/3.pbf': 'tile load or decode failed',
  })
})

it('reports outline attribution even when the state fill and outline are still loading', async () => {
  const { markLayers } = await import('./card-preview')
  const card = document.createElement('div')
  card.dataset.scorecard = ''
  card.dataset.state = 'DC'
  card.dataset.geoid = '1198'
  const row = districts.find((district) => district.name === 'DC-98')!
  const polygons = {
    featureIds: { value: [0] },
    numericProps: {},
    properties: [
      {
        GEOID: 1198,
        pol_party: 'Republican',
        econ_budg_NIH_cuts: row.nih_econ_loss,
        econ_budg_NSF_cuts: row.nsf_econ_loss,
        econ_budg_total_cuts: row.total_econ_loss,
        jobs_budg_NIH_cuts: row.nih_jobs_lost,
        jobs_budg_NSF_cuts: row.nsf_jobs_lost,
        jobs_budg_total_cuts: row.total_jobs_lost,
      },
    ],
  }
  markLayers(card, [
    { props: { uniqueIdProperty: 'state' }, isLoaded: false, state: {} },
    {
      props: {},
      isLoaded: false,
      state: { tileset: { selectedTiles: [{ content: { polygons } }] } },
    },
  ] as never)
  expect(card.dataset.layersReady).toBe('false')
  expect(JSON.parse(card.dataset.tileAttribution!)).toEqual([['party', 'Republican']])
})
