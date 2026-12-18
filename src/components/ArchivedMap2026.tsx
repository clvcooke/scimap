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
import states from '@/data/archive-2026/table_states.json'
import counties from '@/data/archive-2026/table_counties.json'
import districts from '@/data/archive-2026/table_districts.json'
import fy27States from '@/data/archive-2026/table_fy27_states.json'
import fy27Counties from '@/data/archive-2026/table_fy27_counties.json'
import fy27Districts from '@/data/archive-2026/table_fy27_districts.json'
import SCIMap from './Map'
import FY27Map from './FY27Map'
import FY26Map from './FY26Map'
import GrantsMap from './GrantsMap'
import IDCMap from './IDCMap'
import FundingTable from './FundingTable'
import FY27BudgetTable from './FY27BudgetTable'
import TerminationsTable from './TerminationsTable'
import { TerminationReleaseDetails } from './TerminationReleaseProvider'
import MapAttribution from './MapAttribution'

const maps = { baseline: SCIMap, fy27: FY27Map, fy26: FY26Map, idc: IDCMap, grants: GrantsMap }

function ArchiveContent({ map }: { map: ArchiveMap }) {
  const Map = maps[map]
  return (
    <MapArchiveContext.Provider value={snapshot(map)}>
      <div className="relative h-[75dvh] min-h-125 w-full md:min-h-150">
        <Map />
      </div>
      <MapAttribution />
      {map === 'baseline' && <FundingTable rows={{ states, counties, districts }} />}
      {map === 'fy27' && (
        <FY27BudgetTable
          rows={{ states: fy27States, counties: fy27Counties, districts: fy27Districts }}
        />
      )}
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
