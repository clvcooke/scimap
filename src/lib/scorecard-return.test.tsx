import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createBrowserHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { Route as scorecard } from '@/routes/scorecard'
import BudgetDrawer from '@/components/BudgetDrawer'
import { BudgetViewContext, saveMapReturn } from './scorecard-return'

vi.mock('@/components/ReportCard', () => ({ default: () => <div>District scorecard</div> }))
vi.mock('@/components/StateReportCard', () => ({ default: () => null }))
vi.mock('@/lib/report-card-data', () => ({ getReportCardData: () => ({}) }))

const view = { latitude: 39.04, longitude: -77.05, zoom: 9.25, bearing: 0, pitch: 0 }
const selection = { state: 'MD', GEOID: '2408' }
const root = createRootRoute()
const map = createRoute({
  getParentRoute: () => root,
  path: '/fy27',
  component: () => (
    <BudgetViewContext value={{ view, agency: 'nsf', location: null }}>
      <BudgetDrawer
        props={selection}
        geoLevel="districts"
        fiscalYear="fy27"
        config={{ stats: () => [], sections: () => [] }}
        onClose={() => saveMapReturn()}
      />
    </BudgetViewContext>
  ),
})
const routeTree = root.addChildren([
  map,
  createRoute({
    getParentRoute: () => root,
    path: '/scorecard',
    validateSearch: scorecard.options.validateSearch!,
    component: scorecard.options.component!,
  }),
])

function start(path: string) {
  window.history.replaceState(null, '', path)
  const history = createBrowserHistory()
  const router = createRouter({ routeTree, history })
  render(<RouterProvider router={router} />)
  return history
}

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

it.each(['button', 'browser'])('returns to the same map entry via %s Back', async (action) => {
  const history = start('/fy27?chromeless=true')
  try {
    const link = await screen.findByText('View Full Scorecard')
    const key = history.location.state.__TSR_key
    fireEvent.click(link)
    const back = await screen.findByText('Back to map')
    expect(history.location.href).toBe('/scorecard?stateCode=MD&districtId=08&fiscalYear=fy27')
    if (action === 'button') fireEvent.click(back)
    else window.history.back()
    await screen.findByText('View Full Scorecard')
    expect(history.location.href).toBe('/fy27?chromeless=true')
    expect(history.location.state.__TSR_key).toBe(key)
    expect(history.location.state.mapReturn).toMatchObject({ view, selection, level: 'districts', agency: 'nsf' })
    saveMapReturn()
    expect(history.location.state.mapReturn).toBeUndefined()
  } finally {
    history.destroy()
  }
})

it('keeps navigation out of generated scorecard screenshots', async () => {
  const history = start('/scorecard?stateCode=MD&districtId=08&chromeless=true')
  try {
    await screen.findByText('District scorecard')
    expect(screen.queryByText('Back to map')).toBeNull()
  } finally {
    history.destroy()
  }
})

it('replaces a shared scorecard with its budget map instead of leaving the site', async () => {
  const history = start('/scorecard?stateCode=MD&districtId=08&fiscalYear=fy27')
  try {
    fireEvent.click(await screen.findByText('Back to map'))
    await waitFor(() => expect(history.location.href).toBe('/fy27'))
    expect(history.canGoBack()).toBe(false)
    expect(history.location.state.mapReturn).toBeUndefined()
  } finally {
    history.destroy()
  }
})
