import type { MapArchive } from '@/lib/map-archive'
import members from './legislators.json'

export const grantRelease = '2026-10-23-s01-reviewed-20261118-guam-local'
export const manifestSha256 = 'df3631b90a466bd1793d9b0cc3d9c71963ba806267b786abeb852092e4fcccd6'

const root = 'https://data.scienceimpacts.org/archives/2026/119'
const versions = {
  baseline: 'baseline_baseline-v11',
  fy27: 'budget27_v7',
  fy26: 'budget26_v2',
  idc: 'idc_v2',
}
export type ArchiveMap = keyof typeof versions | 'grants'

function tileUrl(version: string, level: string) {
  return `${root}/tiles_${level}_${version}/{z}/{x}/{y}.pbf`
}

export function snapshot(map: ArchiveMap): MapArchive {
  return {
    members,
    outline: tileUrl(versions.fy26, 'states'),
    tiles(level, config) {
      // Grants supplies its own release-scoped tile templates and metadata.
      if (map === 'grants') return config
      if (level !== 'states' && level !== 'counties' && level !== 'districts')
        throw new Error('Unknown 119th Congress geography')
      return {
        ...config,
        tileUrl: tileUrl(versions[map], level),
        maxZoom: level === 'states' ? 7 : 9,
        uniqueIdProperty: { states: 'state', counties: 'FIPS', districts: 'GEOID' }[level],
      }
    },
  }
}
