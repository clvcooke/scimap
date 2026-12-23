import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { Route as insights } from '@/routes/insights/index'
import type { ReportCardData } from '@/lib/report-card-data'
import { Events, track } from '@/lib/analytics'
import { Route as scorecard } from '@/routes/scorecard'
import FY26Map from '@/components/FY26Map'
import { Route as fy27 } from '@/routes/fy27'

vi.mock('@/lib/analytics', async (original) => ({
  ...(await original<typeof import('@/lib/analytics')>()),
  track: vi.fn(),
}))
vi.mock('@/components/FY27BudgetTable', () => ({ default: () => null }))

vi.mock('@/components/MapTour', () => ({ default: () => null }))
vi.mock('@/lib/map-shared', async (original) => ({
  ...(await original<typeof import('@/lib/map-shared')>()),
  useLabelsStyle: () => null,
}))
vi.mock('react-map-gl/maplibre', () => ({ Map: () => null }))
vi.mock('@deck.gl/react', () => ({
  default: ({
    viewState,
    onViewStateChange,
    onClick,
  }: {
    viewState: typeof view
    onViewStateChange: (event: { viewState: typeof view }) => void
    onClick: (info: { object: { properties: typeof selection } }) => void
  }) => (
    <button
      data-testid="camera"
      onClick={() => {
        onViewStateChange({ viewState: view })
        onClick({ object: { properties: selection } })
      }}
    >
      {JSON.stringify(viewState)}
    </button>
  ),
}))

vi.mock('@/components/ReportCard', () => ({
  default: ({ data }: { data: ReportCardData }) => (
    <div data-id={data.CD119FP} data-rep={data.representativeName}>
      District scorecard
    </div>
  ),
}))
vi.mock('@/components/StateReportCard', () => ({ default: () => null }))

const view = { latitude: 39.04, longitude: -77.05, zoom: 9.25, bearing: 0, pitch: 0 }
const selection = { state: 'MD', GEOID: '2408' }
const root = createRootRoute()
const map = createRoute({
  getParentRoute: () => root,
  path: '/fy27',
  validateSearch: fy27.options.validateSearch!,
  component: fy27.options.component!,
})
const routeTree = root.addChildren([
  map,
  createRoute({ getParentRoute: () => root, path: '/fy26', component: () => <FY26Map /> }),
  createRoute({
    getParentRoute: () => root,
    path: '/insights',
    validateSearch: insights.options.validateSearch!,
    component: insights.options.component!,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/scorecard',
    validateSearch: scorecard.options.validateSearch!,
    component: scorecard.options.component!,
  }),
])

async function start(path: string, state: { fromBudgetMap?: boolean } | null = null) {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    },
  )
  window.history.replaceState(state, '', path)
  const history = createBrowserHistory()
  const router = createRouter({ routeTree, history })
  await router.load()
  render(<RouterProvider router={router} />)
  return history
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it('keeps FY26 DC drawer navigation and analytics on district 00', async () => {
  vi.stubGlobal('scrollBy', vi.fn())
  vi.stubGlobal('scrollTo', vi.fn())
  const previous = { ...selection }
  Object.assign(selection, { state: 'DC', GEOID: '1198' })
  const history = await start('/fy26')
  try {
    fireEvent.click(await screen.findByTestId('camera'))
    fireEvent.click(await screen.findByText('View Full Scorecard'))
    await waitFor(() =>
      expect(history.location.href).toBe('/scorecard?stateCode=DC&districtId=00&fiscalYear=fy26'),
    )
    for (const event of [
      Events.MAP_GEOGRAPHY_CLICKED,
      Events.BUDGET_DRAWER_OPENED,
      Events.BUDGET_DRAWER_SCORECARD_CLICKED,
    ]) {
      expect(track).toHaveBeenCalledWith(
        event,
        expect.objectContaining({ state_code: 'DC', district_id: '00' }),
      )
    }
  } finally {
    Object.assign(selection, previous)
    history.destroy()
  }
})

it.each([
  ['DC', '1198', '98', 'Eleanor Holmes Norton'],
  ['AK', '0200', '00', 'Nicholas J. Begich III'],
])('keeps the %s card ID separate from the representative key', async (state, GEOID, id, rep) => {
  vi.stubGlobal('scrollBy', vi.fn())
  vi.stubGlobal('scrollTo', vi.fn())
  const previous = { ...selection }
  Object.assign(selection, { state, GEOID })
  const history = await start('/fy27?chromeless=true&lat=39&lng=-77')
  try {
    fireEvent.click(await screen.findByTestId('camera'))
    fireEvent.click(await screen.findByText('View Full Scorecard'))
    const card = await screen.findByText('District scorecard', {}, { timeout: 3000 })
    expect(card.dataset.id).toBe(id)
    expect(card.dataset.rep).toContain(rep)
  } finally {
    Object.assign(selection, previous)
    history.destroy()
  }
})

