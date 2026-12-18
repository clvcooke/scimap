import { createContext } from 'react'
import type { Legislature } from './legislature'
import type { AgencyFilter, MapGeoConfig } from './map-shared'

export interface MapArchive {
  members: Legislature
  outline: string
  tiles: (level: string, config: MapGeoConfig, agency?: AgencyFilter) => MapGeoConfig
}

export const MapArchiveContext = createContext<MapArchive | null>(null)
