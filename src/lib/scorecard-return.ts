import { createContext, type RefObject } from 'react'
import type { FiscalYear, ReportCardDistrict } from './report-card-data'
import type { AgencyFilter, LossGeoLevel, TileProps } from './map-shared'
import type { INITIAL_VIEW_STATE } from './map-config'

interface BudgetView {
  view: Pick<typeof INITIAL_VIEW_STATE, 'latitude' | 'longitude' | 'zoom' | 'bearing' | 'pitch'>
  agency: AgencyFilter
}

interface MapReturn extends BudgetView {
  fiscalYear: FiscalYear
  level: LossGeoLevel
  selection: TileProps
  mapTop: number
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    mapReturn?: MapReturn
    fromBudgetMap?: boolean
    scorecardFocus?: {
      fiscalYear: FiscalYear
      level: 'districts' | 'states'
      bounds: ReportCardDistrict['district_bounds']
    }
  }
}

export const BudgetViewContext = createContext<
  (BudgetView & { containerRef: RefObject<HTMLDivElement | null> }) | null
>(null)

// Update only this history entry, before the scorecard link pushes its own.
export function saveMapReturn(mapReturn: MapReturn) {
  window.history.replaceState({ ...window.history.state, mapReturn }, '')
}
