import { archivePreview, type MapArchive } from '@/lib/map-archive'
import type { AgencyFilter, LossGeoLevel } from '@/lib/map-shared'
import members from './legislators.json'

export const grantRelease = '2026-10-23-s01-reviewed-20261118-guam-local'
export const manifestSha256 = 'df3631b90a466bd1793d9b0cc3d9c71963ba806267b786abeb852092e4fcccd6'

const root = archivePreview
  ? 'https://data.scienceimpacts.org'
  : 'https://data.scienceimpacts.org/archives/2026/119'
const versions = {
  baseline: 'baseline_baseline-v11',
  fy27: 'budget27_v7',
  fy26: 'budget26_v2',
  idc: 'idc_v2',
}
export type ArchiveMap = keyof typeof versions | 'grants'

type Domains = Record<LossGeoLevel, [number, number]>
const idc: Domains = {
  states: [10_000, 2_500_000_000], counties: [0, 25_000_000], districts: [250_000, 50_000_000],
}
const nsf: Domains = {
  states: [10_000, 500_000_000], counties: [0, 5_000_000], districts: [50_000, 10_000_000],
}
const fy26: Domains = {
  states: [10_000_000, 5_000_000_000], counties: [100_000, 100_000_000], districts: [5_000_000, 500_000_000],
}
const domains: Record<ArchiveMap, Record<AgencyFilter, Domains>> = {
  baseline: {
    both: { states: [10_000, 3_000_000_000], counties: [0, 30_000_000], districts: [250_000, 60_000_000] },
    nih: idc,
    nsf,
  },
  grants: {
    both: idc,
    nih: { states: [10_000, 2_000_000_000], counties: [0, 20_000_000], districts: [200_000, 40_000_000] },
    nsf,
  },
  fy27: {
    both: { ...fy26, counties: [25_000, 20_000_000] },
    nih: { states: [10_000_000, 4_000_000_000], counties: [10_000, 10_000_000], districts: [1_500_000, 200_000_000] },
    nsf: { states: [10_000_000, 4_000_000_000], counties: [10_000, 20_000_000], districts: [1_500_000, 200_000_000] },
  },
  fy26: { both: fy26, nih: fy26, nsf: fy26 },
  idc: { both: idc, nih: idc, nsf: idc },
}

function tileUrl(version: string, level: string) {
  return `${root}/tiles_${level}_${version}/{z}/{x}/{y}.pbf`
}

export function snapshot(map: ArchiveMap): MapArchive {
  return {
    members,
    outline: tileUrl(versions.fy26, 'states'),
    tiles(level, config, agency = 'both') {
      if (level !== 'states' && level !== 'counties' && level !== 'districts')
        throw new Error('Unknown 119th Congress geography')
      const domain = domains[map][agency][level]
      if (map === 'grants') return { ...config, domain }
      return {
        ...config,
        domain,
        tileUrl: tileUrl(versions[map], level),
        maxZoom: level === 'states' ? 7 : 9,
        uniqueIdProperty: { states: 'state', counties: 'FIPS', districts: 'GEOID' }[level],
      }
    },
  }
}
