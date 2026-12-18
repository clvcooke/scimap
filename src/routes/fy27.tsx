import { createFileRoute } from '@tanstack/react-router'
import FY27Map from '../components/FY27Map'
import FY27BudgetTable from '../components/FY27BudgetTable'
import states from '@/data/table_fy27_states.json'
import counties from '@/data/table_fy27_counties.json'
import districts from '@/data/table_fy27_districts.json'
import { validateMapSearch, useScrollToTop } from '@/lib/map-search-params'
import { getPage } from '@/lib/content'
import { MapHeader } from '@/components/MapHeader'
import MapAttribution from '@/components/MapAttribution'
import MapFocusOverlay from '@/components/MapFocusOverlay'
import MapZipSearch from '@/components/MapZipSearch'
import type { MapAboutContent } from '@/components/ChoroplethMap'

export const Route = createFileRoute('/fy27')({
  component: FY27Route,
  validateSearch: validateMapSearch,
})

const PAGE = getPage('map-fy27')
const ABOUT: MapAboutContent = {
  heading: PAGE.attrs.heading,
  description: PAGE.attrs.description,
  dataSources: PAGE.attrs.data_sources,
}

function FY27Route() {
  const { lat, lng, zoom } = Route.useSearch()
  useScrollToTop(lat, lng)

  return (
    <>
      <div className="flex h-[calc(100dvh-57px)] flex-col md:h-[calc(100dvh-65px)]">
        <MapHeader page={PAGE} />
        <div key={`${lat}-${lng}-${zoom}`} className="relative w-full flex-1 min-h-0">
          <FY27Map initialLat={lat} initialLng={lng} initialZoom={zoom} aboutContent={ABOUT} />
          <MapFocusOverlay />
        </div>
      </div>
      <MapZipSearch mapRoute="/fy27" />
      <MapAttribution />
      <FY27BudgetTable rows={{ states, counties, districts }} />
    </>
  )
}
