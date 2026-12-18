import { lazy, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MapArchiveContext } from '@/lib/map-archive'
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
import TerminationsTable from './TerminationsTable'
import { TerminationReleaseDetails } from './TerminationReleaseProvider'
import MapAttribution from './MapAttribution'

const ArchivedFundingTable = lazy(() => import('./ArchivedFundingTable'))
const ArchivedFY27Table = lazy(() => import('./ArchivedFY27Table'))
const maps = { baseline: SCIMap, fy27: FY27Map, fy26: FY26Map, idc: IDCMap, grants: GrantsMap }

function ArchiveContent({ map }: { map: ArchiveMap }) {
  const Map = maps[map]
  return (
    <MapArchiveContext.Provider value={snapshot(map)}>
      <div className="relative h-[75dvh] min-h-125 w-full md:min-h-150">
        <Map />
      </div>
      <MapAttribution />
      <Suspense fallback={<p role="status">Loading archived table…</p>}>
        {map === 'baseline' && <ArchivedFundingTable />}
        {map === 'fy27' && <ArchivedFY27Table />}
      </Suspense>
      {map === 'grants' && (
        <>
          <TerminationReleaseDetails archived />
          <TerminationsTable />
        </>
      )}
    </MapArchiveContext.Provider>
  )
}

function ArchivedGrants() {
  const release = useQuery({
    queryKey: ['archive', grantRelease, manifestSha256],
    queryFn: ({ signal }) =>
      loadTerminationReleaseById(grantRelease, fetch, signal, manifestSha256),
    staleTime: Infinity,
  })
  if (release.isError) return <p role="alert">The archived grant release could not be loaded.</p>
  if (!release.data) return <p role="status">Loading archived grants…</p>
  return (
    <ReleaseContext.Provider value={release.data}>
      <ArchiveContent map="grants" />
    </ReleaseContext.Provider>
  )
}

export default function ArchivedMap2026({ map }: { map: ArchiveMap }) {
  return map === 'grants' ? <ArchivedGrants /> : <ArchiveContent map={map} />
}
