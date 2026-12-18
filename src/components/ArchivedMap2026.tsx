import { lazy, Suspense, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { archivePath, archivePreview, MapArchiveContext } from '@/lib/map-archive'
import type { MapSearchParams } from '@/lib/map-search-params'
import pages from '@/data/archive-2026/pages.json'
import { MapHeader } from './MapHeader'
import MapFocusOverlay from './MapFocusOverlay'
import MapZipSearch from './MapZipSearch'
import { ReleaseContext } from '@/lib/termination-release-context'
import { loadTerminationReleaseById } from '@/lib/termination-release'
import {
  grantRelease,
  manifestSha256,
  snapshot,
  type ArchiveMap,
} from '@/data/archive-2026/snapshot'
import SCIMap from './Map'
import FY27Map from './FY27Map'
import FY26Map from './FY26Map'
import GrantsMap from './GrantsMap'
import IDCMap from './IDCMap'
import { TerminationReleaseDetails } from './TerminationReleaseProvider'
import MapAttribution from './MapAttribution'

const TerminationsTable = lazy(() => import('./TerminationsTable'))
const ArchivedFundingTable = lazy(() => import('./ArchivedFundingTable'))
const ArchivedFY27Table = lazy(() => import('./ArchivedFY27Table'))
const maps = { baseline: SCIMap, fy27: FY27Map, fy26: FY26Map, idc: IDCMap, grants: GrantsMap }

interface ArchiveProps {
  map: ArchiveMap
  fullPage?: MapSearchParams
}

function ArchiveContent({ map, fullPage }: ArchiveProps) {
  const Map = maps[map]
  const attrs = pages[map]
  const { lat, lng, zoom, showLocation } = fullPage ?? {}
  return (
    <MapArchiveContext.Provider value={{ ...snapshot(map), standalone: !!fullPage }}>
      {fullPage ? (
        <div className="flex h-[calc(100dvh-57px)] flex-col md:h-[calc(100dvh-65px)]">
          <MapHeader page={{ attrs, body: '' }} />
          <div className="flex flex-wrap items-center justify-between gap-1 bg-amber-50 px-4 py-2 text-sm text-amber-950">
            <span>
              2026 archive · 119th Congress
              {archivePreview && ' · Preview only: published tiles, permanent copies pending.'}
            </span>
            <a href="/insights?tab=archived" className="font-semibold underline">
              Archived Maps
            </a>
          </div>
          <div key={`${map}-${lat}-${lng}-${zoom}`} className="relative min-h-0 w-full flex-1">
            <Map
              initialLat={lat}
              initialLng={lng}
              initialZoom={zoom}
              displayLocation={showLocation !== false}
              aboutContent={{
                heading: attrs.heading,
                description: attrs.description,
                dataSources: attrs.data_sources,
              }}
            />
            <MapFocusOverlay />
          </div>
        </div>
      ) : (
        <div className="relative h-[75dvh] min-h-125 w-full md:min-h-150">
          <Map />
        </div>
      )}
      {map === 'grants' && <TerminationReleaseDetails archived />}
      {fullPage && <MapZipSearch mapRoute={`${archivePath}${map}`} />}
      <MapAttribution />
      <Suspense fallback={<p role="status">Loading archived table…</p>}>
        {map === 'grants' && <TerminationsTable />}
        {map === 'baseline' && <ArchivedFundingTable />}
        {map === 'fy27' && <ArchivedFY27Table />}
      </Suspense>
    </MapArchiveContext.Provider>
  )
}

function ArchivedGrants({ children }: { children: ReactNode }) {
  const release = useQuery({
    queryKey: ['archive', grantRelease, manifestSha256],
    queryFn: ({ signal }) =>
      loadTerminationReleaseById(grantRelease, fetch, signal, manifestSha256),
    staleTime: Infinity,
  })
  if (release.isError) return <p role="alert">The archived grant release could not be loaded.</p>
  if (!release.data) return <p role="status">Loading archived grants…</p>
  return <ReleaseContext.Provider value={release.data}>{children}</ReleaseContext.Provider>
}

export default function ArchivedMap2026(props: ArchiveProps) {
  const content = <ArchiveContent {...props} />
  return props.map === 'grants' ? <ArchivedGrants>{content}</ArchivedGrants> : content
}