it.each(['button', 'browser'])('returns to the same map entry via %s Back', async (action) => {
  const scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)
  const scrollTo = vi.fn()
  vi.stubGlobal('scrollTo', scrollTo)
  const path = '/fy27?chromeless=true&lat=39&lng=-77'
  const history = await start(path)
  try {
    const camera = await screen.findByTestId('camera')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' })
    scrollTo.mockClear()
    const canvas = camera.closest<HTMLElement>('[data-tour="map-canvas"]')!
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -80, 800, 500))
    fireEvent.click(screen.getByText('NSF'))
    fireEvent.click(camera)
    const link = await screen.findByText('View Full Scorecard')
    const key = history.location.state.__TSR_key
    fireEvent.click(link)
    const back = await screen.findByText('Back to map', {}, { timeout: 3000 })
    expect(history.location.href).toBe('/scorecard?stateCode=MD&districtId=08&fiscalYear=fy27')
    if (action === 'button') fireEvent.click(back)
    else window.history.back()
    await screen.findByText('View Full Scorecard')
    expect(history.location.href).toBe(path)
    expect(history.location.state.__TSR_key).toBe(key)
    expect(history.location.state.mapReturn).toMatchObject({
      view,
      selection,
      level: 'districts',
      agency: 'nsf',
    })
    expect(history.location.state.mapReturn).not.toHaveProperty('location')
    await waitFor(() => expect(scrollBy).toHaveBeenCalledWith(0, 80))
    expect(scrollTo).not.toHaveBeenCalledWith({ top: 0, behavior: 'instant' })
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('View Full Scorecard')).toBeNull())
    window.history.forward()
    const again = await screen.findByText('Back to map')
    if (action === 'button') fireEvent.click(again)
    else window.history.back()
    await screen.findByText('View Full Scorecard')
    expect(JSON.parse(screen.getByTestId('camera').textContent!)).toMatchObject(view)
    expect(screen.getByText('NSF Economic Loss')).toBeTruthy()
    expect(screen.getByText('Districts').getAttribute('aria-selected')).toBe('true')
  } finally {
    history.destroy()
  }
})

it('restores FY26 on history return but not manual archive expansion', async () => {
  const scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)
  const history = await start('/insights?tab=archived')
  try {
    const title = 'Analysis of White House FY26 Budget Proposal'
    fireEvent.click(await screen.findByText(title))
    fireEvent.click(await screen.findByTestId('camera'))
    fireEvent.click(await screen.findByText('View Full Scorecard'))
    fireEvent.click(await screen.findByText('Back to map'))
    await screen.findByText('View Full Scorecard')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('View Full Scorecard')).toBeNull())
    scrollBy.mockClear()
    fireEvent.click(screen.getByText(title))
    expect(screen.queryByTestId('camera')).toBeNull()
    fireEvent.click(screen.getByText(title))
    await screen.findByTestId('camera')
    expect(screen.queryByText('View Full Scorecard')).toBeNull()
    expect(scrollBy).not.toHaveBeenCalled()
    window.history.forward()
    await screen.findByText('Back to map')
    window.history.back()
    await screen.findByText('View Full Scorecard')
    expect(JSON.parse(screen.getByTestId('camera').textContent!)).toMatchObject(view)
  } finally {
    history.destroy()
  }
})

it('keeps the restored archive behind a new tab and replaces ordinary tab changes', async () => {
  vi.stubGlobal('scrollBy', vi.fn())
  const history = await start('/insights?tab=archived')
  try {
    fireEvent.click(await screen.findByText('Analysis of White House FY26 Budget Proposal'))
    fireEvent.click(await screen.findByTestId('camera'))
    fireEvent.click(await screen.findByText('View Full Scorecard'))
    fireEvent.click(await screen.findByText('Back to map'))
    await screen.findByText('View Full Scorecard')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('View Full Scorecard')).toBeNull())
    fireEvent.click(screen.getByRole('tab', { name: 'Research' }))
    await waitFor(() => expect(history.location.href).toBe('/insights?tab=research'))
    expect(history.canGoBack()).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: 'Blog' }))
    await waitFor(() => expect(history.location.href).toBe('/insights?tab=blog'))
    window.history.back()
    await screen.findByText('View Full Scorecard')
    expect(history.location.href).toBe('/insights?tab=archived')
    expect(JSON.parse(screen.getByTestId('camera').textContent!)).toMatchObject(view)
  } finally {
    history.destroy()
  }
})

it.each([false, true])(
  'hides navigation in screenshots with fromBudgetMap=%s',
  async (fromBudgetMap) => {
    const history = await start('/scorecard?stateCode=MD&districtId=08&chromeless=true', {
      fromBudgetMap,
    })
    try {
      await screen.findByText('District scorecard')
      expect(screen.queryByText('Back to map')).toBeNull()
    } finally {
      history.destroy()
    }
  },
)

it.each([
  ['fy27', '&districtId=08', 'Districts', -77.145, 39.115, 8],
  ['fy26', '&districtId=08', 'Districts', -77.145, 39.115, 8],
  ['fy27', '', 'States', -77.268, 38.812, 5],
] as const)(
  'fits a shared %s Maryland %s card to its map',
  async (year, district, level, lng, lat, minZoom) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 358, 700),
    )
    const history = await start(`/scorecard?stateCode=MD${district}&fiscalYear=${year}`)
    try {
      fireEvent.click(await screen.findByText('Back to map'))
      const camera = await screen.findByTestId('camera')
      const position = JSON.parse(camera.textContent!) as typeof view
      expect(position.longitude).toBeCloseTo(lng, 2)
      expect(position.latitude).toBeCloseTo(lat, 2)
      expect(position.zoom).toBeGreaterThan(minZoom)
      expect(position.zoom).toBeLessThan(minZoom + 1)
      expect(screen.getByText(level).getAttribute('aria-selected')).toBe('true')
      expect(history.location.href).toBe(`/${year}`)
      expect(history.canGoBack()).toBe(false)
    } finally {
      history.destroy()
    }
  },
)

it('keeps the budget map fallback for an unknown district', async () => {
  const history = await start('/scorecard?stateCode=MD&districtId=99&fiscalYear=fy27')
  try {
    fireEvent.click(await screen.findByText('Back to map'))
    await waitFor(() => expect(history.location.href).toBe('/fy27'))
    expect(history.canGoBack()).toBe(false)
    expect(history.location.state.mapReturn).toBeUndefined()
  } finally {
    history.destroy()
  }
})
