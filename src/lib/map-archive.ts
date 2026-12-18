import { createContext } from 'react'
import type { Legislature } from './legislature'
import type { AgencyFilter, MapGeoConfig } from './map-shared'

export function isArchivePreview(branch: unknown, hostname: string) {
  return (
    branch === 'work/scimap-119-archive' &&
    /^(work-scimap-119-archive|[a-f0-9]{8})\.scimap\.pages\.dev$/.test(hostname)
  )
}

export const archivePreview =
  typeof window !== 'undefined' &&
  isArchivePreview(import.meta.env.PAGES_BRANCH, window.location.hostname)

export const archiveReady = archivePreview || import.meta.env.VITE_ARCHIVE_2026 === 'true'
export const archivePath = '/insights/archive/2026/'

export interface MapArchive {
  standalone?: boolean
  members: Legislature
  outline: string
  tiles: (level: string, config: MapGeoConfig, agency?: AgencyFilter) => MapGeoConfig
}

export const MapArchiveContext = createContext<MapArchive | null>(null)
