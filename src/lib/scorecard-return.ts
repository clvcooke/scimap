import { createContext } from 'react'
import type { FiscalYear } from './report-card-data'
import type { AgencyFilter, LossGeoLevel, TileProps } from './map-shared'
import type { INITIAL_VIEW_STATE } from './map-config'

interface BudgetView {
  view: Pick<typeof INITIAL_VIEW_STATE, 'latitude' | 'longitude' | 'zoom' | 'bearing' | 'pitch'>
  agency: AgencyFilter
  location: [number, number] | null
}

interface MapReturn extends BudgetView {
  fiscalYear: FiscalYear
  level: LossGeoLevel
  selection: TileProps
  scrollY: number
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    mapReturn?: MapReturn
    fromBudgetMap?: boolean
  }
}

export const BudgetViewContext = createContext<BudgetView | null>(null)

// Update only this history entry, before the scorecard link pushes its own.
export function saveMapReturn(snapshot?: MapReturn) {
  const state = { ...window.history.state }
  if (snapshot) state.mapReturn = snapshot
  else delete state.mapReturn
  window.history.replaceState(state, '')
}
